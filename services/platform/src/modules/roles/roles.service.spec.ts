import {
  ADMIN_ACTOR,
  createPrismaMock,
  expectAppError,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { RolesService } from './roles.service';

describe('RolesService', () => {
  let prisma: PrismaMock;
  let service: RolesService;
  const adminRole = {
    id: 'r1',
    code: 'PLATFORM_ADMIN',
    system: true,
    active: true,
    rowVersion: 1,
    rolePermissions: [
      { permission: { code: 'platform.user.write' } },
      { permission: { code: 'platform.role.write' } },
    ],
    _count: { userRoles: 1 },
  };

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new RolesService(prisma, idempotencyMock(prisma));
  });

  it('refuses unknown permission codes when creating a role', async () => {
    prisma.role.findUnique.mockResolvedValue(null);
    prisma.permission.findMany.mockResolvedValue([
      { id: 'p1', code: 'platform.staff.read' },
    ]);
    const e = await expectAppError(
      service.createRole(
        {
          code: 'X_ROLE',
          name: 'X role',
          permissionCodes: ['platform.staff.read', 'nope.x.y'],
        },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'UNKNOWN_PERMISSION',
    );
    expect(e.details).toEqual({ unknown: ['nope.x.y'] });
  });

  it('duplicate role or permission code: 409', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: 'r9' });
    await expectAppError(
      service.createRole({ code: 'X_ROLE', name: 'X role' }, ADMIN_ACTOR, KEY),
      'CONFLICT',
      'DUPLICATE',
    );
    prisma.permission.findUnique.mockResolvedValue({ id: 'p9' });
    await expectAppError(
      service.createPermission({ code: 'a.b.c' }, ADMIN_ACTOR, KEY),
      'CONFLICT',
      'DUPLICATE',
    );
  });

  it('PLATFORM_ADMIN keeps user and role management', async () => {
    prisma.role.findUnique.mockResolvedValue(adminRole);
    const e = await expectAppError(
      service.setPermissions(
        'r1',
        { permissionCodes: ['platform.user.write'], version: 1 },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'LOCKOUT_PREVENTED',
    );
    expect(e.details).toEqual({ missing: ['platform.role.write'] });
  });

  it('system roles cannot be deactivated', async () => {
    prisma.role.findUnique.mockResolvedValue(adminRole);
    await expectAppError(
      service.setActive('r1', 1, false, ADMIN_ACTOR),
      'BUSINESS_RULE',
      'SYSTEM_ROLE',
    );
  });

  it('replaces the permission list and audits what was added and removed', async () => {
    prisma.role.findUnique.mockResolvedValue({
      ...adminRole,
      code: 'NURSE',
      system: false,
      rolePermissions: [{ permission: { code: 'a.b.c' } }],
    });
    prisma.permission.findMany.mockResolvedValue([{ id: 'p2', code: 'd.e.f' }]);
    prisma.role.updateMany.mockResolvedValue({ count: 1 });
    prisma.role.findUniqueOrThrow.mockResolvedValue({
      ...adminRole,
      code: 'NURSE',
      rolePermissions: [{ permission: { code: 'd.e.f' } }],
    });
    await service.setPermissions(
      'r1',
      { permissionCodes: ['d.e.f'], version: 1 },
      ADMIN_ACTOR,
    );
    expect(prisma.rolePermission.deleteMany).toHaveBeenCalledWith({
      where: { roleId: 'r1' },
    });
    expect(prisma.rolePermission.createMany).toHaveBeenCalledWith({
      data: [{ roleId: 'r1', permissionId: 'p2' }],
    });
    expect(prisma.auditEvent.create).toHaveBeenCalled();
  });
});
