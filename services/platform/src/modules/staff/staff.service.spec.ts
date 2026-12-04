import {
  ADMIN_ACTOR,
  createPrismaMock,
  expectAppError,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { StaffService } from './staff.service';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'st1',
  fullNameAr: 'د. سارة',
  fullNameEn: 'Dr. Sara',
  staffType: 'DOCTOR',
  licenseNo: 'L-1',
  phone: null,
  active: true,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-01T10:00:00Z'),
  rowVersion: 1,
  userAccount: null,
  ...over,
});

describe('StaffService', () => {
  let prisma: PrismaMock;
  let service: StaffService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new StaffService(prisma, idempotencyMock(prisma));
  });

  it('creates staff, writes the audit row and the StaffCreated event in the same transaction', async () => {
    prisma.staff.findFirst.mockResolvedValue(null);
    prisma.staff.create.mockResolvedValue(row());
    const res = await service.create(
      { fullNameAr: 'د. سارة', staffType: 'DOCTOR', licenseNo: 'L-1' },
      ADMIN_ACTOR,
      KEY,
    );
    expect(res).toMatchObject({
      id: 'st1',
      version: 1,
      hasUserAccount: false,
      createdAt: '2026-12-01T10:00:00.000Z',
    });
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'STAFF_CREATED',
        actorUserId: ADMIN_ACTOR.userId,
      }),
    });
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: 'StaffCreated',
        aggregateId: 'st1',
      }),
    });
  });

  it('refuses a licence number already used by an active staff member (409)', async () => {
    prisma.staff.findFirst.mockResolvedValue({ id: 'other' });
    await expectAppError(
      service.create(
        { fullNameAr: 'x y', staffType: 'NURSE', licenseNo: 'L-1' },
        ADMIN_ACTOR,
        KEY,
      ),
      'CONFLICT',
      'DUPLICATE',
    );
    expect(prisma.staff.create).not.toHaveBeenCalled();
  });

  it('requires the Idempotency-Key', async () => {
    await expectAppError(
      service.create(
        { fullNameAr: 'x y', staffType: 'NURSE' },
        ADMIN_ACTOR,
        undefined,
      ),
      'VALIDATION_FAILED',
    );
  });

  it('get: 404 when missing', async () => {
    prisma.staff.findUnique.mockResolvedValue(null);
    await expectAppError(service.get('nope'), 'NOT_FOUND');
  });

  describe('update', () => {
    it('needs at least one field', async () => {
      await expectAppError(
        service.update('st1', { version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'NOTHING_TO_UPDATE',
      );
    });

    it('409 VERSION_STALE when the version is old', async () => {
      prisma.staff.findUnique.mockResolvedValue(row({ rowVersion: 3 }));
      await expectAppError(
        service.update('st1', { phone: '+2010', version: 2 }, ADMIN_ACTOR),
        'CONFLICT',
        'VERSION_STALE',
      );
    });

    it('409 when another request updated it in between', async () => {
      prisma.staff.findUnique.mockResolvedValue(row());
      prisma.staff.updateMany.mockResolvedValue({ count: 0 });
      await expectAppError(
        service.update(
          'st1',
          { phone: '+201000000001', version: 1 },
          ADMIN_ACTOR,
        ),
        'CONFLICT',
        'VERSION_STALE',
      );
    });

    it('updates only the given fields, clears nulls and bumps the version', async () => {
      prisma.staff.findUnique.mockResolvedValue(row());
      prisma.staff.updateMany.mockResolvedValue({ count: 1 });
      prisma.staff.findUniqueOrThrow.mockResolvedValue(
        row({ phone: null, rowVersion: 2 }),
      );
      const res = await service.update(
        'st1',
        { phone: null, fullNameEn: 'Dr. S', version: 1 },
        ADMIN_ACTOR,
      );
      expect(prisma.staff.updateMany).toHaveBeenCalledWith({
        where: { id: 'st1', rowVersion: 1 },
        data: {
          phone: null,
          fullNameEn: 'Dr. S',
          rowVersion: { increment: 1 },
        },
      });
      expect(res.version).toBe(2);
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ eventType: 'StaffUpdated' }),
      });
    });
  });

  describe('deactivate / reactivate', () => {
    it('you cannot deactivate yourself', async () => {
      await expectAppError(
        service.deactivate(ADMIN_ACTOR.staffId as string, 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'SELF_ACTION_NOT_ALLOWED',
      );
    });

    it('already inactive: 422 INVALID_STATE', async () => {
      prisma.staff.findUnique.mockResolvedValue(row({ active: false }));
      await expectAppError(
        service.deactivate('st1', 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });

    it('refuses to deactivate the person behind the last active admin account', async () => {
      prisma.staff.findUnique.mockResolvedValue(
        row({ userAccount: { id: 'u1' } }),
      );
      prisma.userRole.count.mockResolvedValue(1);
      prisma.userAccount.count.mockResolvedValue(0);
      await expectAppError(
        service.deactivate('st1', 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'LOCKOUT_PREVENTED',
      );
    });

    it('deactivates, revokes refresh tokens and writes StaffDeactivated', async () => {
      prisma.staff.findUnique.mockResolvedValue(
        row({ userAccount: { id: 'u1' } }),
      );
      prisma.userRole.count.mockResolvedValue(0);
      prisma.staff.updateMany.mockResolvedValue({ count: 1 });
      prisma.staff.findUniqueOrThrow.mockResolvedValue(
        row({ active: false, rowVersion: 2 }),
      );
      const res = await service.deactivate('st1', 1, ADMIN_ACTOR);
      expect(res.active).toBe(false);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ eventType: 'StaffDeactivated' }),
      });
    });

    it('reactivates and writes StaffReactivated', async () => {
      prisma.staff.findUnique.mockResolvedValue(row({ active: false }));
      prisma.staff.updateMany.mockResolvedValue({ count: 1 });
      prisma.staff.findUniqueOrThrow.mockResolvedValue(
        row({ active: true, rowVersion: 2 }),
      );
      await service.reactivate('st1', 1, ADMIN_ACTOR);
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ eventType: 'StaffReactivated' }),
      });
    });
  });
});
