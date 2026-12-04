import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
} from '../../common/errors/app.exception';
import { type Tx, writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { PERM } from '../../common/permissions';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  contains,
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import type { Permission, Prisma, Role } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreatePermissionDto,
  CreateRoleDto,
  PermissionQueryDto,
  PermissionResponseDto,
  RoleQueryDto,
  RoleResponseDto,
  SetRolePermissionsDto,
  UpdateRoleDto,
} from './dto/roles.dto';

/** The seeded super-admin role. It must always keep these codes, otherwise nobody could manage users and roles any more. */
export const ADMIN_ROLE_CODE = 'PLATFORM_ADMIN';
export const ADMIN_LOCKOUT_CODES: string[] = [PERM.roleWrite, PERM.userWrite];

const ROLE_INCLUDE = {
  rolePermissions: { include: { permission: { select: { code: true } } } },
  _count: { select: { userRoles: true } },
} as const;

type RoleWithPerms = Role & {
  rolePermissions: { permission: { code: string } }[];
  _count: { userRoles: number };
};

export function toRoleResponse(r: RoleWithPerms): RoleResponseDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    system: r.system,
    active: r.active,
    permissions: r.rolePermissions.map((rp) => rp.permission.code).sort(),
    userCount: r._count.userRoles,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    version: r.rowVersion,
  };
}

function toPermissionResponse(p: Permission): PermissionResponseDto {
  return {
    id: p.id,
    code: p.code,
    description: p.description,
    createdAt: iso(p.createdAt),
  };
}

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ---------------- permissions ----------------

  createPermission(
    dto: CreatePermissionDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<PermissionResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /permissions',
        request: dto,
      },
      async (tx) => {
        const exists = await tx.permission.findUnique({
          where: { code: dto.code },
        });
        if (exists)
          throw conflict('DUPLICATE', `Permission ${dto.code} already exists`, {
            field: 'code',
          });
        const p = await tx.permission.create({
          data: { code: dto.code, description: dto.description ?? null },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'PERMISSION_CREATED',
          resourceType: 'permission',
          resourceId: p.id,
          outcome: 'SUCCESS',
          detail: { code: p.code },
        });
        return toPermissionResponse(p);
      },
    );
  }

  async listPermissions(
    q: PermissionQueryDto,
  ): Promise<PageDto<PermissionResponseDto>> {
    const where: Prisma.PermissionWhereInput = q.q
      ? { OR: [{ code: contains(q.q) }, { description: contains(q.q) }] }
      : {};
    const [rows, total] = await Promise.all([
      this.prisma.permission.findMany({
        where,
        orderBy: parseSort(q.sort, { code: 'code', createdAt: 'createdAt' }, [
          { code: 'asc' },
        ]),
        ...skipTake(q),
      }),
      this.prisma.permission.count({ where }),
    ]);
    return toPage(rows.map(toPermissionResponse), total, q);
  }

  // ---------------- roles ----------------

  createRole(
    dto: CreateRoleDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<RoleResponseDto> {
    return this.idempotency.execute(
      { key, userId: actor.userId, operation: 'POST /roles', request: dto },
      async (tx) => {
        const exists = await tx.role.findUnique({ where: { code: dto.code } });
        if (exists)
          throw conflict('DUPLICATE', `Role ${dto.code} already exists`, {
            field: 'code',
          });
        const permissions = await this.resolvePermissions(
          tx,
          dto.permissionCodes ?? [],
        );
        const role = await tx.role.create({
          data: {
            code: dto.code,
            name: dto.name,
            description: dto.description ?? null,
            rolePermissions: {
              create: permissions.map((p) => ({ permissionId: p.id })),
            },
          },
          include: ROLE_INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'ROLE_CREATED',
          resourceType: 'role',
          resourceId: role.id,
          outcome: 'SUCCESS',
          detail: { code: role.code, permissions: dto.permissionCodes ?? [] },
        });
        return toRoleResponse(role);
      },
    );
  }

  async listRoles(q: RoleQueryDto): Promise<PageDto<RoleResponseDto>> {
    const where: Prisma.RoleWhereInput = {
      active: q.active,
      ...(q.q
        ? { OR: [{ code: contains(q.q) }, { name: contains(q.q) }] }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.role.findMany({
        where,
        orderBy: parseSort(
          q.sort,
          { code: 'code', name: 'name', createdAt: 'createdAt' },
          [{ code: 'asc' }],
        ),
        ...skipTake(q),
        include: ROLE_INCLUDE,
      }),
      this.prisma.role.count({ where }),
    ]);
    return toPage(rows.map(toRoleResponse), total, q);
  }

  async getRole(id: string): Promise<RoleResponseDto> {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: ROLE_INCLUDE,
    });
    if (!role) throw notFound('Role', id);
    return toRoleResponse(role);
  }

  async updateRole(
    id: string,
    dto: UpdateRoleDto,
    actor: Actor,
  ): Promise<RoleResponseDto> {
    const { version, ...changes } = dto;
    const changed = Object.entries(changes).filter(([, v]) => v !== undefined);
    if (changed.length === 0)
      throw businessRule(
        'NOTHING_TO_UPDATE',
        'Send at least one field to change',
      );
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.role.findUnique({ where: { id } });
      if (!current) throw notFound('Role', id);
      ensureVersion(current, version);
      const res = await tx.role.updateMany({
        where: { id, rowVersion: version },
        data: { ...Object.fromEntries(changed), rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'ROLE_UPDATED',
        resourceType: 'role',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      return toRoleResponse(
        await tx.role.findUniqueOrThrow({
          where: { id },
          include: ROLE_INCLUDE,
        }),
      );
    });
  }

  async setActive(
    id: string,
    version: number,
    active: boolean,
    actor: Actor,
  ): Promise<RoleResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.role.findUnique({ where: { id } });
      if (!current) throw notFound('Role', id);
      ensureVersion(current, version);
      if (!active && current.system)
        throw businessRule(
          'SYSTEM_ROLE',
          `${current.code} is a system role and cannot be deactivated`,
        );
      if (current.active === active)
        throw businessRule(
          'INVALID_STATE',
          active
            ? 'The role is already active'
            : 'The role is already inactive',
        );
      const res = await tx.role.updateMany({
        where: { id, rowVersion: version },
        data: { active, rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active ? 'ROLE_REACTIVATED' : 'ROLE_DEACTIVATED',
        resourceType: 'role',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toRoleResponse(
        await tx.role.findUniqueOrThrow({
          where: { id },
          include: ROLE_INCLUDE,
        }),
      );
    });
  }

  /** Replaces the role's permission list. Users get the new list on their next login or token refresh. */
  async setPermissions(
    id: string,
    dto: SetRolePermissionsDto,
    actor: Actor,
  ): Promise<RoleResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.role.findUnique({
        where: { id },
        include: ROLE_INCLUDE,
      });
      if (!current) throw notFound('Role', id);
      ensureVersion(current, dto.version);
      if (current.code === ADMIN_ROLE_CODE) {
        const missing = ADMIN_LOCKOUT_CODES.filter(
          (c) => !dto.permissionCodes.includes(c),
        );
        if (missing.length) {
          throw businessRule(
            'LOCKOUT_PREVENTED',
            `${ADMIN_ROLE_CODE} must keep the codes that manage users and roles`,
            { missing },
          );
        }
      }
      const permissions = await this.resolvePermissions(
        tx,
        dto.permissionCodes,
      );
      const before = current.rolePermissions.map((rp) => rp.permission.code);
      const res = await tx.role.updateMany({
        where: { id, rowVersion: dto.version },
        data: { rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      // link rows are configuration, not business history: replacing them is allowed (the change is in the audit log)
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({
        data: permissions.map((p) => ({ roleId: id, permissionId: p.id })),
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'ROLE_PERMISSIONS_SET',
        resourceType: 'role',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: {
          added: dto.permissionCodes.filter((c) => !before.includes(c)),
          removed: before.filter((c) => !dto.permissionCodes.includes(c)),
        },
      });
      return toRoleResponse(
        await tx.role.findUniqueOrThrow({
          where: { id },
          include: ROLE_INCLUDE,
        }),
      );
    });
  }

  /** All codes must exist, otherwise 422 UNKNOWN_PERMISSION listing the unknown ones. */
  private async resolvePermissions(
    tx: Tx,
    codes: string[],
  ): Promise<Permission[]> {
    if (codes.length === 0) return [];
    const found = await tx.permission.findMany({
      where: { code: { in: codes } },
    });
    const unknown = codes.filter((c) => !found.some((p) => p.code === c));
    if (unknown.length)
      throw businessRule(
        'UNKNOWN_PERMISSION',
        'Some permission codes do not exist. Create them first',
        { unknown },
      );
    return found;
  }
}
