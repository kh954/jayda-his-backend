import { JwtService } from '@nestjs/jwt';
import {
  ADMIN_ACTOR,
  configMock,
  createPrismaMock,
  expectAppError,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { hashPassword } from '../../common/utils/password';
import { AuthService, sha256 } from './auth.service';

const SECRET = 'a-test-secret-that-is-long-enough';

function sessionUser(over: Record<string, unknown> = {}) {
  return {
    id: 'u1',
    staffId: 's1',
    username: 'dr.sara',
    passwordHash: '',
    status: 'ACTIVE',
    lastLoginAt: null,
    staff: {
      fullNameAr: 'د. سارة',
      fullNameEn: 'Dr. Sara',
      staffType: 'DOCTOR',
      active: true,
    },
    userRoles: [
      {
        role: {
          code: 'DOCTOR',
          rolePermissions: [
            { permission: { code: 'platform.staff.read' } },
            { permission: { code: 'clinical.note.write' } },
          ],
        },
      },
      {
        role: {
          code: 'CLERK',
          rolePermissions: [{ permission: { code: 'platform.staff.read' } }],
        },
      },
    ],
    ...over,
  };
}

describe('AuthService', () => {
  let prisma: PrismaMock;
  let service: AuthService;
  const jwt = new JwtService({ secret: SECRET });
  let goodHash: string;

  beforeAll(async () => {
    goodHash = await hashPassword('Doctor@2026');
  });

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new AuthService(prisma, jwt, configMock());
  });

  describe('login', () => {
    it('issues a token with the contract claims and merged, de-duplicated permissions', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(
        sessionUser({ passwordHash: goodHash }),
      );
      const res = await service.login(
        { username: 'dr.sara', password: 'Doctor@2026' },
        '10.0.0.1',
        'Chrome',
      );

      const claims = await jwt.verifyAsync(res.accessToken, { secret: SECRET });
      expect(claims).toMatchObject({
        sub: 'u1',
        staffId: 's1',
        roles: ['CLERK', 'DOCTOR'],
        permissions: ['clinical.note.write', 'platform.staff.read'],
      });
      expect(claims.exp - claims.iat).toBe(3600);
      expect(res.refreshToken.length).toBeGreaterThan(40);
      expect(prisma.refreshToken.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'u1',
          tokenHash: sha256(res.refreshToken),
          device: 'Chrome',
        }),
      });
      expect(prisma.loginAttempt.create).toHaveBeenCalledWith({
        data: { username: 'dr.sara', ip: '10.0.0.1', outcome: 'SUCCESS' },
      });
      expect(prisma.auditEvent.create).toHaveBeenCalled();
    });

    it('wrong password: records BAD_CREDENTIALS and answers 401 with the generic message', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(
        sessionUser({ passwordHash: goodHash }),
      );
      prisma.loginAttempt.count.mockResolvedValue(1);
      const e = await expectAppError(
        service.login({ username: 'dr.sara', password: 'nope' }, null, null),
        'UNAUTHENTICATED',
        'BAD_CREDENTIALS',
      );
      expect(e.message).toBe('Invalid username or password');
      expect(prisma.loginAttempt.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ outcome: 'BAD_CREDENTIALS' }),
      });
      expect(prisma.userAccount.updateMany).not.toHaveBeenCalled();
    });

    it('unknown user: same answer, still records the attempt', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(null);
      const e = await expectAppError(
        service.login({ username: 'ghost', password: 'x' }, null, null),
        'UNAUTHENTICATED',
        'BAD_CREDENTIALS',
      );
      expect(e.message).toBe('Invalid username or password');
      expect(prisma.loginAttempt.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          username: 'ghost',
          outcome: 'BAD_CREDENTIALS',
        }),
      });
    });

    it('locks the account at the configured number of failures and revokes sessions', async () => {
      prisma.userAccount.findUnique.mockResolvedValue(
        sessionUser({ passwordHash: goodHash }),
      );
      prisma.loginAttempt.findFirst.mockResolvedValue(null);
      prisma.loginAttempt.count.mockResolvedValue(5);
      prisma.userAccount.updateMany.mockResolvedValue({ count: 1 });
      await expectAppError(
        service.login({ username: 'dr.sara', password: 'nope' }, null, null),
        'UNAUTHENTICATED',
        'BAD_CREDENTIALS',
      );
      expect(prisma.userAccount.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', status: 'ACTIVE' },
        data: { status: 'LOCKED', rowVersion: { increment: 1 } },
      });
      expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
    });

    it.each([
      ['LOCKED', true, 'ACCOUNT_LOCKED'],
      ['DISABLED', true, 'ACCOUNT_DISABLED'],
      ['ACTIVE', false, 'STAFF_INACTIVE'],
    ])(
      'status %s / staff active %s with the right password: 401 %s',
      async (status, staffActive, reason) => {
        prisma.userAccount.findUnique.mockResolvedValue(
          sessionUser({
            passwordHash: goodHash,
            status,
            staff: { ...sessionUser().staff, active: staffActive },
          }),
        );
        await expectAppError(
          service.login(
            { username: 'dr.sara', password: 'Doctor@2026' },
            null,
            null,
          ),
          'UNAUTHENTICATED',
          reason,
        );
        expect(prisma.loginAttempt.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ outcome: reason }),
        });
        expect(prisma.refreshToken.create).not.toHaveBeenCalled();
      },
    );
  });

  describe('refresh', () => {
    const future = new Date(Date.now() + 86_400_000);

    it('unknown token: 401 INVALID_REFRESH_TOKEN', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(null);
      await expectAppError(
        service.refresh('x'.repeat(40), null, null),
        'UNAUTHENTICATED',
        'INVALID_REFRESH_TOKEN',
      );
    });

    it('reused (revoked) token: revokes every token of the user', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        revokedAt: new Date(),
        expiresAt: future,
      });
      await expectAppError(
        service.refresh('x'.repeat(40), null, null),
        'UNAUTHENTICATED',
        'REFRESH_TOKEN_REUSED',
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('expired token: 401 REFRESH_TOKEN_EXPIRED', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: new Date(Date.now() - 1000),
      });
      await expectAppError(
        service.refresh('x'.repeat(40), null, null),
        'UNAUTHENTICATED',
        'REFRESH_TOKEN_EXPIRED',
      );
    });

    it('concurrent use of the same token: the loser gets 401', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: future,
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 0 });
      await expectAppError(
        service.refresh('x'.repeat(40), null, null),
        'UNAUTHENTICATED',
        'REFRESH_TOKEN_REUSED',
      );
    });

    it('rotates: revokes the old token and issues a new pair with fresh permissions', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: future,
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      prisma.userAccount.findUnique.mockResolvedValue(sessionUser());
      const res = await service.refresh('x'.repeat(40), null, null);
      expect(res.user.permissions).toContain('clinical.note.write');
      expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
    });

    it('disabled user cannot refresh', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: future,
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      prisma.userAccount.findUnique.mockResolvedValue(
        sessionUser({ status: 'DISABLED' }),
      );
      await expectAppError(
        service.refresh('x'.repeat(40), null, null),
        'UNAUTHENTICATED',
        'ACCOUNT_DISABLED',
      );
    });
  });

  describe('logout and password change', () => {
    it('logout needs a token or allDevices', async () => {
      await expectAppError(
        service.logout({}, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'NOTHING_TO_REVOKE',
      );
    });

    it('logout of all devices revokes every active token of the caller only', async () => {
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 3 });
      await service.logout({ allDevices: true }, ADMIN_ACTOR);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: ADMIN_ACTOR.userId, revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('wrong current password: 422 and an audited DENIED attempt', async () => {
      prisma.userAccount.findUnique.mockResolvedValue({
        id: 'u1',
        username: 'dr.sara',
        passwordHash: goodHash,
      });
      await expectAppError(
        service.changePassword(
          { currentPassword: 'x', newPassword: 'Another2026' },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'WRONG_CURRENT_PASSWORD',
      );
      expect(prisma.auditEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'PASSWORD_CHANGE',
          outcome: 'DENIED',
        }),
      });
    });

    it('same password again: 422 PASSWORD_REUSED', async () => {
      prisma.userAccount.findUnique.mockResolvedValue({
        id: 'u1',
        username: 'dr.sara',
        passwordHash: goodHash,
      });
      await expectAppError(
        service.changePassword(
          { currentPassword: 'Doctor@2026', newPassword: 'Doctor@2026' },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'PASSWORD_REUSED',
      );
    });

    it('changes the hash and ends all sessions', async () => {
      prisma.userAccount.findUnique.mockResolvedValue({
        id: 'u1',
        username: 'dr.sara',
        passwordHash: goodHash,
      });
      await service.changePassword(
        { currentPassword: 'Doctor@2026', newPassword: 'Another2026' },
        ADMIN_ACTOR,
      );
      expect(prisma.userAccount.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: {
          passwordHash: expect.stringMatching(/^scrypt\$/),
          rowVersion: { increment: 1 },
        },
      });
      expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
    });
  });
});
