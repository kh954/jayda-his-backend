import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { notFound, validationFailed } from '../../common/errors/app.exception';
import { Item, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ItemDetailDto,
  ItemDto,
  ItemListQueryDto,
  ITEM_SORT_FIELDS,
} from './dto/item.dto';

@Injectable()
export class ItemsService {
  constructor(private readonly prisma: PrismaService) {}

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
      include: {
        family: true,
        barcodes: { where: { active: true }, orderBy: { barcode: 'asc' } },
        unitConversions: {
          where: { active: true },
          orderBy: [{ fromUom: 'asc' }, { toUom: 'asc' }],
        },
      },
    });
    if (!item) throw notFound('Item', id);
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
