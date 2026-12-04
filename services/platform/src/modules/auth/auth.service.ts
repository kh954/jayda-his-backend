import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AppException,
  businessRule,
  notFound,
} from '../../common/errors/app.exception';
import { type Tx, writeAudit } from '../../common/events/transaction-helpers';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  assertPasswordPolicy,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from '../../common/utils/password';
import { iso } from '../../common/utils/query';
import type { EnvVars } from '../../config/env.validation';
import {
  LoginOutcome,
  type Prisma,
  UserStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ChangePasswordDto,
  LoginDto,
  LogoutDto,
  SessionUserDto,
  TokenResponseDto,
} from './dto/auth.dto';

/** Roles with their permissions. Only ACTIVE roles grant anything. */
const SESSION_INCLUDE = {
  staff: {
    select: {
      fullNameAr: true,
      fullNameEn: true,
      staffType: true,
      active: true,
    },
  },
  userRoles: {
    where: { role: { active: true } },
    include: {
      role: {
        select: {
          code: true,
          rolePermissions: {
            include: { permission: { select: { code: true } } },
          },
        },
      },
    },
  },
} as const;
type SessionUser = Prisma.UserAccountGetPayload<{
  include: typeof SESSION_INCLUDE;
}>;

const authError = (reason: string, message: string) =>
  new AppException(401, 'UNAUTHENTICATED', message, reason);
const BAD_CREDENTIALS_MESSAGE = 'Invalid username or password';

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  /**
   * Checks the password, records the attempt (always, even on failure) and issues an access + refresh token.
   * The same message is used for an unknown user and a wrong password, and an unknown user still costs one hash,
   * so the response does not reveal which usernames exist.
   */
  async login(
    dto: LoginDto,
    ip: string | null,
    device: string | null,
  ): Promise<TokenResponseDto> {
    const user = await this.prisma.userAccount.findUnique({
      where: { username: dto.username },
      include: SESSION_INCLUDE,
    });
    const passwordOk = await verifyPassword(
      dto.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );

    if (!user || !passwordOk) {
      await this.prisma.loginAttempt.create({
        data: {
          username: dto.username,
          ip,
          outcome: LoginOutcome.BAD_CREDENTIALS,
        },
      });
      if (user) await this.lockIfTooManyFailures(user, ip);
      throw authError('BAD_CREDENTIALS', BAD_CREDENTIALS_MESSAGE);
    }

    const blocked = this.blockedReason(user);
    if (blocked) {
      await this.prisma.loginAttempt.create({
        data: { username: dto.username, ip, outcome: blocked.outcome },
      });
      throw authError(blocked.outcome, blocked.message);
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.loginAttempt.create({
        data: { username: dto.username, ip, outcome: LoginOutcome.SUCCESS },
      });
      const now = new Date();
      await tx.userAccount.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });
      await writeAudit(tx, {
        actorUserId: user.id,
        action: 'LOGIN',
        resourceType: 'user_account',
        resourceId: user.id,
        ip,
        outcome: 'SUCCESS',
      });
      return this.issueTokens(tx, { ...user, lastLoginAt: now }, device);
    });
  }

  /**
   * Rotates the refresh token: the old one is revoked and a new pair is returned with fresh roles and permissions.
   * Presenting an already revoked token is treated as theft: every token of that user is revoked.
   */
  async refresh(
    refreshToken: string,
    ip: string | null,
    device: string | null,
  ): Promise<TokenResponseDto> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
    });
    if (!stored)
      throw authError(
        'INVALID_REFRESH_TOKEN',
        'The refresh token is not valid',
      );

    if (stored.revokedAt) {
      await this.prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: { userId: stored.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAudit(tx, {
          actorUserId: stored.userId,
          action: 'REFRESH_TOKEN_REUSE',
          resourceType: 'user_account',
          resourceId: stored.userId,
          ip,
          outcome: 'DENIED',
        });
      });
      throw authError(
        'REFRESH_TOKEN_REUSED',
        'This refresh token was already used. All sessions were ended; please log in again',
      );
    }
    if (stored.expiresAt <= new Date())
      throw authError(
        'REFRESH_TOKEN_EXPIRED',
        'The refresh token has expired; please log in again',
      );

    return this.prisma.$transaction(async (tx) => {
      // guarded update: if two requests use the same token at once, only one wins
      const res = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (res.count === 0)
        throw authError(
          'REFRESH_TOKEN_REUSED',
          'This refresh token was already used',
        );
      const user = await tx.userAccount.findUnique({
        where: { id: stored.userId },
        include: SESSION_INCLUDE,
      });
      if (!user)
        throw authError(
          'INVALID_REFRESH_TOKEN',
          'The refresh token is not valid',
        );
      const blocked = this.blockedReason(user);
      if (blocked) throw authError(blocked.outcome, blocked.message);
      return this.issueTokens(tx, user, device);
    });
  }

  /** Revokes this device's refresh token, or all of them. Always succeeds (logging out twice is fine). */
  async logout(dto: LogoutDto, actor: Actor): Promise<void> {
    if (!dto.allDevices && !dto.refreshToken) {
      throw businessRule(
        'NOTHING_TO_REVOKE',
        'Send refreshToken, or allDevices=true',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const where: Prisma.RefreshTokenWhereInput = dto.allDevices
        ? { userId: actor.userId, revokedAt: null }
        : {
            userId: actor.userId,
            tokenHash: sha256(dto.refreshToken as string),
            revokedAt: null,
          };
      const res = await tx.refreshToken.updateMany({
        where,
        data: { revokedAt: new Date() },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: dto.allDevices ? 'LOGOUT_ALL' : 'LOGOUT',
        resourceType: 'user_account',
        resourceId: actor.userId,
        outcome: 'SUCCESS',
        detail: { revoked: res.count },
      });
    });
  }

  async me(actor: Actor): Promise<SessionUserDto> {
    const user = await this.prisma.userAccount.findUnique({
      where: { id: actor.userId },
      include: SESSION_INCLUDE,
    });
    if (!user) throw notFound('User', actor.userId);
    return this.toSessionUser(user);
  }

  async changePassword(dto: ChangePasswordDto, actor: Actor): Promise<void> {
    const user = await this.prisma.userAccount.findUnique({
      where: { id: actor.userId },
    });
    if (!user) throw notFound('User', actor.userId);
    if (!(await verifyPassword(dto.currentPassword, user.passwordHash))) {
      await this.prisma.$transaction((tx) =>
        writeAudit(tx, {
          ...auditActor(actor),
          action: 'PASSWORD_CHANGE',
          resourceType: 'user_account',
          resourceId: user.id,
          outcome: 'DENIED',
        }),
      );
      throw businessRule(
        'WRONG_CURRENT_PASSWORD',
        'The current password is not correct',
      );
    }
    if (dto.currentPassword === dto.newPassword)
      throw businessRule(
        'PASSWORD_REUSED',
        'The new password must be different from the current one',
      );
    assertPasswordPolicy(dto.newPassword, user.username);
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.userAccount.update({
        where: { id: user.id },
        data: { passwordHash, rowVersion: { increment: 1 } },
      });
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'PASSWORD_CHANGE',
        resourceType: 'user_account',
        resourceId: user.id,
        outcome: 'SUCCESS',
      });
    });
  }

  // ---------------------------------------------------------------------------

  private blockedReason(
    user: SessionUser,
  ): { outcome: LoginOutcome; message: string } | null {
    if (user.status === UserStatus.DISABLED)
      return {
        outcome: LoginOutcome.ACCOUNT_DISABLED,
        message: 'This account is disabled. Contact the administrator',
      };
    if (user.status === UserStatus.LOCKED)
      return {
        outcome: LoginOutcome.ACCOUNT_LOCKED,
        message: 'This account is locked. Contact the administrator',
      };
    if (!user.staff.active)
      return {
        outcome: LoginOutcome.STAFF_INACTIVE,
        message: 'This staff member is no longer active',
      };
    return null;
  }

  /** Locks the account after LOGIN_MAX_FAILED_ATTEMPTS failures in a row inside the window (counted since the last success). */
  private async lockIfTooManyFailures(
    user: SessionUser,
    ip: string | null,
  ): Promise<void> {
    if (user.status !== UserStatus.ACTIVE) return;
    const windowStart = new Date(
      Date.now() -
        this.config.get('LOGIN_LOCK_WINDOW_MINUTES', { infer: true }) * 60_000,
    );
    const lastSuccess = await this.prisma.loginAttempt.findFirst({
      where: { username: user.username, outcome: LoginOutcome.SUCCESS },
      orderBy: { at: 'desc' },
      select: { at: true },
    });
    const since =
      lastSuccess && lastSuccess.at > windowStart
        ? lastSuccess.at
        : windowStart;
    const failures = await this.prisma.loginAttempt.count({
      where: {
        username: user.username,
        outcome: LoginOutcome.BAD_CREDENTIALS,
        at: { gt: since },
      },
    });
    if (
      failures < this.config.get('LOGIN_MAX_FAILED_ATTEMPTS', { infer: true })
    )
      return;
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.userAccount.updateMany({
        where: { id: user.id, status: UserStatus.ACTIVE },
        data: { status: UserStatus.LOCKED, rowVersion: { increment: 1 } },
      });
      if (res.count === 0) return;
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAudit(tx, {
        action: 'USER_AUTO_LOCKED',
        resourceType: 'user_account',
        resourceId: user.id,
        ip,
        outcome: 'SUCCESS',
        detail: { failures },
      });
    });
  }

  private async issueTokens(
    tx: Tx,
    user: SessionUser,
    device: string | null,
  ): Promise<TokenResponseDto> {
    const session = this.toSessionUser(user);
    const ttlMinutes = this.config.get('ACCESS_TOKEN_TTL_MINUTES', {
      infer: true,
    });
    const accessToken = await this.jwt.signAsync(
      {
        sub: user.id,
        staffId: user.staffId,
        roles: session.roles,
        permissions: session.permissions,
      },
      { expiresIn: ttlMinutes * 60 },
    );
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshExpiresAt = new Date(
      Date.now() +
        this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 86_400_000,
    );
    await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        device,
        expiresAt: refreshExpiresAt,
      },
    });
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: ttlMinutes * 60,
      refreshToken,
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      user: session,
    };
  }

  private toSessionUser(user: SessionUser): SessionUserDto {
    const roles = user.userRoles.map((ur) => ur.role.code).sort();
    const permissions = [
      ...new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    ].sort();
    return {
      id: user.id,
      username: user.username,
      staffId: user.staffId,
      staffNameAr: user.staff.fullNameAr,
      staffNameEn: user.staff.fullNameEn,
      staffType: user.staff.staffType,
      status: user.status,
      roles,
      permissions,
      lastLoginAt: iso(user.lastLoginAt),
    };
  }
}
