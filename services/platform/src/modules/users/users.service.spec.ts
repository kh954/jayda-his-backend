import {
  ADMIN_ACTOR,
  createPrismaMock,
  expectAppError,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { UsersService } from './users.service';

const user = (over: Record<string, unknown> = {}) => ({
  id: 'u2',
  staffId: 's2',
  username: 'dr.ahmed',
  passwordHash: 'scrypt$x',
  status: 'ACTIVE',
  mfaEnabled: false,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  rowVersion: 1,
  staff: { fullNameAr: 'د. أحمد', staffType: 'DOCTOR', active: true },
  userRoles: [{ role: { code: 'DOCTOR' } }],
  ...over,
});

describe('UsersService', () => {
  let prisma: PrismaMock;
  let service: UsersService;
  const dto = {
    staffId: 's2',
    username: 'dr.ahmed',
    password: 'Welcome2026',
    roleCodes: ['DOCTOR'],
  };

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new UsersService(prisma, idempotencyMock(prisma));
  });

  describe('create', () => {
    it('404 when the staff member does not exist', async () => {
      prisma.staff.findUnique.mockResolvedValue(null);
      await expectAppError(service.create(dto, ADMIN_ACTOR, KEY), 'NOT_FOUND');
    });

    it('422 STAFF_INACTIVE', async () => {
      prisma.staff.findUnique.mockResolvedValue({
        id: 's2',
        active: false,
        userAccount: null,
      });
      await expectAppError(
        service.create(dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'STAFF_INACTIVE',
      );
    });

    it('409 when the staff member already has a login', async () => {
      prisma.staff.findUnique.mockResolvedValue({
        id: 's2',
        active: true,
        userAccount: { id: 'u9' },
      });
      await expectAppError(
        service.create(dto, ADMIN_ACTOR, KEY),
        'CONFLICT',
        'DUPLICATE',
      );
    });

    it('409 when the username is taken', async () => {
      prisma.staff.findUnique.mockResolvedValue({
        id: 's2',
        active: true,
        userAccount: null,
      });
      prisma.userAccount.findUnique.mockResolvedValue({ id: 'u9' });
      const e = await expectAppError(
        service.create(dto, ADMIN_ACTOR, KEY),
        'CONFLICT',
        'DUPLICATE',
      );
      expect(e.details).toMatchObject({ field: 'username' });
    });

    it('422 WEAK_PASSWORD', async () => {
      prisma.staff.findUnique.mockResolvedValue({
        id: 's2',
        active: true,
        userAccount: null,
      });
      prisma.userAccount.findUnique.mockResolvedValue(null);
      await expectAppError(
        service.create({ ...dto, password: 'dr.ahmed2026' }, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'WEAK_PASSWORD',
      );
    });

    it('422 UNKNOWN_ROLE and ROLE_INACTIVE', async () => {
      prisma.staff.findUnique.mockResolvedValue({
        id: 's2',
        active: true,
        userAccount: null,
      });
      prisma.userAccount.findUnique.mockResolvedValue(null);
      prisma.role.findMany.mockResolvedValueOnce([]);
      await expectAppError(
        service.create(dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'UNKNOWN_ROLE',
      );
      prisma.role.findMany.mockResolvedValueOnce([
        { id: 'r1', code: 'DOCTOR', active: false },
      ]);
      await expectAppError(
        service.create(dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'ROLE_INACTIVE',
      );
    });

    it('stores a hash (never the password) and never returns it', async () => {
      prisma.staff.findUnique.mockResolvedValue({
        id: 's2',
        active: true,
        userAccount: null,
      });
      prisma.userAccount.findUnique.mockResolvedValue(null);
      prisma.role.findMany.mockResolvedValue([
        { id: 'r1', code: 'DOCTOR', active: true },
      ]);
      prisma.userAccount.create.mockResolvedValue(user());
      const res = await service.create(dto, ADMIN_ACTOR, KEY);
      const data = prisma.userAccount.create.mock.calls[0][0].data;
      expect(data.passwordHash).toMatch(/^scrypt\$/);
      expect(JSON.stringify(data)).not.toContain('Welcome2026');
      expect(res).not.toHaveProperty('passwordHash');
      expect(res.roles).toEqual(['DOCTOR']);
    });
  });

  describe('status, password and roles', () => {
    it('cannot act on your own account', async () => {
      const self = ADMIN_ACTOR.userId;
      await expectAppError(
        service.setStatus(
          self,
          { status: 'DISABLED', version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'SELF_ACTION_NOT_ALLOWED',
      );
      await expectAppError(
        service.resetPassword(
          self,
          { newPassword: 'Other2026x', version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'SELF_ACTION_NOT_ALLOWED',
      );
      await expectAppError(
        service.setRoles(self, { roleCodes: [], version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'SELF_ACTION_NOT_ALLOWED',
      );
    });

    it('same status: 422 INVALID_STATE', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(user());
      await expectAppError(
        service.setStatus('u2', { status: 'ACTIVE', version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });

    it('cannot disable the last active PLATFORM_ADMIN', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(
        user({ userRoles: [{ role: { code: 'PLATFORM_ADMIN' } }] }),
      );
      prisma.userAccount.count.mockResolvedValue(0);
      await expectAppError(
        service.setStatus(
          'u2',
          { status: 'DISABLED', version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'LOCKOUT_PREVENTED',
      );
    });

    it('locking revokes all refresh tokens', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(user());
      prisma.userAccount.updateMany.mockResolvedValue({ count: 1 });
      prisma.userAccount.findUniqueOrThrow.mockResolvedValue(
        user({ status: 'LOCKED', rowVersion: 2 }),
      );
      const res = await service.setStatus(
        'u2',
        { status: 'LOCKED', version: 1 },
        ADMIN_ACTOR,
      );
      expect(res.status).toBe('LOCKED');
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u2', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('removing PLATFORM_ADMIN from the last admin is refused', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(
        user({ userRoles: [{ role: { code: 'PLATFORM_ADMIN' } }] }),
      );
      prisma.userAccount.count.mockResolvedValue(0);
      await expectAppError(
        service.setRoles(
          'u2',
          { roleCodes: ['DOCTOR'], version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'LOCKOUT_PREVENTED',
      );
    });

    it('admin password reset checks the policy and ends sessions', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(user());
      await expectAppError(
        service.resetPassword(
          'u2',
          { newPassword: 'abcdefgh', version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'WEAK_PASSWORD',
      );
      prisma.userAccount.updateMany.mockResolvedValue({ count: 1 });
      prisma.userAccount.findUniqueOrThrow.mockResolvedValue(
        user({ rowVersion: 2 }),
      );
      await service.resetPassword(
        'u2',
        { newPassword: 'NewStart2026', version: 1 },
        ADMIN_ACTOR,
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
    });
  });
});
