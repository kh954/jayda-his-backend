import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import { Tx, writeAudit } from '../../common/events/transaction-helpers';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { Item, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ItemDetailDto,
  ItemDto,
  ItemListQueryDto,
  ITEM_SORT_FIELDS,
} from './dto/item.dto';
import { CreateItemDto, UpdateItemDto } from './dto/item-write.dto';
import { DEFAULT_TRIGGERS, trackingProblems } from './item-rules';

const DETAIL_INCLUDE = {
  family: true,
  barcodes: { where: { active: true }, orderBy: { barcode: 'asc' } },
  unitConversions: {
    where: { active: true },
    orderBy: [{ fromUom: 'asc' }, { toUom: 'asc' }],
  },
} satisfies Prisma.ItemInclude;

type ItemWithDetail = Prisma.ItemGetPayload<{ include: typeof DETAIL_INCLUDE }>;

/** Fields of UpdateItemDto that map 1:1 to item columns. */
const UPDATABLE = [
  'code',
  'legacyCode',
  'familyId',
  'nameAr',
  'nameEn',
  'genericName',
  'category',
  'strength',
  'sizeSpec',
  'baseUom',
  'controlled',
  'requiresBatch',
  'requiresExpiry',
  'deductTrigger',
  'billTrigger',
  'active',
] as const;

@Injectable()
export class ItemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async list(q: ItemListQueryDto): Promise<PageDto<ItemDto>> {
    const and: Prisma.ItemWhereInput[] = [];
    if (q.q) {
      const text = q.q.trim();
      and.push({
        OR: [
          { code: { contains: text, mode: 'insensitive' } },
          { legacyCode: { contains: text, mode: 'insensitive' } },
          { nameEn: { contains: text, mode: 'insensitive' } },
          { nameAr: { contains: text } },
          { genericName: { contains: text, mode: 'insensitive' } },
          { barcodes: { some: { barcode: text, active: true } } },
        ],
      });
    }
    const where: Prisma.ItemWhereInput = {
      category: q.category,
      familyId: q.familyId,
      controlled: q.controlled,
      active: q.active,
      AND: and,
    };
    const [rows, total] = await Promise.all([
      this.prisma.item.findMany({
        where,
        orderBy: parseSort(q.sort),
        ...skipTake(q),
      }),
      this.prisma.item.count({ where }),
    ]);
    return toPage(rows.map(toItemDto), total, q);
  }

  async get(id: string): Promise<ItemDetailDto> {
    const item = await this.prisma.item.findUnique({
      where: { id },
      include: DETAIL_INCLUDE,
    });
    if (!item) throw notFound('Item', id);
    return toItemDetailDto(item);
  }

  /** Exact match on an ACTIVE barcode (used by tablets and scanners). */
  async getByBarcode(barcode: string): Promise<ItemDetailDto> {
    const row = await this.prisma.itemBarcode.findFirst({
      where: { barcode, active: true },
      select: { itemId: true },
    });
    if (!row) throw notFound('Item with barcode', barcode);
    return this.get(row.itemId);
  }

  /**
   * Creates an item. Code must be unique (409 DUPLICATE). Triggers default by category.
   * A controlled item must require a batch; an item that requires an expiry must require a batch.
   */
  create(
    dto: CreateItemDto,
    user: AuthUser,
    key: string | undefined,
  ): Promise<ItemDetailDto> {
    return this.idempotency.execute(
      { key, userId: user.sub, operation: 'POST /items', request: dto },
      async (tx) => {
        const code = dto.code.trim();
        if (
          await tx.item.findUnique({ where: { code }, select: { id: true } })
        ) {
          throw conflict(
            'DUPLICATE',
            `An item with code ${code} already exists`,
            { field: 'code' },
          );
        }
        if (dto.familyId) await assertFamily(tx, dto.familyId);

        const controlled = dto.controlled ?? false;
        const requiresExpiry = dto.requiresExpiry ?? false;
        const requiresBatch =
          dto.requiresBatch ?? (controlled || requiresExpiry);
        const problems = trackingProblems({
          controlled,
          requiresBatch,
          requiresExpiry,
        });
        if (problems.length)
          throw validationFailed(problems[0].message, problems);

        const defaults = DEFAULT_TRIGGERS[dto.category];
        const item = await tx.item.create({
          data: {
            code,
            legacyCode: dto.legacyCode ?? null,
            familyId: dto.familyId ?? null,
            nameAr: dto.nameAr,
            nameEn: dto.nameEn,
            genericName: dto.genericName ?? null,
            category: dto.category,
            strength: dto.strength ?? null,
            sizeSpec: dto.sizeSpec ?? null,
            baseUom: dto.baseUom,
            controlled,
            requiresBatch,
            requiresExpiry,
            deductTrigger: dto.deductTrigger ?? defaults.deductTrigger,
            billTrigger: dto.billTrigger ?? defaults.billTrigger,
          },
          include: DETAIL_INCLUDE,
        });
        await writeAudit(tx, {
          actorUserId: user.sub,
          actorRole: user.roles.join(','),
          action: 'ITEM_CREATED',
          resourceType: 'item',
          resourceId: item.id,
          outcome: 'SUCCESS',
          detail: { code: item.code, category: item.category, controlled },
        });
        return toItemDetailDto(item);
      },
    );
  }

  /**
   * Partial update with the version rule. Code and base unit cannot change once the item has any
   * stock_ledger row (422 ITEM_HAS_STOCK_MOVEMENTS): quantities in the ledger are in that unit.
   */
  async update(
    id: string,
    dto: UpdateItemDto,
    user: AuthUser,
  ): Promise<ItemDetailDto> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.item.findUnique({ where: { id } });
      if (!current) throw notFound('Item', id);
      if (current.rowVersion !== dto.version) {
        throw conflict(
          'VERSION_STALE',
          'The item was changed by someone else. Reload it and try again',
          { currentVersion: current.rowVersion },
        );
      }

      // Only the fields that are sent and differ from the stored value.
      const changes: Record<string, unknown> = {};
      for (const field of UPDATABLE) {
        const value =
          field === 'code' && dto.code !== undefined
            ? dto.code.trim()
            : dto[field];
        if (value !== undefined && value !== current[field])
          changes[field] = value;
      }
      if (Object.keys(changes).length === 0)
        throw businessRule(
          'NOTHING_TO_UPDATE',
          'No field differs from the stored item',
        );

      if ('code' in changes || 'baseUom' in changes) {
        const movement = await tx.stockLedger.findFirst({
          where: { itemId: id },
          select: { id: true },
        });
        if (movement) {
          throw businessRule(
            'ITEM_HAS_STOCK_MOVEMENTS',
            'Code and base unit cannot change once the item has stock movements',
            {
              fields: ['code', 'baseUom'].filter((f) => f in changes),
            },
          );
        }
      }
      if (
        'code' in changes &&
        (await tx.item.findUnique({
          where: { code: changes.code as string },
          select: { id: true },
        }))
      ) {
        throw conflict(
          'DUPLICATE',
          `An item with code ${String(changes.code)} already exists`,
          { field: 'code' },
        );
      }
      if (typeof changes.familyId === 'string')
        await assertFamily(tx, changes.familyId);
      const problems = trackingProblems({
        controlled:
          (changes.controlled as boolean | undefined) ?? current.controlled,
        requiresBatch:
          (changes.requiresBatch as boolean | undefined) ??
          current.requiresBatch,
        requiresExpiry:
          (changes.requiresExpiry as boolean | undefined) ??
          current.requiresExpiry,
      });
      if (problems.length)
        throw validationFailed(problems[0].message, problems);

      // The version in the WHERE makes a concurrent update lose cleanly instead of overwriting.
      const result = await tx.item.updateMany({
        where: { id, rowVersion: dto.version },
        data: {
          ...(changes as Prisma.ItemUpdateManyMutationInput),
          rowVersion: { increment: 1 },
        },
      });
      if (result.count === 0)
        throw conflict(
          'VERSION_STALE',
          'The item was changed by someone else. Reload it and try again',
        );

      await writeAudit(tx, {
        actorUserId: user.sub,
        actorRole: user.roles.join(','),
        action: 'ITEM_UPDATED',
        resourceType: 'item',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { changed: Object.keys(changes), fromVersion: dto.version },
      });
      const updated = await tx.item.findUnique({
        where: { id },
        include: DETAIL_INCLUDE,
      });
      return toItemDetailDto(updated!);
    });
  }
}

async function assertFamily(tx: Tx, familyId: string): Promise<void> {
  if (
    !(await tx.itemFamily.findUnique({
      where: { id: familyId },
      select: { id: true },
    }))
  )
    throw notFound('Item family', familyId);
}

export function toItemDto(i: Item): ItemDto {
  return {
    id: i.id,
    code: i.code,
    legacyCode: i.legacyCode,
    familyId: i.familyId,
    nameAr: i.nameAr,
    nameEn: i.nameEn,
    genericName: i.genericName,
    category: i.category,
    strength: i.strength,
    sizeSpec: i.sizeSpec,
    baseUom: i.baseUom,
    controlled: i.controlled,
    requiresBatch: i.requiresBatch,
    requiresExpiry: i.requiresExpiry,
    deductTrigger: i.deductTrigger,
    billTrigger: i.billTrigger,
    active: i.active,
    version: i.rowVersion,
  };
}

function toItemDetailDto(item: ItemWithDetail): ItemDetailDto {
  return Object.assign(toItemDto(item), {
    family: item.family
      ? {
          id: item.family.id,
          nameAr: item.family.nameAr,
          nameEn: item.family.nameEn,
        }
      : null,
    barcodes: item.barcodes.map((b) => ({ id: b.id, barcode: b.barcode })),
    unitConversions: item.unitConversions.map((c) => ({
      id: c.id,
      fromUom: c.fromUom,
      toUom: c.toUom,
      factor: c.factor.toFixed(6),
    })),
  });
}

/** "nameEn,-createdAt" -> Prisma orderBy. Unknown fields are a 400. Always ends with id for a stable order. */
function parseSort(
  sort: string | undefined,
): Prisma.ItemOrderByWithRelationInput[] {
  const parts = (sort ?? 'code')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const order: Prisma.ItemOrderByWithRelationInput[] = parts.map((p) => {
    const desc = p.startsWith('-');
    const field = desc ? p.slice(1) : p;
    if (!(ITEM_SORT_FIELDS as readonly string[]).includes(field)) {
      throw validationFailed(`Cannot sort by "${field}"`, {
        allowed: ITEM_SORT_FIELDS,
      });
    }
    return { [field]: desc ? 'desc' : 'asc' };
  });
  order.push({ id: 'asc' });
  return order;
}
