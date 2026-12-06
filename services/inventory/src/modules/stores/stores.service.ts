import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
} from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { Prisma, Store } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateStoreDto, StoreDto, StoreListQueryDto } from './dto/store.dto';

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async list(q: StoreListQueryDto): Promise<PageDto<StoreDto>> {
    const where: Prisma.StoreWhereInput = {
      storeType: q.storeType,
      active: q.active,
    };
    const [rows, total] = await Promise.all([
      this.prisma.store.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...skipTake(q),
      }),
      this.prisma.store.count({ where }),
    ]);
    return toPage(rows.map(toStoreDto), total, q);
  }

  /** Creates a store. Name unique among stores (case-insensitive, 409 DUPLICATE). Parent must exist and be active. */
  create(
    dto: CreateStoreDto,
    user: AuthUser,
    key: string | undefined,
  ): Promise<StoreDto> {
    return this.idempotency.execute(
      { key, userId: user.sub, operation: 'POST /stores', request: dto },
      async (tx) => {
        const name = dto.name.trim();
        if (
          await tx.store.findFirst({
            where: { name: { equals: name, mode: 'insensitive' } },
            select: { id: true },
          })
        ) {
          throw conflict(
            'DUPLICATE',
            `A store named "${name}" already exists`,
            { field: 'name' },
          );
        }
        if (dto.parentStoreId) {
          const parent = await tx.store.findUnique({
            where: { id: dto.parentStoreId },
          });
          if (!parent) throw notFound('Store', dto.parentStoreId);
          if (!parent.active)
            throw businessRule('INVALID_STATE', 'The parent store is inactive');
        }
        const store = await tx.store.create({
          data: {
            name,
            storeType: dto.storeType,
            parentStoreId: dto.parentStoreId ?? null,
          },
        });
        await writeAudit(tx, {
          actorUserId: user.sub,
          actorRole: user.roles.join(','),
          action: 'STORE_CREATED',
          resourceType: 'store',
          resourceId: store.id,
          outcome: 'SUCCESS',
          detail: {
            name,
            storeType: store.storeType,
            parentStoreId: store.parentStoreId,
          },
        });
        return toStoreDto(store);
      },
    );
  }
}

function toStoreDto(s: Store): StoreDto {
  return {
    id: s.id,
    name: s.name,
    storeType: s.storeType,
    parentStoreId: s.parentStoreId,
    active: s.active,
    version: s.rowVersion,
  };
}
