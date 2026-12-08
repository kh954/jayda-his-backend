import { Injectable } from '@nestjs/common';
import {
  businessRule,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import {
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { Prisma } from '../../generated/prisma/client';
import { nextNumber } from '../stock/number-sequence';
import { dateOnly, moneyStr, qtyStr, todayUtc } from '../stock/stock.format';
import {
  CreateGoodsReceiptDto,
  GoodsReceiptDto,
  GoodsReceiptLineDto,
} from './dto/goods-receipt.dto';

/** Batch used by items that do not require a batch (one per item, no expiry). */
export const DEFAULT_BATCH_NO = 'DEFAULT';

@Injectable()
export class GoodsReceiptsService {
  constructor(private readonly idempotency: IdempotencyService) {}

  /**
   * Receives goods into a store in ONE transaction: creates or reuses batches, writes the receipt
   * and its lines, one RECEIPT stock_ledger row per line, a controlled_drug_log row per controlled
   * line, the audit row and the StockReceived outbox event. Safe to repeat with the same Idempotency-Key.
   */
  create(
    dto: CreateGoodsReceiptDto,
    user: AuthUser,
    key: string | undefined,
  ): Promise<GoodsReceiptDto> {
    return this.idempotency.execute(
      {
        key,
        userId: user.sub,
        operation: 'POST /goods-receipts',
        request: dto,
      },
      async (tx) => {
        const supplier = await tx.supplier.findUnique({
          where: { id: dto.supplierId },
        });
        if (!supplier) throw notFound('Supplier', dto.supplierId);
        if (!supplier.active)
          throw businessRule('INVALID_STATE', 'The supplier is inactive');
        const store = await tx.store.findUnique({ where: { id: dto.storeId } });
        if (!store) throw notFound('Store', dto.storeId);
        if (!store.active)
          throw businessRule('INVALID_STATE', 'The store is inactive');

        const itemIds = [...new Set(dto.lines.map((l) => l.itemId))];
        const items = new Map(
          (await tx.item.findMany({ where: { id: { in: itemIds } } })).map(
            (i) => [i.id, i],
          ),
        );
        const today = todayUtc();

        // Validate every line before writing anything.
        const plan = dto.lines.map((line, index) => {
          const item = items.get(line.itemId);
          if (!item) throw notFound('Item', line.itemId);
          if (!item.active)
            throw businessRule(
              'INVALID_STATE',
              `Item ${item.code} is inactive`,
              { lineIndex: index },
            );
          const qty = new Prisma.Decimal(line.qty);
          if (qty.lte(0))
            throw validationFailed('qty must be greater than 0', [
              { field: `lines.${index}.qty` },
            ]);
          const tracksBatch = item.requiresBatch || item.requiresExpiry;
          if (tracksBatch && !line.batchNo?.trim()) {
            throw validationFailed(
              `Item ${item.code} requires a batch number`,
              [{ field: `lines.${index}.batchNo` }],
            );
          }
          if (item.requiresExpiry && !line.expiryDate) {
            throw validationFailed(
              `Item ${item.code} requires an expiry date`,
              [{ field: `lines.${index}.expiryDate` }],
            );
          }
          if (!tracksBatch && (line.batchNo || line.expiryDate)) {
            throw validationFailed(
              `Item ${item.code} does not track batches: leave batchNo and expiryDate out`,
              [{ field: `lines.${index}` }],
            );
          }
          const expiryDate = line.expiryDate
            ? new Date(`${line.expiryDate}T00:00:00.000Z`)
            : null;
          if (expiryDate && Number.isNaN(expiryDate.getTime())) {
            throw validationFailed('expiryDate is not a valid date', [
              { field: `lines.${index}.expiryDate` },
            ]);
          }
          if (expiryDate && expiryDate < today) {
            throw businessRule(
              'BATCH_EXPIRED',
              'Cannot receive a batch that is already expired',
              { lineIndex: index, expiryDate: line.expiryDate },
            );
          }
          return {
            index,
            item,
            qty,
            unitCost: new Prisma.Decimal(line.unitCost),
            batchNo: tracksBatch ? line.batchNo!.trim() : DEFAULT_BATCH_NO,
            expiryDate,
          };
        });
        if (plan.some((p) => p.item.controlled) && !dto.witnessStaffId) {
          throw businessRule(
            'CONTROLLED_WITNESS_REQUIRED',
            'A witness is required to receive a controlled item',
          );
        }

        const receivedAt = dto.receivedAt
          ? new Date(dto.receivedAt)
          : new Date();
        const receiptNo = await nextNumber(tx, 'goods_receipt', 'GR');
        const receipt = await tx.goodsReceipt.create({
          data: {
            receiptNo,
            supplierId: dto.supplierId,
            storeId: dto.storeId,
            receivedAt,
            receivedBy: user.sub,
            supplierRef: dto.supplierRef ?? null,
            note: dto.note ?? null,
          },
        });

        const lines: GoodsReceiptLineDto[] = [];
        for (const p of plan) {
          // Existing batch: the expiry must match (open point 1 of the spec: reject, BATCH_EXPIRY_MISMATCH).
          let batch = await tx.batch.findUnique({
            where: {
              itemId_batchNo: { itemId: p.item.id, batchNo: p.batchNo },
            },
          });
          const newBatch = !batch;
          if (batch) {
            if (dateOnly(batch.expiryDate) !== dateOnly(p.expiryDate)) {
              throw businessRule(
                'BATCH_EXPIRY_MISMATCH',
                `Batch ${p.batchNo} of ${p.item.code} already exists with another expiry date`,
                {
                  lineIndex: p.index,
                  batchNo: p.batchNo,
                  existingExpiryDate: dateOnly(batch.expiryDate),
                  requestedExpiryDate: dateOnly(p.expiryDate),
                },
              );
            }
          } else {
            batch = await tx.batch.create({
              data: {
                itemId: p.item.id,
                batchNo: p.batchNo,
                expiryDate: p.expiryDate,
                supplierId: dto.supplierId,
                unitCost: p.unitCost,
                receivedAt,
              },
            });
          }

          const line = await tx.goodsReceiptLine.create({
            data: {
              receiptId: receipt.id,
              itemId: p.item.id,
              batchId: batch.id,
              qty: p.qty,
              unitCost: p.unitCost,
            },
          });
          const ledger = await tx.stockLedger.create({
            data: {
              storeId: dto.storeId,
              itemId: p.item.id,
              batchId: batch.id,
              qtyDelta: p.qty,
              reason: 'RECEIPT',
              refType: 'goods_receipt_line',
              refId: line.id,
              unitCost: p.unitCost,
              eventAt: receivedAt,
              enteredBy: user.sub,
            },
          });
          if (p.item.controlled) {
            await tx.controlledDrugLog.create({
              data: {
                ledgerEntryId: ledger.id,
                witnessId: dto.witnessStaffId!,
                patientId: null,
                reason: `Goods receipt ${receiptNo}`,
              },
            });
          }
          lines.push({
            id: line.id,
            itemId: p.item.id,
            batchId: batch.id,
            batchNo: batch.batchNo,
            expiryDate: dateOnly(batch.expiryDate),
            qty: qtyStr(p.qty),
            unitCost: moneyStr(p.unitCost),
            newBatch,
            ledgerEntryId: ledger.id,
          });
        }

        await writeAudit(tx, {
          actorUserId: user.sub,
          actorRole: user.roles.join(','),
          action: 'GOODS_RECEIVED',
          resourceType: 'goods_receipt',
          resourceId: receipt.id,
          outcome: 'SUCCESS',
          detail: {
            receiptNo,
            storeId: dto.storeId,
            supplierId: dto.supplierId,
            lines: lines.map((l) => ({
              itemId: l.itemId,
              batchId: l.batchId,
              qty: l.qty,
            })),
          },
        });
        await writeOutbox(tx, {
          aggregateType: 'goods_receipt',
          aggregateId: receipt.id,
          eventType: 'StockReceived',
          payload: {
            receiptId: receipt.id,
            receiptNo,
            storeId: dto.storeId,
            supplierId: dto.supplierId,
            lines: lines.map((l) => ({
              itemId: l.itemId,
              batchId: l.batchId,
              qty: l.qty,
              unitCost: l.unitCost,
            })),
            occurredAt: receivedAt.toISOString(),
          },
        });

        return {
          id: receipt.id,
          receiptNo,
          supplierId: receipt.supplierId,
          storeId: receipt.storeId,
          receivedAt: receipt.receivedAt.toISOString(),
          receivedBy: receipt.receivedBy,
          supplierRef: receipt.supplierRef,
          note: receipt.note,
          version: receipt.rowVersion,
          lines,
        };
      },
    );
  }
}
