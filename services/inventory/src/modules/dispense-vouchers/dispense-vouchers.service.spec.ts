import { AppException } from '../../common/errors/app.exception';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { SEED_IDS } from '../../common/seed-ids';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { BalanceRow, StockService } from '../stock/stock.service';
import { DispenseVouchersService } from './dispense-vouchers.service';

// PrismaService is mocked with a small in-memory ledger. IdempotencyService and StockService.pickFefo
// are the real code; StockService.balances / lockBatches (raw SQL) are stubbed with the seed's pharmacy stock.

const VOUCHER_ID = '85558dcb-50cc-4527-8903-a725f076cdde';
const LINE_PARA = '7b8a29e3-78c1-43dd-8d50-b26b55228433';
const LINE_FEN = 'ca059055-49ee-4d3c-888d-32b6f353beaf';
const BATCH = {
  near: 'b-near',
  main: 'b-main',
  expired: 'b-expired',
  fen: 'b-fen',
};

const user: AuthUser = {
  sub: SEED_IDS.userAdmin001,
  staffId: SEED_IDS.staffPharmacist001,
  roles: ['DEV'],
  permissions: ['inventory.dispense.issue'],
};

function day(offset: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
}

const item = (id: string, code: string, controlled: boolean) => ({
  id,
  code,
  nameEn: code,
  controlled,
  active: true,
});
const PARA = item(SEED_IDS.itemParacetamol500, 'DRG-0001', false);
const FEN = item(SEED_IDS.itemFentanylControlled, 'DRG-0002', true);

function balance(
  itemId: string,
  batchId: string,
  batchNo: string,
  expiryDate: Date | null,
  qty: string,
): BalanceRow {
  return {
    storeId: SEED_IDS.storePharmacy,
    storeName: 'Pharmacy',
    itemId,
    itemCode: '',
    itemNameEn: '',
    category: 'DRUG',
    batchId,
    batchNo,
    expiryDate,
    qty: new Prisma.Decimal(qty),
  };
}
/** Same stock as the seed's pharmacy: near-expiry 30, normal 500, expired 50 paracetamol; 20 fentanyl. */
const PHARMACY_STOCK: BalanceRow[] = [
  balance(PARA.id, BATCH.near, 'PARA-NEAR', day(20), '30'),
  balance(PARA.id, BATCH.main, 'PARA-MAIN', day(540), '500'),
  balance(PARA.id, BATCH.expired, 'PARA-EXP', day(-30), '50'),
  balance(FEN.id, BATCH.fen, 'FEN-1', day(365), '20'),
];

function buildVoucher(
  lines: { id: string; item: ReturnType<typeof item>; qty: string }[],
  status = 'DRAFT',
  rowVersion = 1,
) {
  return {
    id: VOUCHER_ID,
    voucherNo: 'DV-000001',
    patientId: SEED_IDS.patient003,
    patientName: 'Test Patient Three',
    patientMrn: null,
    visitId: SEED_IDS.visit001,
    storeId: SEED_IDS.storePharmacy,
    status,
    issuedBy: null as string | null,
    issuedAt: null as Date | null,
    cancelledBy: null as string | null,
    cancelledAt: null as Date | null,
    cancelReason: null as string | null,
    createdAt: new Date(),
    rowVersion,
    store: { id: SEED_IDS.storePharmacy, active: true },
    lines: lines.map((l) => ({
      id: l.id,
      voucherId: VOUCHER_ID,
      itemId: l.item.id,
      batchId: null,
      qty: new Prisma.Decimal(l.qty),
      item: l.item,
    })),
  };
}

interface LedgerRow {
  id: string;
  storeId: string;
  itemId: string;
  refId: string;
  refType: string;
  reason: string;
  batchId: string;
  qtyDelta: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  reversalOf?: string | null;
}

function setup(voucher: ReturnType<typeof buildVoucher>) {
  const ledger: LedgerRow[] = [];
  let storedKey: {
    requestHash: string;
    response: unknown;
    expiresAt: Date;
    id: string;
  } | null = null;
  const batchOf = (batchId: string) =>
    PHARMACY_STOCK.find((b) => b.batchId === batchId)!;

  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: VOUCHER_ID }]), // the voucher row lock
    dispenseVoucher: {
      findUnique: jest.fn().mockImplementation(async () => voucher),
      // Applies the update to the in-memory voucher, like the database would.
      update: jest
        .fn()
        .mockImplementation(
          async ({ data }: { data: Record<string, unknown> }) => {
            const { rowVersion: _ignored, ...fields } = data;
            Object.assign(voucher, fields);
            voucher.rowVersion += 1;
            return { ...voucher };
          },
        ),
    },
    batch: {
      findMany: jest
        .fn()
        .mockImplementation(
          async ({ where }: { where: { id: { in: string[] } } }) =>
            where.id.in.map((id) => ({
              id,
              unitCost: new Prisma.Decimal('0.5'),
            })),
        ),
    },
    stockLedger: {
      create: jest
        .fn()
        .mockImplementation(
          async ({ data }: { data: Omit<LedgerRow, 'id'> }) => {
            const row = { ...data, id: `ledger-${ledger.length + 1}` };
            ledger.push(row);
            return row;
          },
        ),
      // Honours the filters the service uses: refType, reversalOf: null, reversedBy: null.
      findMany: jest
        .fn()
        .mockImplementation(
          async ({
            where,
          }: {
            where: { refType?: string; reversalOf?: null; reversedBy?: null };
          }) =>
            ledger
              .filter((r) => !where.refType || r.refType === where.refType)
              .filter((r) => where.reversalOf !== null || !r.reversalOf)
              .filter(
                (r) =>
                  where.reversedBy !== null ||
                  !ledger.some((x) => x.reversalOf === r.id),
              )
              .map((r) => {
                const reversal = ledger.find((x) => x.reversalOf === r.id);
                return {
                  ...r,
                  reversalOf: r.reversalOf ?? null,
                  reversedBy: reversal ? { id: reversal.id } : null,
                  batch: {
                    batchNo: batchOf(r.batchId).batchNo,
                    expiryDate: batchOf(r.batchId).expiryDate,
                  },
                };
              }),
        ),
    },
    controlledDrugLog: { create: jest.fn().mockResolvedValue({}) },
    auditEvent: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
    },
    outboxEvent: { create: jest.fn().mockResolvedValue({}) },
    idempotencyKey: {
      findUnique: jest.fn().mockImplementation(async () => storedKey),
      create: jest
        .fn()
        .mockImplementation(
          async ({
            data,
          }: {
            data: { requestHash: string; response: unknown; expiresAt: Date };
          }) => {
            storedKey = { ...data, id: 'key-1' };
            return storedKey;
          },
        ),
      delete: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest
      .fn()
      .mockImplementation(async (work: (t: typeof tx) => unknown) => work(tx)),
  } as unknown as PrismaService;

  const stock = new StockService(prisma);
  jest
    .spyOn(stock, 'balances')
    .mockImplementation(async (filter) =>
      PHARMACY_STOCK.filter(
        (r) =>
          (!filter.itemIds || filter.itemIds.includes(r.itemId)) &&
          (!filter.batchIds || filter.batchIds.includes(r.batchId)),
      ),
    );
  const lockBatches = jest
    .spyOn(stock, 'lockBatches')
    .mockResolvedValue(undefined);

  const service = new DispenseVouchersService(
    prisma,
    new IdempotencyService(prisma),
    stock,
  );
  return { service, tx, ledger, lockBatches, voucher };
}

async function expectRule(
  promise: Promise<unknown>,
  status: number,
  reason: string,
) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppException);
  expect((error as AppException).getStatus()).toBe(status);
  expect((error as AppException).reason).toBe(reason);
}

const sumDeltas = (rows: LedgerRow[]) =>
  rows.reduce((s, r) => s.add(r.qtyDelta), new Prisma.Decimal(0)).toString();

describe('DispenseVouchersService.issue', () => {
  it('issues a draft voucher with enough stock: first-expiring batch first, expired skipped, balance drops by the qty', async () => {
    const { service, tx, ledger, lockBatches } = setup(
      buildVoucher([{ id: LINE_PARA, item: PARA, qty: '40' }]),
    );

    const result = await service.issue(
      VOUCHER_ID,
      { version: 1, witnessStaffId: null },
      user,
      'key-a',
    );

    expect(result.status).toBe('ISSUED');
    expect(result.version).toBe(2);
    expect(result.issuedBy).toBe(SEED_IDS.staffPharmacist001);
    // 30 from the near-expiry batch, 10 from the normal one, nothing from the expired batch
    expect(
      result.lines[0].picks.map((p) => [p.batchNo, p.qty, p.reversed]),
    ).toEqual([
      ['PARA-NEAR', '30.000', false],
      ['PARA-MAIN', '10.000', false],
    ]);
    expect(
      ledger.map((r) => [r.reason, r.refType, r.refId, r.qtyDelta.toString()]),
    ).toEqual([
      ['DISPENSE', 'dispense_line', LINE_PARA, '-30'],
      ['DISPENSE', 'dispense_line', LINE_PARA, '-10'],
    ]);
    expect(sumDeltas(ledger)).toBe('-40');
    expect(lockBatches).toHaveBeenCalledWith(
      tx,
      expect.arrayContaining([BATCH.near, BATCH.main, BATCH.expired]),
    );
    expect(tx.dispenseVoucher.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'ISSUED',
          rowVersion: { increment: 1 },
        }),
      }),
    );
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: 'ItemDispensed',
        aggregateId: VOUCHER_ID,
      }),
    });
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'DISPENSE_ISSUED' }),
    });
    expect(tx.controlledDrugLog.create).not.toHaveBeenCalled();
  });

  it('fails with 422 INSUFFICIENT_STOCK when usable stock (expired excluded) cannot cover the line, and writes nothing', async () => {
    // 530 usable + 50 expired in the pharmacy; 600 asked
    const { service, tx, ledger } = setup(
      buildVoucher([{ id: LINE_PARA, item: PARA, qty: '600' }]),
    );

    await expectRule(
      service.issue(VOUCHER_ID, { version: 1 }, user, 'key-b'),
      422,
      'INSUFFICIENT_STOCK',
    );

    expect(ledger).toHaveLength(0);
    expect(tx.dispenseVoucher.update).not.toHaveBeenCalled();
    expect(tx.outboxEvent.create).not.toHaveBeenCalled();
    expect(tx.idempotencyKey.create).not.toHaveBeenCalled();
  });

  it('fails with 422 CONTROLLED_WITNESS_REQUIRED for a controlled item without a witness, and writes nothing', async () => {
    const { service, tx, ledger, lockBatches } = setup(
      buildVoucher([{ id: LINE_FEN, item: FEN, qty: '2' }]),
    );

    await expectRule(
      service.issue(
        VOUCHER_ID,
        { version: 1, witnessStaffId: null },
        user,
        'key-c',
      ),
      422,
      'CONTROLLED_WITNESS_REQUIRED',
    );

    expect(lockBatches).not.toHaveBeenCalled();
    expect(ledger).toHaveLength(0);
    expect(tx.controlledDrugLog.create).not.toHaveBeenCalled();
    expect(tx.dispenseVoucher.update).not.toHaveBeenCalled();
  });

  it('returns the first response for the same Idempotency-Key and writes nothing again', async () => {
    const { service, tx, ledger } = setup(
      buildVoucher([{ id: LINE_PARA, item: PARA, qty: '20' }]),
    );
    const body = { version: 1, witnessStaffId: null };

    const first = await service.issue(VOUCHER_ID, body, user, 'key-d');
    const ledgerRowsAfterFirst = ledger.length;
    const second = await service.issue(VOUCHER_ID, body, user, 'key-d');

    expect(second).toEqual(first);
    expect(ledger).toHaveLength(ledgerRowsAfterFirst);
    expect(tx.stockLedger.create).toHaveBeenCalledTimes(1);
    expect(tx.dispenseVoucher.update).toHaveBeenCalledTimes(1);
    expect(tx.outboxEvent.create).toHaveBeenCalledTimes(1);
    expect(tx.idempotencyKey.create).toHaveBeenCalledTimes(1);
  });
});

describe('DispenseVouchersService.cancel', () => {
  it('cancels an ISSUED voucher: one reversal row per pick, balance restored, CANCELLED, no outbox event', async () => {
    const { service, tx, ledger } = setup(
      buildVoucher([{ id: LINE_PARA, item: PARA, qty: '40' }]),
    );
    await service.issue(
      VOUCHER_ID,
      { version: 1, witnessStaffId: null },
      user,
      'key-e',
    );
    expect(sumDeltas(ledger)).toBe('-40');
    const issued = ledger.map((r) => r.id);

    const result = await service.cancel(
      VOUCHER_ID,
      { version: 2, reason: 'Patient discharged' },
      user,
    );

    // The balance is back where it started: the ledger nets to zero.
    expect(sumDeltas(ledger)).toBe('0');
    const reversals = ledger.filter((r) => r.reversalOf);
    expect(
      reversals.map((r) => [
        r.reason,
        r.refType,
        r.refId,
        r.qtyDelta.toString(),
        r.reversalOf,
      ]),
    ).toEqual([
      ['DISPENSE', 'dispense_voucher_cancel', LINE_PARA, '30', issued[0]],
      ['DISPENSE', 'dispense_voucher_cancel', LINE_PARA, '10', issued[1]],
    ]);
    expect(result.status).toBe('CANCELLED');
    expect(result.version).toBe(3);
    expect(result.cancelReason).toBe('Patient discharged');
    expect(result.lines[0].picks.every((p) => p.reversed)).toBe(true);
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'DISPENSE_VOUCHER_CANCELLED' }),
    });
    // Only the issue wrote an event: DispenseVoucherCancelled is OPEN.
    expect(tx.outboxEvent.create).toHaveBeenCalledTimes(1);
  });

  it('cancels a DRAFT voucher without moving stock, and refuses a voucher that is already CANCELLED', async () => {
    const { service, ledger } = setup(
      buildVoucher([{ id: LINE_PARA, item: PARA, qty: '5' }]),
    );

    const result = await service.cancel(
      VOUCHER_ID,
      { version: 1, reason: 'Entered by mistake' },
      user,
    );
    expect(result.status).toBe('CANCELLED');
    expect(ledger).toHaveLength(0);

    await expectRule(
      service.cancel(VOUCHER_ID, { version: 2, reason: 'Again' }, user),
      422,
      'INVALID_STATE',
    );
  });
});
