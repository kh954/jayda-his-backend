import { AppException } from '../../common/errors/app.exception';
import type { AuthUser } from '../../common/guards/auth.types';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { SEED_IDS } from '../../common/seed-ids';
import type { PrismaService } from '../../prisma/prisma.service';
import { CreateItemDto } from './dto/item-write.dto';
import { ItemsService } from './items.service';

// PrismaService is mocked; IdempotencyService is the real code.

const user: AuthUser = {
  sub: SEED_IDS.userAdmin001,
  staffId: SEED_IDS.staffAdmin001,
  roles: ['DEV'],
  permissions: ['inventory.item.write'],
};

const PARACETAMOL = {
  id: SEED_IDS.itemParacetamol500,
  code: 'DRG-0001',
  legacyCode: null,
  familyId: null,
  nameAr: 'باراسيتامول',
  nameEn: 'Paracetamol 500 mg',
  genericName: 'Paracetamol',
  category: 'DRUG',
  strength: '500 mg',
  sizeSpec: null,
  baseUom: 'TABLET',
  controlled: false,
  requiresBatch: true,
  requiresExpiry: true,
  deductTrigger: 'DISPENSE',
  billTrigger: 'DISPENSE',
  active: true,
  rowVersion: 3,
};

function setup(opts: { existingCode?: boolean; hasMovements?: boolean } = {}) {
  const tx = {
    item: {
      findUnique: jest
        .fn()
        .mockImplementation(
          async ({ where }: { where: { id?: string; code?: string } }) => {
            if (where.id)
              return where.id === PARACETAMOL.id ? PARACETAMOL : null;
            return opts.existingCode ? { id: 'other' } : null;
          },
        ),
      create: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    itemFamily: { findUnique: jest.fn().mockResolvedValue({ id: 'fam' }) },
    stockLedger: {
      findFirst: jest
        .fn()
        .mockResolvedValue(opts.hasMovements ? { id: 'ledger-1' } : null),
    },
    auditEvent: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
    },
    idempotencyKey: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      delete: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest
      .fn()
      .mockImplementation(async (work: (t: typeof tx) => unknown) => work(tx)),
  } as unknown as PrismaService;
  return {
    service: new ItemsService(prisma, new IdempotencyService(prisma)),
    tx,
  };
}

async function expectError(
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

describe('ItemsService', () => {
  it('POST /items refuses a code that already exists with 409 DUPLICATE and creates nothing', async () => {
    const { service, tx } = setup({ existingCode: true });
    const dto: CreateItemDto = {
      code: 'DRG-0001',
      nameAr: 'دواء',
      nameEn: 'Drug',
      category: 'DRUG',
      baseUom: 'TABLET',
    };

    await expectError(service.create(dto, user, 'key-1'), 409, 'DUPLICATE');

    expect(tx.item.create).not.toHaveBeenCalled();
  });

  it('PATCH /items/:id refuses a stale version with 409 VERSION_STALE and changes nothing', async () => {
    const { service, tx } = setup();

    await expectError(
      service.update(
        PARACETAMOL.id,
        { version: 2, nameEn: 'Paracetamol 500mg tablets' },
        user,
      ),
      409,
      'VERSION_STALE',
    );

    expect(tx.item.updateMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('PATCH /items/:id refuses a code change once the item has stock movements (422 ITEM_HAS_STOCK_MOVEMENTS)', async () => {
    const { service, tx } = setup({ hasMovements: true });

    await expectError(
      service.update(PARACETAMOL.id, { version: 3, code: 'DRG-9999' }, user),
      422,
      'ITEM_HAS_STOCK_MOVEMENTS',
    );

    expect(tx.stockLedger.findFirst).toHaveBeenCalledWith({
      where: { itemId: PARACETAMOL.id },
      select: { id: true },
    });
    expect(tx.item.updateMany).not.toHaveBeenCalled();
  });
});
