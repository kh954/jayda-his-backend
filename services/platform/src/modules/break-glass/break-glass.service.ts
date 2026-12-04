import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  forbidden,
  notFound,
} from '../../common/errors/app.exception';
import {
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { PERM } from '../../common/permissions';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import type { EnvVars } from '../../config/env.validation';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BreakGlassCheckResponseDto,
  BreakGlassQueryDto,
  BreakGlassResponseDto,
  CreateBreakGlassDto,
  ReviewBreakGlassDto,
} from './dto/break-glass.dto';

const INCLUDE = { user: { select: { username: true } } } as const;
type GrantRow = Prisma.BreakGlassGrantGetPayload<{ include: typeof INCLUDE }>;

function toResponse(g: GrantRow, now = new Date()): BreakGlassResponseDto {
  return {
    id: g.id,
    userId: g.userId,
    username: g.user.username,
    patientId: g.patientId,
    reason: g.reason,
    grantedAt: iso(g.grantedAt),
    expiresAt: iso(g.expiresAt),
    active: g.expiresAt > now,
    reviewedBy: g.reviewedBy,
    reviewedAt: iso(g.reviewedAt),
    reviewNote: g.reviewNote,
    version: g.rowVersion,
  };
}

@Injectable()
export class BreakGlassService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  /** Grants the CURRENT user time-limited access to one patient. The reason is reviewed afterwards. */
  async create(
    dto: CreateBreakGlassDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<BreakGlassResponseDto> {
    const max = this.config.get('BREAK_GLASS_MAX_MINUTES', { infer: true });
    if (dto.durationMinutes > max) {
      throw businessRule(
        'DURATION_TOO_LONG',
        `A break-glass grant can last at most ${max} minutes`,
        { maxMinutes: max },
      );
    }
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /break-glass-grants',
        request: dto,
      },
      async (tx) => {
        const user = await tx.userAccount.findUnique({
          where: { id: actor.userId },
          select: { id: true, status: true },
        });
        if (!user)
          throw businessRule(
            'UNKNOWN_USER',
            'Your token does not belong to a user account of this hospital',
          );
        if (user.status !== 'ACTIVE')
          throw businessRule('INVALID_STATE', 'Your account is not active');
        const now = new Date();
        const open = await tx.breakGlassGrant.findFirst({
          where: {
            userId: actor.userId,
            patientId: dto.patientId,
            expiresAt: { gt: now },
          },
          select: { id: true, expiresAt: true },
        });
        if (open) {
          throw conflict(
            'DUPLICATE',
            'You already have an active grant for this patient',
            { grantId: open.id, expiresAt: open.expiresAt.toISOString() },
          );
        }
        const grant = await tx.breakGlassGrant.create({
          data: {
            userId: actor.userId,
            patientId: dto.patientId,
            reason: dto.reason,
            grantedAt: now,
            expiresAt: new Date(now.getTime() + dto.durationMinutes * 60_000),
          },
          include: INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'BREAK_GLASS_GRANTED',
          resourceType: 'break_glass_grant',
          resourceId: grant.id,
          patientId: dto.patientId,
          outcome: 'SUCCESS',
          detail: { durationMinutes: dto.durationMinutes, reason: dto.reason },
        });
        await writeOutbox(tx, {
          aggregateType: 'break_glass_grant',
          aggregateId: grant.id,
          eventType: 'BreakGlassGranted',
          payload: {
            grantId: grant.id,
            userId: actor.userId,
            patientId: dto.patientId,
            expiresAt: grant.expiresAt.toISOString(),
            occurredAt: now.toISOString(),
          },
        });
        return toResponse(grant, now);
      },
    );
  }

  async list(q: BreakGlassQueryDto): Promise<PageDto<BreakGlassResponseDto>> {
    const now = new Date();
    const where: Prisma.BreakGlassGrantWhereInput = {
      userId: q.userId,
      patientId: q.patientId,
      ...(q.active === undefined
        ? {}
        : { expiresAt: q.active ? { gt: now } : { lte: now } }),
      ...(q.reviewed === undefined
        ? {}
        : { reviewedAt: q.reviewed ? { not: null } : null }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.breakGlassGrant.findMany({
        where,
        include: INCLUDE,
        orderBy: parseSort(
          q.sort,
          { grantedAt: 'grantedAt', expiresAt: 'expiresAt' },
          [{ grantedAt: 'desc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.breakGlassGrant.count({ where }),
    ]);
    return toPage(
      rows.map((r) => toResponse(r, now)),
      total,
      q,
    );
  }

  async get(id: string): Promise<BreakGlassResponseDto> {
    const g = await this.prisma.breakGlassGrant.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!g) throw notFound('Break-glass grant', id);
    return toResponse(g);
  }

  /** For other services (integration phase): does this user have an active grant for this patient right now? */
  async check(
    userId: string,
    patientId: string,
  ): Promise<BreakGlassCheckResponseDto> {
    const g = await this.prisma.breakGlassGrant.findFirst({
      where: { userId, patientId, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: 'desc' },
    });
    return {
      granted: !!g,
      grantId: g?.id ?? null,
      expiresAt: iso(g?.expiresAt),
    };
  }

  async review(
    id: string,
    dto: ReviewBreakGlassDto,
    actor: Actor,
  ): Promise<BreakGlassResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.breakGlassGrant.findUnique({ where: { id } });
      if (!g) throw notFound('Break-glass grant', id);
      ensureVersion(g, dto.version);
      if (g.userId === actor.userId)
        throw businessRule(
          'SELF_ACTION_NOT_ALLOWED',
          'You cannot review your own break-glass grant',
        );
      if (g.reviewedAt)
        throw businessRule('INVALID_STATE', 'This grant was already reviewed');
      const res = await tx.breakGlassGrant.updateMany({
        where: { id, rowVersion: dto.version },
        data: {
          reviewedBy: actor.userId,
          reviewedAt: new Date(),
          reviewNote: dto.note,
          rowVersion: { increment: 1 },
        },
      });
      ensureUpdated(res.count);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'BREAK_GLASS_REVIEWED',
        resourceType: 'break_glass_grant',
        resourceId: id,
        patientId: g.patientId,
        outcome: 'SUCCESS',
        detail: { note: dto.note },
      });
      return toResponse(
        await tx.breakGlassGrant.findUniqueOrThrow({
          where: { id },
          include: INCLUDE,
        }),
      );
    });
  }

  /** Ends a grant early (sets its expiry to now). Allowed to the grant holder or to a reviewer. */
  async end(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<BreakGlassResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.breakGlassGrant.findUnique({ where: { id } });
      if (!g) throw notFound('Break-glass grant', id);
      if (
        g.userId !== actor.userId &&
        !actor.permissions.includes(PERM.breakGlassReview)
      ) {
        throw forbidden(
          'Only the grant holder or a reviewer can end this grant',
          { missing: [PERM.breakGlassReview] },
        );
      }
      ensureVersion(g, version);
      const now = new Date();
      if (g.expiresAt <= now)
        throw businessRule('INVALID_STATE', 'This grant has already expired');
      const res = await tx.breakGlassGrant.updateMany({
        where: { id, rowVersion: version },
        data: { expiresAt: now, rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'BREAK_GLASS_ENDED',
        resourceType: 'break_glass_grant',
        resourceId: id,
        patientId: g.patientId,
        outcome: 'SUCCESS',
      });
      return toResponse(
        await tx.breakGlassGrant.findUniqueOrThrow({
          where: { id },
          include: INCLUDE,
        }),
        now,
      );
    });
  }
}
