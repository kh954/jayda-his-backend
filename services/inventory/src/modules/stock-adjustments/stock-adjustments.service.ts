import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  businessRule,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { Prisma } from '../../generated/prisma/client';
import { moneyStr, qtyStr } from '../stock/stock.format';
import { StockService } from '../stock/stock.service';
import {
  CreateStockAdjustmentDto,
  StockAdjustmentDto,
} from './dto/stock-adjustment.dto';

/** stock_ledger.ref_type of adjustment rows. ref_id is a new id per adjustment (there is no adjustment table). */
export const ADJUSTMENT_REF_TYPE = 'stock_adjustment';

@Injectable()
export class StockAdjustmentsService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly stock: StockService,
  ) {}

  /**
   * Corrects the stock of one batch in one store with an ADJUST ledger row, in ONE transaction:
   * mandatory reason note, witness + controlled_drug_log for controlled items, and for a negative
   * delta the batch is locked (lockBatches) and the balance may not go below zero.
   * No outbox event in phase 1 (spec section 7; the catalogue has no adjustment event).
   */
  create(
    dto: CreateStockAdjustmentDto,
    user: AuthUser,
    key: string | undefined,
  ): Promise<StockAdjustmentDto> {
    return this.idempotency.execute(
      {
        key,
        userId: user.sub,
        operation: 'POST /stock-adjustments',
        request: dto,
      },
      async (tx) => {
        const qtyDelta = new Prisma.Decimal(dto.qtyDelta);
        if (qtyDelta.eq(0))
          throw validationFailed('qtyDelta must not be 0', [
            { field: 'qtyDelta' },
          ]);
        const reasonNote = dto.reasonNote.trim();
        if (reasonNote.length < 3)
          throw validationFailed('reasonNote is required', [
            { field: 'reasonNote' },
          ]);

        const store = await tx.store.findUnique({ where: { id: dto.storeId } });
        if (!store) throw notFound('Store', dto.storeId);
        if (!store.active)
          throw businessRule('INVALID_STATE', 'The store is inactive');
        const item = await tx.item.findUnique({ where: { id: dto.itemId } });
        if (!item) throw notFound('Item', dto.itemId);
        const batch = await tx.batch.findUnique({ where: { id: dto.batchId } });
        if (!batch) throw notFound('Batch', dto.batchId);
        if (batch.itemId !== item.id)
          throw validationFailed('The batch belongs to another item', [
            { field: 'batchId' },
          ]);
        if (item.controlled && !dto.witnessStaffId) {
          throw businessRule(
            'CONTROLLED_WITNESS_REQUIRED',
            'A witness is required to adjust a controlled item',
          );
        }

        // A negative delta takes stock out: lock the batch first, then sum under the lock.
        if (qtyDelta.lt(0)) await this.stock.lockBatches(tx, [batch.id]);
        const [row] = await this.stock.balances(
          { storeId: store.id, batchIds: [batch.id] },
          tx,
        );
        const before = row?.qty ?? new Prisma.Decimal(0);
        const after = before.add(qtyDelta);
        if (after.lt(0)) {
          throw businessRule(
            'INSUFFICIENT_STOCK',
            'The adjustment would make the balance negative',
            {
              batchId: batch.id,
              availableQty: qtyStr(before),
              qtyDelta: qtyStr(qtyDelta),
            },
          );
        }

        const adjustmentId = randomUUID();
        const eventAt = new Date();
        const entry = await tx.stockLedger.create({
          data: {
            storeId: store.id,
            itemId: item.id,
            batchId: batch.id,
            qtyDelta,
            reason: 'ADJUST',
            refType: ADJUSTMENT_REF_TYPE,
            refId: adjustmentId,
            unitCost: batch.unitCost,
            eventAt,
            enteredBy: user.sub,
            note: reasonNote,
          },
        });
        let controlledDrugLogId: string | null = null;
        if (item.controlled) {
          const log = await tx.controlledDrugLog.create({
            data: {
              ledgerEntryId: entry.id,
              witnessId: dto.witnessStaffId!,
              patientId: null,
              reason: `Stock adjustment: ${reasonNote}`.slice(0, 500),
            },
          });
          controlledDrugLogId = log.id;
        }
        await writeAudit(tx, {
          actorUserId: user.sub,
          actorRole: user.roles.join(','),
          action: 'STOCK_ADJUSTED',
          resourceType: 'stock_ledger',
          resourceId: entry.id,
          outcome: 'SUCCESS',
          detail: {
            storeId: store.id,
            itemId: item.id,
            batchId: batch.id,
            qtyDelta: qtyStr(qtyDelta),
            reasonNote,
            witnessStaffId: dto.witnessStaffId ?? null,
          },
        });

        return {
          ledgerEntryId: entry.id,
          adjustmentId,
          storeId: store.id,
          itemId: item.id,
          batchId: batch.id,
          batchNo: batch.batchNo,
          qtyDelta: qtyStr(qtyDelta),
          unitCost: moneyStr(batch.unitCost),
          balanceAfter: qtyStr(after),
          reasonNote,
          controlledDrugLogId,
          eventAt: eventAt.toISOString(),
        };
      },
    );
  }
}
