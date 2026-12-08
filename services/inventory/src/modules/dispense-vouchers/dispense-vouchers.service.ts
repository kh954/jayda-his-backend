import { Injectable } from '@nestjs/common';
import {
  businessRule,
  conflict,
  forbidden,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import {
  Tx,
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { nextNumber } from '../stock/number-sequence';
import { dateOnly, qtyStr, todayUtc } from '../stock/stock.format';
import { AvailableBatch, Pick, StockService } from '../stock/stock.service';
import {
  CancelDispenseVoucherDto,
  CreateDispenseVoucherDto,
  DispensePickDto,
  DispenseVoucherDto,
  IssueDispenseVoucherDto,
} from './dto/dispense-voucher.dto';

/** stock_ledger.ref_type of the rows written when a voucher line is issued. */
export const DISPENSE_REF_TYPE = 'dispense_line';
/**
 * stock_ledger.ref_type of the reversal rows written when an ISSUED voucher is cancelled (decisions log #2).
 * ref_id is the voucher LINE id, so two lines taking the same item and batch never collide on the unique key.
 */
export const CANCEL_REF_TYPE = 'dispense_voucher_cancel';

const VOUCHER_INCLUDE = {
  store: true,
  lines: {
    include: { item: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.DispenseVoucherInclude;

type VoucherWithLines = Prisma.DispenseVoucherGetPayload<{
  include: typeof VOUCHER_INCLUDE;
}>;

@Injectable()
export class DispenseVouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly stock: StockService,
  ) {}

  /** Creates a DRAFT voucher with its lines. No stock moves until issue. */
  create(
    dto: CreateDispenseVoucherDto,
    user: AuthUser,
    key: string | undefined,
  ): Promise<DispenseVoucherDto> {
    return this.idempotency.execute(
      {
        key,
        userId: user.sub,
        operation: 'POST /dispense-vouchers',
        request: dto,
      },
      async (tx) => {
        const store = await tx.store.findUnique({ where: { id: dto.storeId } });
        if (!store) throw notFound('Store', dto.storeId);
        if (!store.active)
          throw businessRule('INVALID_STATE', 'The store is inactive');

        const items = new Map(
          (
            await tx.item.findMany({
              where: {
                id: { in: [...new Set(dto.lines.map((l) => l.itemId))] },
              },
            })
          ).map((i) => [i.id, i]),
        );
        const requestedBatchIds = dto.lines
          .map((l) => l.batchId)
          .filter((b): b is string => !!b);
        const batches = new Map(
          (
            await tx.batch.findMany({
              where: { id: { in: requestedBatchIds } },
            })
          ).map((b) => [b.id, b]),
        );
        dto.lines.forEach((line, index) => {
          const item = items.get(line.itemId);
          if (!item) throw notFound('Item', line.itemId);
          if (!item.active)
            throw businessRule(
              'INVALID_STATE',
              `Item ${item.code} is inactive`,
              { lineIndex: index },
            );
          if (new Prisma.Decimal(line.qty).lte(0))
            throw validationFailed('qty must be greater than 0', [
              { field: `lines.${index}.qty` },
            ]);
          if (line.batchId) {
            const batch = batches.get(line.batchId);
            if (!batch) throw notFound('Batch', line.batchId);
            if (batch.itemId !== line.itemId)
              throw validationFailed('The batch belongs to another item', [
                { field: `lines.${index}.batchId` },
              ]);
          }
        });

        const voucherNo = await nextNumber(tx, 'dispense_voucher', 'DV');
        const voucher = await tx.dispenseVoucher.create({
          data: {
            voucherNo,
            patientId: dto.patientId,
            patientName: dto.patientName ?? null,
            patientMrn: dto.patientMrn ?? null,
            visitId: dto.visitId ?? null,
            storeId: dto.storeId,
            status: 'DRAFT',
            lines: {
              create: dto.lines.map((l) => ({
                itemId: l.itemId,
                qty: new Prisma.Decimal(l.qty),
                batchId: l.batchId ?? null,
              })),
            },
          },
          include: VOUCHER_INCLUDE,
        });
        await writeAudit(tx, {
          actorUserId: user.sub,
          actorRole: user.roles.join(','),
          action: 'DISPENSE_VOUCHER_CREATED',
          resourceType: 'dispense_voucher',
          resourceId: voucher.id,
          patientId: voucher.patientId,
          outcome: 'SUCCESS',
          detail: {
            voucherNo,
            storeId: voucher.storeId,
            lines: voucher.lines.map((l) => ({
              itemId: l.itemId,
              qty: qtyStr(l.qty),
            })),
          },
        });
        return toVoucherDto(voucher, new Map());
      },
    );
  }

  async get(id: string): Promise<DispenseVoucherDto> {
    const voucher = await this.prisma.dispenseVoucher.findUnique({
      where: { id },
      include: VOUCHER_INCLUDE,
    });
    if (!voucher) throw notFound('Dispense voucher', id);
    return toVoucherDto(
      voucher,
      await this.picksFor(
        this.prisma,
        voucher.lines.map((l) => l.id),
      ),
    );
  }

  /**
   * Issues a DRAFT voucher (spec section 6). Inside ONE transaction opened by IdempotencyService:
   * lock the voucher, check version/status/witness, lock the candidate batches in id order, re-sum
   * their stock, pick first-expiring-first per line, write negative DISPENSE ledger rows (one per
   * batch picked), controlled_drug_log rows, set ISSUED, audit and ItemDispensed.
   * Phase 1: item.deduct_trigger is NOT checked (see README, phase-2 rule).
   */
  issue(
    id: string,
    dto: IssueDispenseVoucherDto,
    user: AuthUser,
    key: string | undefined,
  ): Promise<DispenseVoucherDto> {
    const witnessStaffId = dto.witnessStaffId ?? null;
    return this.idempotency.execute(
      {
        key,
        userId: user.sub,
        operation: `POST /dispense-vouchers/${id}/issue`,
        request: { voucherId: id, version: dto.version, witnessStaffId },
      },
      async (tx) => {
        // 1. Lock the voucher so it cannot be issued twice at the same time.
        const locked = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM dispense_voucher WHERE id = ${id}::uuid FOR UPDATE`;
        if (locked.length === 0) throw notFound('Dispense voucher', id);
        const voucher = await tx.dispenseVoucher.findUnique({
          where: { id },
          include: VOUCHER_INCLUDE,
        });
        if (!voucher) throw notFound('Dispense voucher', id);

        // Preconditions
        if (voucher.rowVersion !== dto.version) {
          throw conflict(
            'VERSION_STALE',
            'The voucher was changed by someone else. Reload it and try again',
            { currentVersion: voucher.rowVersion },
          );
        }
        if (voucher.status !== 'DRAFT')
          throw businessRule(
            'INVALID_STATE',
            `Only a DRAFT voucher can be issued (status is ${voucher.status})`,
          );
        if (!voucher.store.active)
          throw businessRule('INVALID_STATE', 'The store is inactive');
        const inactive = voucher.lines.find((l) => !l.item.active);
        if (inactive)
          throw businessRule(
            'INVALID_STATE',
            `Item ${inactive.item.code} is inactive`,
            { lineId: inactive.id },
          );
        if (!user.staffId)
          throw forbidden(
            'Issuing needs a staff account (the token has no staffId)',
          );
        const controlledLines = voucher.lines.filter((l) => l.item.controlled);
        if (controlledLines.length > 0 && !witnessStaffId) {
          throw businessRule(
            'CONTROLLED_WITNESS_REQUIRED',
            'A witness is required to issue a controlled item',
            {
              lineIds: controlledLines.map((l) => l.id),
            },
          );
        }

        // 2-3. Candidate batches, lock them in id order, then sum the ledger again under the lock.
        const itemIds = [...new Set(voucher.lines.map((l) => l.itemId))];
        const candidates = await this.stock.balances(
          { storeId: voucher.storeId, itemIds },
          tx,
        );
        const candidateIds = candidates
          .filter((c) => c.qty.gt(0))
          .map((c) => c.batchId);
        await this.stock.lockBatches(tx, candidateIds);
        const fresh = await this.stock.balances(
          { storeId: voucher.storeId, batchIds: candidateIds },
          tx,
        );
        const working = new Map(fresh.map((r) => [r.batchId, { ...r }]));

        // 2 + 4. First-expiring-first per line. Expired batches skipped. Errors write nothing (transaction rolls back).
        const today = todayUtc();
        const plan: {
          lineId: string;
          itemId: string;
          controlled: boolean;
          picks: Pick[];
        }[] = [];
        for (const line of voucher.lines) {
          const available: AvailableBatch[] = [...working.values()]
            .filter(
              (r) =>
                r.itemId === line.itemId &&
                (!line.batchId || r.batchId === line.batchId),
            )
            .map((r) => ({
              batchId: r.batchId,
              batchNo: r.batchNo,
              expiryDate: r.expiryDate,
              qty: r.qty,
            }));
          const picks = this.stock.pickFefo(available, line.qty, today, {
            lineId: line.id,
            itemId: line.itemId,
            itemCode: line.item.code,
          });
          for (const p of picks)
            working.get(p.batchId)!.qty = working
              .get(p.batchId)!
              .qty.sub(p.qty);
          plan.push({
            lineId: line.id,
            itemId: line.itemId,
            controlled: line.item.controlled,
            picks,
          });
        }

        // 5-6. Ledger rows (negative) and controlled drug log rows.
        const pickedIds = [
          ...new Set(plan.flatMap((p) => p.picks.map((x) => x.batchId))),
        ];
        const costs = new Map(
          (
            await tx.batch.findMany({
              where: { id: { in: pickedIds } },
              select: { id: true, unitCost: true },
            })
          ).map((b) => [b.id, b.unitCost]),
        );
        const now = new Date();
        const events: {
          lineId: string;
          itemId: string;
          batchId: string;
          qty: string;
        }[] = [];
        for (const line of plan) {
          for (const pick of line.picks) {
            const entry = await tx.stockLedger.create({
              data: {
                storeId: voucher.storeId,
                itemId: line.itemId,
                batchId: pick.batchId,
                qtyDelta: pick.qty.neg(),
                reason: 'DISPENSE',
                refType: DISPENSE_REF_TYPE,
                refId: line.lineId,
                unitCost: costs.get(pick.batchId)!,
                eventAt: now,
                enteredBy: user.sub,
              },
            });
            if (line.controlled) {
              await tx.controlledDrugLog.create({
                data: {
                  ledgerEntryId: entry.id,
                  witnessId: witnessStaffId!,
                  patientId: voucher.patientId,
                  reason: `Dispense voucher ${voucher.voucherNo}`,
                },
              });
            }
            events.push({
              lineId: line.lineId,
              itemId: line.itemId,
              batchId: pick.batchId,
              qty: qtyStr(pick.qty),
            });
          }
        }

        // 7. ISSUED, issuer, time, row_version + 1 (the row is locked, the version was checked above).
        const updated = await tx.dispenseVoucher.update({
          where: { id },
          data: {
            status: 'ISSUED',
            issuedBy: user.staffId,
            issuedAt: now,
            rowVersion: { increment: 1 },
          },
          include: VOUCHER_INCLUDE,
        });

        // 8. Audit + event in the same transaction.
        await writeAudit(tx, {
          actorUserId: user.sub,
          actorRole: user.roles.join(','),
          action: 'DISPENSE_ISSUED',
          resourceType: 'dispense_voucher',
          resourceId: id,
          patientId: voucher.patientId,
          outcome: 'SUCCESS',
          detail: {
            voucherNo: voucher.voucherNo,
            witnessStaffId,
            picks: events,
          },
        });
        await writeOutbox(tx, {
          aggregateType: 'dispense_voucher',
          aggregateId: id,
          eventType: 'ItemDispensed',
          payload: {
            voucherId: id,
            voucherNo: voucher.voucherNo,
            patientId: voucher.patientId,
            visitId: voucher.visitId,
            storeId: voucher.storeId,
            lines: events,
            occurredAt: now.toISOString(),
          },
        });

        // Response: picks per line read back from the ledger.
        return toVoucherDto(
          updated,
          await this.picksFor(
            tx,
            updated.lines.map((l) => l.id),
          ),
        );
      },
    );
  }

  /**
   * Cancels a voucher (spec: CANCELLED from DRAFT or ISSUED), in ONE transaction with the voucher row locked.
   * - DRAFT: status CANCELLED only (no stock moved yet).
   * - ISSUED: one reversal stock_ledger row per DISPENSE row of the voucher (decisions log #2): reason DISPENSE,
   *   positive qty, ref_type 'dispense_voucher_cancel', ref_id = the line id, reversal_of = the original row,
   *   same store, batch and unit cost. Controlled lines need a witness and get a controlled_drug_log row per reversal.
   * - Any other status: 422 INVALID_STATE.
   * Audit row only: NO outbox event, because DispenseVoucherCancelled is still OPEN in the decisions log.
   */
  async cancel(
    id: string,
    dto: CancelDispenseVoucherDto,
    user: AuthUser,
  ): Promise<DispenseVoucherDto> {
    const reason = dto.reason.trim();
    if (reason.length < 3)
      throw validationFailed('reason is required', [{ field: 'reason' }]);
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM dispense_voucher WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Dispense voucher', id);
      const voucher = await tx.dispenseVoucher.findUnique({
        where: { id },
        include: VOUCHER_INCLUDE,
      });
      if (!voucher) throw notFound('Dispense voucher', id);
      if (voucher.rowVersion !== dto.version) {
        throw conflict(
          'VERSION_STALE',
          'The voucher was changed by someone else. Reload it and try again',
          { currentVersion: voucher.rowVersion },
        );
      }
      if (voucher.status !== 'DRAFT' && voucher.status !== 'ISSUED') {
        throw businessRule(
          'INVALID_STATE',
          `Only a DRAFT or ISSUED voucher can be cancelled (status is ${voucher.status})`,
        );
      }

      const wasIssued = voucher.status === 'ISSUED';
      const reversals: {
        lineId: string;
        itemId: string;
        batchId: string;
        qty: string;
        reversalOf: string;
      }[] = [];
      if (wasIssued) {
        const controlledLineIds = new Set(
          voucher.lines.filter((l) => l.item.controlled).map((l) => l.id),
        );
        const originals = await tx.stockLedger.findMany({
          where: {
            refType: DISPENSE_REF_TYPE,
            refId: { in: voucher.lines.map((l) => l.id) },
            reason: 'DISPENSE',
            reversalOf: null,
            reversedBy: null,
          },
          orderBy: [{ eventAt: 'asc' }, { id: 'asc' }],
        });
        if (
          originals.some((o) => controlledLineIds.has(o.refId)) &&
          !dto.witnessStaffId
        ) {
          throw businessRule(
            'CONTROLLED_WITNESS_REQUIRED',
            'A witness is required to return a controlled item to stock',
            {
              lineIds: [...controlledLineIds],
            },
          );
        }
        const now = new Date();
        for (const o of originals) {
          // Positive movement back into the same batch: no batch lock needed (stock only goes up).
          const entry = await tx.stockLedger.create({
            data: {
              storeId: o.storeId,
              itemId: o.itemId,
              batchId: o.batchId,
              qtyDelta: o.qtyDelta.neg(),
              reason: 'DISPENSE',
              refType: CANCEL_REF_TYPE,
              refId: o.refId,
              unitCost: o.unitCost,
              eventAt: now,
              enteredBy: user.sub,
              note: reason.slice(0, 500),
              reversalOf: o.id,
            },
          });
          if (controlledLineIds.has(o.refId)) {
            await tx.controlledDrugLog.create({
              data: {
                ledgerEntryId: entry.id,
                witnessId: dto.witnessStaffId!,
                patientId: voucher.patientId,
                reason: `Cancel of dispense voucher ${voucher.voucherNo}`,
              },
            });
          }
          reversals.push({
            lineId: o.refId,
            itemId: o.itemId,
            batchId: o.batchId,
            qty: qtyStr(o.qtyDelta.neg()),
            reversalOf: o.id,
          });
        }
      }

      const updated = await tx.dispenseVoucher.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledBy: user.sub,
          cancelledAt: new Date(),
          cancelReason: reason.slice(0, 500),
          rowVersion: { increment: 1 },
        },
        include: VOUCHER_INCLUDE,
      });
      await writeAudit(tx, {
        actorUserId: user.sub,
        actorRole: user.roles.join(','),
        action: 'DISPENSE_VOUCHER_CANCELLED',
        resourceType: 'dispense_voucher',
        resourceId: id,
        patientId: voucher.patientId,
        outcome: 'SUCCESS',
        detail: {
          voucherNo: voucher.voucherNo,
          fromStatus: voucher.status,
          reason,
          witnessStaffId: dto.witnessStaffId ?? null,
          reversals,
        },
      });
      // No writeOutbox: DispenseVoucherCancelled is OPEN (docs/inventory-spec.md section 10, "For billing-service").
      return toVoucherDto(
        updated,
        await this.picksFor(
          tx,
          updated.lines.map((l) => l.id),
        ),
      );
    });
  }

  /** The batches taken for each line: the DISPENSE ledger rows of the line that are not reversals. */
  private async picksFor(
    client: Tx | PrismaService,
    lineIds: string[],
  ): Promise<Map<string, DispensePickDto[]>> {
    const result = new Map<string, DispensePickDto[]>();
    if (lineIds.length === 0) return result;
    const rows = await client.stockLedger.findMany({
      where: {
        refType: DISPENSE_REF_TYPE,
        refId: { in: lineIds },
        reason: 'DISPENSE',
        reversalOf: null,
      },
      include: {
        batch: { select: { batchNo: true, expiryDate: true } },
        reversedBy: { select: { id: true } },
      },
    });
    for (const r of rows) {
      const list = result.get(r.refId) ?? [];
      list.push({
        ledgerEntryId: r.id,
        batchId: r.batchId,
        batchNo: r.batch.batchNo,
        expiryDate: dateOnly(r.batch.expiryDate),
        qty: qtyStr(r.qtyDelta.neg()),
        reversed: !!r.reversedBy,
      });
      result.set(r.refId, list);
    }
    // Same order as the FEFO pick: earliest expiry first, no expiry last.
    for (const list of result.values()) {
      list.sort(
        (a, b) =>
          (a.expiryDate ?? '9999-12-31').localeCompare(
            b.expiryDate ?? '9999-12-31',
          ) || a.batchNo.localeCompare(b.batchNo),
      );
    }
    return result;
  }
}

function toVoucherDto(
  v: VoucherWithLines,
  picks: Map<string, DispensePickDto[]>,
): DispenseVoucherDto {
  return {
    id: v.id,
    voucherNo: v.voucherNo,
    patientId: v.patientId,
    patientName: v.patientName,
    patientMrn: v.patientMrn,
    visitId: v.visitId,
    storeId: v.storeId,
    status: v.status,
    issuedBy: v.issuedBy,
    issuedAt: v.issuedAt ? v.issuedAt.toISOString() : null,
    cancelledBy: v.cancelledBy,
    cancelledAt: v.cancelledAt ? v.cancelledAt.toISOString() : null,
    cancelReason: v.cancelReason,
    createdAt: v.createdAt.toISOString(),
    version: v.rowVersion,
    lines: v.lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      itemCode: l.item.code,
      itemNameEn: l.item.nameEn,
      controlled: l.item.controlled,
      qty: qtyStr(l.qty),
      requestedBatchId: l.batchId,
      picks: picks.get(l.id) ?? [],
    })),
  };
}
