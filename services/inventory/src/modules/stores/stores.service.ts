import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { StoreDto, StoreListQueryDto } from './dto/store.dto';

@Injectable()
export class StoresService {
  constructor(private readonly prisma: PrismaService) {}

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
    return toPage(
      rows.map((s) => ({
        id: s.id,
        name: s.name,
        storeType: s.storeType,
        parentStoreId: s.parentStoreId,
        active: s.active,
        version: s.rowVersion,
      })),
      total,
      q,
    );
  }
}
