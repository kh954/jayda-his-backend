import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
} from '../../common/errors/app.exception';
import { type Tx, writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  assertPasswordPolicy,
  hashPassword,
} from '../../common/utils/password';
import {
  contains,
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import {
  type Prisma,
  type Role,
  UserStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ADMIN_ROLE_CODE } from '../roles/roles.service';
import {
  CreateUserDto,
  ResetPasswordDto,
  SetUserRolesDto,
  SetUserStatusDto,
  UserQueryDto,
  UserResponseDto,
} from './dto/users.dto';

export const USER_INCLUDE = {
  staff: { select: { fullNameAr: true, staffType: true, active: true } },
  userRoles: { include: { role: { select: { code: true } } } },
} as const;

type UserWithRelations = Prisma.UserAccountGetPayload<{
  include: typeof USER_INCLUDE;
}>;

export function toUserResponse(u: UserWithRelations): UserResponseDto {
  return {
    id: u.id,
    staffId: u.staffId,
    staffNameAr: u.staff.fullNameAr,
    staffType: u.staff.staffType,
    staffActive: u.staff.active,
    username: u.username,
    status: u.status,
    mfaEnabled: u.mfaEnabled,
    roles: u.userRoles.map((ur) => ur.role.code).sort(),
    lastLoginAt: iso(u.lastLoginAt),
    createdAt: iso(u.createdAt),
    updatedAt: iso(u.updatedAt),
    version: u.rowVersion,
  };
}

const SORTABLE = {
  username: 'username',
  status: 'status',
  createdAt: 'createdAt',
  lastLoginAt: 'lastLoginAt',
};

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Step 2 of onboarding: give an existing staff member a login. One account per staff member. */
  create(
    dto: CreateUserDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<UserResponseDto> {
    // The password is only part of the request hash (never stored in the idempotency row).
    return this.idempotency.execute(
      { key, userId: actor.userId, operation: 'POST /users', request: dto },
      async (tx) => {
        const staff = await tx.staff.findUnique({
          where: { id: dto.staffId },
          include: { userAccount: { select: { id: true } } },
        });
        if (!staff) throw notFound('Staff', dto.staffId);
        if (!staff.active)
          throw businessRule(
            'STAFF_INACTIVE',
            'Cannot create a login for an inactive staff member',
          );
        if (staff.userAccount)
          throw conflict(
            'DUPLICATE',
            'This staff member already has a login account',
            { field: 'staffId', userId: staff.userAccount.id },
          );
        const taken = await tx.userAccount.findUnique({
          where: { username: dto.username },
          select: { id: true },
        });
        if (taken)
          throw conflict('DUPLICATE', 'This username is already taken', {
            field: 'username',
          });
        assertPasswordPolicy(dto.password, dto.username);
        const roles = await this.resolveRoles(tx, dto.roleCodes ?? []);

        const user = await tx.userAccount.create({
          data: {
            staffId: dto.staffId,
            username: dto.username,
            passwordHash: await hashPassword(dto.password),
            userRoles: { create: roles.map((r) => ({ roleId: r.id })) },
          },
          include: USER_INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'USER_CREATED',
          resourceType: 'user_account',
          resourceId: user.id,
          outcome: 'SUCCESS',
          detail: {
            staffId: dto.staffId,
            username: dto.username,
            roles: dto.roleCodes ?? [],
          },
        });
        return toUserResponse(user);
      },
    );
  }

  async list(q: UserQueryDto): Promise<PageDto<UserResponseDto>> {
    const where: Prisma.UserAccountWhereInput = {
      status: q.status,
      ...(q.roleCode
        ? { userRoles: { some: { role: { code: q.roleCode } } } }
        : {}),
      ...(q.q
        ? {
            OR: [
              { username: contains(q.q) },
              { staff: { fullNameAr: contains(q.q) } },
              { staff: { fullNameEn: contains(q.q) } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.userAccount.findMany({
        where,
        include: USER_INCLUDE,
        orderBy: parseSort(q.sort, SORTABLE, [{ username: 'asc' }]),
        ...skipTake(q),
      }),
      this.prisma.userAccount.count({ where }),
    ]);
    return toPage(rows.map(toUserResponse), total, q);
  }

  async get(id: string): Promise<UserResponseDto> {
    const user = await this.prisma.userAccount.findUnique({
      where: { id },
      include: USER_INCLUDE,
    });
    if (!user) throw notFound('User', id);
    return toUserResponse(user);
  }

  /** ACTIVE unlocks / re-enables. LOCKED or DISABLED revoke every refresh token at once. */
  async setStatus(
    id: string,
    dto: SetUserStatusDto,
    actor: Actor,
  ): Promise<UserResponseDto> {
    if (id === actor.userId)
      throw businessRule(
        'SELF_ACTION_NOT_ALLOWED',
        'You cannot change the status of your own account',
      );
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.userAccount.findUnique({
        where: { id },
        include: USER_INCLUDE,
      });
      if (!current) throw notFound('User', id);
      ensureVersion(current, dto.version);
      if (current.status === dto.status)
        throw businessRule(
          'INVALID_STATE',
          `The account is already ${dto.status}`,
        );
      if (dto.status !== UserStatus.ACTIVE)
        await this.assertNotLastAdmin(tx, current);

      const res = await tx.userAccount.updateMany({
        where: { id, rowVersion: dto.version },
        data: { status: dto.status, rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      if (dto.status !== UserStatus.ACTIVE) await this.revokeAll(tx, id);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'USER_STATUS_CHANGED',
        resourceType: 'user_account',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { from: current.status, to: dto.status },
      });
      return toUserResponse(
        await tx.userAccount.findUniqueOrThrow({
          where: { id },
          include: USER_INCLUDE,
        }),
      );
    });
  }

  /** Admin reset. Ends all sessions. Users change their own password with POST /auth/change-password. */
  async resetPassword(
    id: string,
    dto: ResetPasswordDto,
    actor: Actor,
  ): Promise<UserResponseDto> {
    if (id === actor.userId)
      throw businessRule(
        'SELF_ACTION_NOT_ALLOWED',
        'Use POST /auth/change-password for your own password',
      );
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.userAccount.findUnique({ where: { id } });
      if (!current) throw notFound('User', id);
      ensureVersion(current, dto.version);
      assertPasswordPolicy(dto.newPassword, current.username);
      const res = await tx.userAccount.updateMany({
        where: { id, rowVersion: dto.version },
        data: {
          passwordHash: await hashPassword(dto.newPassword),
          rowVersion: { increment: 1 },
        },
      });
      ensureUpdated(res.count);
      await this.revokeAll(tx, id);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'USER_PASSWORD_RESET',
        resourceType: 'user_account',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toUserResponse(
        await tx.userAccount.findUniqueOrThrow({
          where: { id },
          include: USER_INCLUDE,
        }),
      );
    });
  }

  /** Replaces the user's roles. Takes effect at the user's next login or token refresh. */
  async setRoles(
    id: string,
    dto: SetUserRolesDto,
    actor: Actor,
  ): Promise<UserResponseDto> {
    if (id === actor.userId)
      throw businessRule(
        'SELF_ACTION_NOT_ALLOWED',
        'You cannot change your own roles',
      );
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.userAccount.findUnique({
        where: { id },
        include: USER_INCLUDE,
      });
      if (!current) throw notFound('User', id);
      ensureVersion(current, dto.version);
      const before = current.userRoles.map((ur) => ur.role.code);
      if (
        before.includes(ADMIN_ROLE_CODE) &&
        !dto.roleCodes.includes(ADMIN_ROLE_CODE)
      )
        await this.assertNotLastAdmin(tx, current);
      const roles = await this.resolveRoles(tx, dto.roleCodes);

      const res = await tx.userAccount.updateMany({
        where: { id, rowVersion: dto.version },
        data: { rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      await tx.userRole.deleteMany({ where: { userId: id } }); // link rows are configuration; the change is audited
      await tx.userRole.createMany({
        data: roles.map((r) => ({ userId: id, roleId: r.id })),
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'USER_ROLES_SET',
        resourceType: 'user_account',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: {
          added: dto.roleCodes.filter((c) => !before.includes(c)),
          removed: before.filter((c) => !dto.roleCodes.includes(c)),
        },
      });
      return toUserResponse(
        await tx.userAccount.findUniqueOrThrow({
          where: { id },
          include: USER_INCLUDE,
        }),
      );
    });
  }

  private async resolveRoles(tx: Tx, codes: string[]): Promise<Role[]> {
    if (codes.length === 0) return [];
    const found = await tx.role.findMany({ where: { code: { in: codes } } });
    const unknown = codes.filter((c) => !found.some((r) => r.code === c));
    if (unknown.length)
      throw businessRule('UNKNOWN_ROLE', 'Some role codes do not exist', {
        unknown,
      });
    const inactive = found.filter((r) => !r.active).map((r) => r.code);
    if (inactive.length)
      throw businessRule('ROLE_INACTIVE', 'Some roles are inactive', {
        inactive,
      });
    return found;
  }

  /** Never leave the hospital without an active PLATFORM_ADMIN account. */
  private async assertNotLastAdmin(
    tx: Tx,
    user: UserWithRelations,
  ): Promise<void> {
    if (!user.userRoles.some((ur) => ur.role.code === ADMIN_ROLE_CODE)) return;
    const others = await tx.userAccount.count({
      where: {
        id: { not: user.id },
        status: UserStatus.ACTIVE,
        staff: { active: true },
        userRoles: { some: { role: { code: ADMIN_ROLE_CODE } } },
      },
    });
    if (others === 0)
      throw businessRule(
        'LOCKOUT_PREVENTED',
        `This is the last active ${ADMIN_ROLE_CODE} account`,
      );
  }

  private async revokeAll(tx: Tx, userId: string): Promise<void> {
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
