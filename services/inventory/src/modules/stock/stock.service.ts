import { Injectable } from '@nestjs/common';
import { toPage, skipTake, PageDto } from '../../common/dto/pagination.dto';
import {
  businessRule,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import type { Tx } from '../../common/events/transaction-helpers';
import { ItemCategory, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { StockBalanceDto, StockBalanceQueryDto } from './dto/stock-balance.dto';
import {
  BatchDto,
  BatchListQueryDto,
  BatchSuggestionDto,
  BatchSuggestionQueryDto,
  ItemStockDto,
  ItemStockStoreDto,
} from './dto/stock-queries.dto';
import {
  StockLedgerEntryDto,
  StockLedgerQueryDto,
} from './dto/stock-ledger.dto';
import { dateOnly, moneyStr, qtyStr, todayUtc } from './stock.format';

/** One row of the stock balance: sum of stock_ledger.qty_delta per store, item and batch. */
export interface BalanceRow {
  storeId: string;
  storeName: string;
  itemId: string;
  itemCode: string;
  itemNameEn: string;
  category: ItemCategory;
  batchId: string;
  batchNo: string;
  expiryDate: Date | null;
  qty: Prisma.Decimal;
}

export interface BalanceFilter {
  storeId?: string;
  itemId?: string;
  itemIds?: string[];
  batchIds?: string[];
  category?: ItemCategory;
  /** Only batches that expire within this many days (expired ones included) */
  nearExpiryDays?: number;
  /** Include rows whose sum is 0 (default false) */
  includeZero?: boolean;
}

/** What pickFefo can choose from: one batch of one item in one store. */
export interface AvailableBatch {
  batchId: string;
  batchNo: string;
  expiryDate: Date | null;
  qty: Prisma.Decimal;
}

export interface Pick {
  batchId: string;
  batchNo: string;
  expiryDate: Date | null;
  qty: Prisma.Decimal;
}

/**
 * Shared stock logic. Stock is never stored: it is the sum of the append-only stock_ledger.
 * Used by goods receipts, dispensing and the stock queries.
 */
@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Current balances, computed with one GROUP BY over stock_ledger.
   * Pass `client = tx` to read inside a transaction (after lockBatches, so the sums cannot change).
   */
  async balances(
    filter: BalanceFilter,
    client: Tx | PrismaService = this.prisma,
  ): Promise<BalanceRow[]> {
    const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (filter.storeId)
      where.push(Prisma.sql`l.store_id = ${filter.storeId}::uuid`);
    if (filter.itemId)
      where.push(Prisma.sql`l.item_id = ${filter.itemId}::uuid`);
    if (filter.itemIds) {
      if (filter.itemIds.length === 0) return [];
      where.push(Prisma.sql`l.item_id = ANY(${filter.itemIds}::uuid[])`);
    }
    if (filter.batchIds) {
      if (filter.batchIds.length === 0) return [];
      where.push(Prisma.sql`l.batch_id = ANY(${filter.batchIds}::uuid[])`);
    }
    if (filter.category)
      where.push(Prisma.sql`i.category = ${filter.category}::item_category`);
    if (filter.nearExpiryDays !== undefined) {
      where.push(
        Prisma.sql`b.expiry_date IS NOT NULL AND b.expiry_date <= (${todayUtc()}::date + ${filter.nearExpiryDays}::int)`,
      );
    }
    const having = filter.includeZero
      ? Prisma.empty
      : Prisma.sql`HAVING SUM(l.qty_delta) <> 0`;

    const rows = await client.$queryRaw<
      {
        store_id: string;
        store_name: string;
        item_id: string;
        item_code: string;
        item_name_en: string;
        category: ItemCategory;
        batch_id: string;
        batch_no: string;
        expiry_date: Date | null;
        qty: string;
      }[]
    >`
      SELECT l.store_id, s.name AS store_name, l.item_id, i.code AS item_code, i.name_en AS item_name_en,
             i.category::text AS category, l.batch_id, b.batch_no, b.expiry_date, SUM(l.qty_delta)::text AS qty
      FROM stock_ledger l
      JOIN store s ON s.id = l.store_id
      JOIN item i ON i.id = l.item_id
      JOIN batch b ON b.id = l.batch_id
      WHERE ${Prisma.join(where, ' AND ')}
      GROUP BY l.store_id, s.name, l.item_id, i.code, i.name_en, i.category, l.batch_id, b.batch_no, b.expiry_date
      ${having}
      ORDER BY s.name, i.code, b.expiry_date NULLS LAST, b.batch_no`;

    return rows.map((r) => ({
      storeId: r.store_id,
      storeName: r.store_name,
      itemId: r.item_id,
      itemCode: r.item_code,
      itemNameEn: r.item_name_en,
      category: r.category,
      batchId: r.batch_id,
      batchNo: r.batch_no,
      expiryDate: r.expiry_date,
      qty: new Prisma.Decimal(r.qty),
    }));
  }

  /**
   * Locks the batch rows (SELECT ... FOR UPDATE) in id order, so two transactions that need
   * the same batches always lock them in the same order and cannot deadlock.
   * Every writer that takes stock out of a batch must lock it first: that is what stops two
   * vouchers from taking the last unit at the same time.
   */
  async lockBatches(tx: Tx, batchIds: string[]): Promise<void> {
    const ids = [...new Set(batchIds)].sort();
    if (ids.length === 0) return;
    await tx.$queryRaw`SELECT id FROM batch WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
  }

  /**
   * First-expiring-first-out pick. Pure: changes nothing.
   * Skips expired batches (expiry_date < today), uses batches without expiry last.
   * Throws BATCH_EXPIRED when only expired stock exists, INSUFFICIENT_STOCK when usable stock
   * does not cover the quantity.
   */
  pickFefo(
    available: AvailableBatch[],
    needed: Prisma.Decimal,
    today = todayUtc(),
    details?: Record<string, unknown>,
  ): Pick[] {
    const positive = available.filter((b) => b.qty.gt(0));
    const usable = positive
      .filter((b) => b.expiryDate === null || b.expiryDate >= today)
      .sort((a, b) => {
        if (a.expiryDate && b.expiryDate)
          return (
            a.expiryDate.getTime() - b.expiryDate.getTime() ||
            a.batchNo.localeCompare(b.batchNo)
          );
        if (a.expiryDate) return -1; // batches with an expiry date first
        if (b.expiryDate) return 1;
        return a.batchNo.localeCompare(b.batchNo);
      });

    const usableTotal = usable.reduce(
      (sum, b) => sum.add(b.qty),
      new Prisma.Decimal(0),
    );
    if (usableTotal.lt(needed)) {
      const expiredTotal = positive
        .filter((b) => b.expiryDate !== null && b.expiryDate < today)
        .reduce((sum, b) => sum.add(b.qty), new Prisma.Decimal(0));
      if (usableTotal.eq(0) && expiredTotal.gt(0)) {
        throw businessRule(
          'BATCH_EXPIRED',
          'Only expired batches are available',
          { ...details, expiredQty: qtyStr(expiredTotal) },
        );
      }
      throw businessRule(
        'INSUFFICIENT_STOCK',
        'Not enough stock to cover the quantity',
        {
          ...details,
          requestedQty: qtyStr(needed),
          availableQty: qtyStr(usableTotal),
        },
      );
    }

    const picks: Pick[] = [];
    let remaining = needed;
    for (const b of usable) {
      if (remaining.lte(0)) break;
      const take = Prisma.Decimal.min(b.qty, remaining);
      picks.push({
        batchId: b.batchId,
        batchNo: b.batchNo,
        expiryDate: b.expiryDate,
        qty: take,
      });
      remaining = remaining.sub(take);
    }
    return picks;
  }

  // ---- Read endpoints ----------------------------------------------------------------------

  async listBalances(q: StockBalanceQueryDto): Promise<StockBalanceDto[]> {
    const rows = await this.balances({
      storeId: q.storeId,
      itemId: q.itemId,
      category: q.category,
      nearExpiryDays: q.nearExpiryDays,
    });
    const today = todayUtc();
    return rows.map((r) => ({
      storeId: r.storeId,
      storeName: r.storeName,
      itemId: r.itemId,
      itemCode: r.itemCode,
      itemNameEn: r.itemNameEn,
      category: r.category,
      batchId: r.batchId,
      batchNo: r.batchNo,
      expiryDate: dateOnly(r.expiryDate),
      expired: r.expiryDate !== null && r.expiryDate < today,
      qty: qtyStr(r.qty),
    }));
  }

  async listLedger(
    q: StockLedgerQueryDto,
  ): Promise<PageDto<StockLedgerEntryDto>> {
    const where: Prisma.StockLedgerWhereInput = {
      storeId: q.storeId,
      itemId: q.itemId,
      batchId: q.batchId,
      reason: q.reason,
      refId: q.refId,
      eventAt:
        q.from || q.to
          ? {
              gte: q.from ? new Date(q.from) : undefined,
              lte: q.to ? new Date(q.to) : undefined,
            }
          : undefined,
    };
    const [rows, total] = await Promise.all([
      this.prisma.stockLedger.findMany({
        where,
        include: { batch: { select: { batchNo: true, expiryDate: true } } },
        orderBy: [{ eventAt: 'desc' }, { id: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.stockLedger.count({ where }),
    ]);
    return toPage(
      rows.map((r) => ({
        id: r.id,
        storeId: r.storeId,
        itemId: r.itemId,
        batchId: r.batchId,
        batchNo: r.batch.batchNo,
        expiryDate: dateOnly(r.batch.expiryDate),
        qtyDelta: qtyStr(r.qtyDelta),
        reason: r.reason,
        refType: r.refType,
        refId: r.refId,
        unitCost: moneyStr(r.unitCost),
        eventAt: r.eventAt.toISOString(),
        enteredBy: r.enteredBy,
        note: r.note,
        reversalOf: r.reversalOf,
      })),
      total,
      q,
    );
  }

  /** GET /items/{id}/stock: the item's balance per store and per batch. */
  async itemStock(itemId: string): Promise<ItemStockDto> {
    const item = await this.prisma.item.findUnique({ where: { id: itemId } });
    if (!item) throw notFound('Item', itemId);
    const today = todayUtc();
    const zero = new Prisma.Decimal(0);
    const stores = new Map<
      string,
      { dto: ItemStockStoreDto; total: Prisma.Decimal; usable: Prisma.Decimal }
    >();
    let total = zero;
    let usable = zero;
    for (const r of await this.balances({ itemId })) {
      const expired = r.expiryDate !== null && r.expiryDate < today;
      let entry = stores.get(r.storeId);
      if (!entry) {
        entry = {
          dto: {
            storeId: r.storeId,
            storeName: r.storeName,
            totalQty: '',
            usableQty: '',
            batches: [],
          },
          total: zero,
          usable: zero,
        };
        stores.set(r.storeId, entry);
      }
      entry.dto.batches.push({
        batchId: r.batchId,
        batchNo: r.batchNo,
        expiryDate: dateOnly(r.expiryDate),
        expired,
        qty: qtyStr(r.qty),
      });
      entry.total = entry.total.add(r.qty);
      total = total.add(r.qty);
      if (!expired) {
        entry.usable = entry.usable.add(r.qty);
        usable = usable.add(r.qty);
      }
    }
    return {
      itemId: item.id,
      itemCode: item.code,
      itemNameEn: item.nameEn,
      baseUom: item.baseUom,
      totalQty: qtyStr(total),
      usableQty: qtyStr(usable),
      stores: [...stores.values()].map((e) =>
        Object.assign(e.dto, {
          totalQty: qtyStr(e.total),
          usableQty: qtyStr(e.usable),
        }),
      ),
    };
  }

  /**
   * GET /batches. Without storeId: every batch (stock master), qty = balance in all stores.
   * With storeId: only batches held in that store (non-zero balance), qty = balance there.
   * Expired batches are left out unless includeExpired=true.
   */
  async listBatches(q: BatchListQueryDto): Promise<PageDto<BatchDto>> {
    const today = todayUtc();
    const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (q.itemId) where.push(Prisma.sql`b.item_id = ${q.itemId}::uuid`);
    if (q.expiringWithinDays !== undefined) {
      where.push(
        Prisma.sql`b.expiry_date IS NOT NULL AND b.expiry_date <= (${today}::date + ${q.expiringWithinDays}::int)`,
      );
    }
    if (!q.includeExpired)
      where.push(
        Prisma.sql`(b.expiry_date IS NULL OR b.expiry_date >= ${today}::date)`,
      );
    const storeJoin = q.storeId
      ? Prisma.sql`AND l.store_id = ${q.storeId}::uuid`
      : Prisma.empty;
    const having = q.storeId
      ? Prisma.sql`HAVING COALESCE(SUM(l.qty_delta), 0) <> 0`
      : Prisma.empty;
    const base = Prisma.sql`
      SELECT b.id, b.item_id, i.code AS item_code, b.batch_no, b.expiry_date, b.supplier_id, b.unit_cost::text AS unit_cost,
             b.received_at, b.row_version, COALESCE(SUM(l.qty_delta), 0)::text AS qty
      FROM batch b
      JOIN item i ON i.id = b.item_id
      LEFT JOIN stock_ledger l ON l.batch_id = b.id ${storeJoin}
      WHERE ${Prisma.join(where, ' AND ')}
      GROUP BY b.id, i.code
      ${having}`;
    const { skip, take } = skipTake(q);
    const [rows, count] = await Promise.all([
      this.prisma.$queryRaw<
        {
          id: string;
          item_id: string;
          item_code: string;
          batch_no: string;
          expiry_date: Date | null;
          supplier_id: string | null;
          unit_cost: string;
          received_at: Date;
          row_version: number;
          qty: string;
        }[]
      >`${base} ORDER BY b.expiry_date NULLS LAST, i.code, b.batch_no, b.id LIMIT ${take} OFFSET ${skip}`,
      this.prisma.$queryRaw<
        { total: bigint }[]
      >`SELECT COUNT(*) AS total FROM (${base}) x`,
    ]);
    return toPage(
      rows.map((r) => ({
        id: r.id,
        itemId: r.item_id,
        itemCode: r.item_code,
        batchNo: r.batch_no,
        expiryDate: dateOnly(r.expiry_date),
        expired: r.expiry_date !== null && r.expiry_date < today,
        supplierId: r.supplier_id,
        unitCost: moneyStr(r.unit_cost),
        receivedAt: r.received_at.toISOString(),
        qty: qtyStr(r.qty),
        version: r.row_version,
      })),
      Number(count[0]?.total ?? 0),
      q,
    );
  }

  /**
   * GET /batch-suggestions: what issue would pick right now (pickFefo on the current balances).
   * Changes nothing and locks nothing, so the real issue can still pick differently if stock moves.
   * Same errors as issue: 422 INSUFFICIENT_STOCK / BATCH_EXPIRED.
   */
  async suggest(q: BatchSuggestionQueryDto): Promise<BatchSuggestionDto> {
    const qty = new Prisma.Decimal(q.qty);
    if (qty.lte(0))
      throw validationFailed('qty must be greater than 0', [{ field: 'qty' }]);
    const [item, store] = await Promise.all([
      this.prisma.item.findUnique({
        where: { id: q.itemId },
        select: { id: true },
      }),
      this.prisma.store.findUnique({
        where: { id: q.storeId },
        select: { id: true },
      }),
    ]);
    if (!item) throw notFound('Item', q.itemId);
    if (!store) throw notFound('Store', q.storeId);
    const today = todayUtc();
    const available = (
      await this.balances({ storeId: q.storeId, itemId: q.itemId })
    ).map((r) => ({
      batchId: r.batchId,
      batchNo: r.batchNo,
      expiryDate: r.expiryDate,
      qty: r.qty,
    }));
    const usable = available
      .filter(
        (b) => b.qty.gt(0) && (b.expiryDate === null || b.expiryDate >= today),
      )
      .reduce((sum, b) => sum.add(b.qty), new Prisma.Decimal(0));
    const picks = this.pickFefo(available, qty, today, {
      itemId: q.itemId,
      storeId: q.storeId,
    });
    return {
      itemId: q.itemId,
      storeId: q.storeId,
      qty: qtyStr(qty),
      availableQty: qtyStr(usable),
      picks: picks.map((p) => ({
        batchId: p.batchId,
        batchNo: p.batchNo,
        expiryDate: dateOnly(p.expiryDate),
        qty: qtyStr(p.qty),
      })),
    };
  }
}
