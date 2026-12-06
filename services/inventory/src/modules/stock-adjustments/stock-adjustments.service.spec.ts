import { AppException } from '../../common/errors/app.exception';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { SEED_IDS } from '../../common/seed-ids';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { StockService } from '../stock/stock.service';
import { StockAdjustmentsService } from './stock-adjustments.service';

// PrismaService is mocked; IdempotencyService is the real code; StockService.balances / lockBatches are stubbed.

const user: AuthUser = {
  sub: SEED_IDS.userAdmin001,
  staffId: SEED_IDS.staffAdmin001,
  roles: ['DEV'],
  permissions: ['inventory.stock.adjust'],
};
const BATCH_ID = '42da9f25-a954-41ac-84d7-20047f4361c6';

describe('StockAdjustmentsService', () => {
  it('refuses a negative adjustment below zero with 422 INSUFFICIENT_STOCK, after locking the batch, and writes nothing', async () => {
    const tx = {
      store: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: SEED_IDS.storePharmacy, active: true }),
      },
      item: {
        findUnique: jest
          .fn()
          .mockResolvedValue({
            id: SEED_IDS.itemParacetamol500,
            controlled: false,
          }),
      },
      batch: {
        findUnique: jest
          .fn()
          .mockResolvedValue({
            id: BATCH_ID,
            itemId: SEED_IDS.itemParacetamol500,
            batchNo: 'PARA-NEAR',
            unitCost: new Prisma.Decimal('0.48'),
          }),
      },
      stockLedger: { create: jest.fn() },
      controlledDrugLog: { create: jest.fn() },
      auditEvent: { findFirst: jest.fn(), create: jest.fn() },
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        delete: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest
        .fn()
        .mockImplementation(async (work: (t: typeof tx) => unknown) =>
          work(tx),
        ),
    } as unknown as PrismaService;
    const stock = new StockService(prisma);
    const lockBatches = jest
      .spyOn(stock, 'lockBatches')
      .mockResolvedValue(undefined);
    // 30 in the batch; asking to take 31 out
    jest
      .spyOn(stock, 'balances')
      .mockResolvedValue([
        {
          storeId: SEED_IDS.storePharmacy,
          storeName: 'Pharmacy',
          itemId: SEED_IDS.itemParacetamol500,
          itemCode: 'DRG-0001',
          itemNameEn: '',
          category: 'DRUG',
          batchId: BATCH_ID,
          batchNo: 'PARA-NEAR',
          expiryDate: null,
          qty: new Prisma.Decimal('30'),
        },
      ]);
    const service = new StockAdjustmentsService(
      new IdempotencyService(prisma),
      stock,
    );

    const error = await service
      .create(
        {
          storeId: SEED_IDS.storePharmacy,
          itemId: SEED_IDS.itemParacetamol500,
          batchId: BATCH_ID,
          qtyDelta: '-31',
          reasonNote: 'Shelf count',
        },
        user,
        'key-1',
      )
      .then(
        () => undefined,
        (e: unknown) => e,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).getStatus()).toBe(422);
    expect((error as AppException).reason).toBe('INSUFFICIENT_STOCK');
    expect((error as AppException).details).toMatchObject({
      availableQty: '30.000',
      qtyDelta: '-31.000',
    });
    expect(lockBatches).toHaveBeenCalledWith(tx, [BATCH_ID]);
    expect(tx.stockLedger.create).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
    expect(tx.idempotencyKey.create).not.toHaveBeenCalled();
  });
});
