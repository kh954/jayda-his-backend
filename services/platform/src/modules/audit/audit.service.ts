import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { validationFailed } from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { type Actor, auditActor } from '../../common/utils/actor';
import { iso, parseSort } from '../../common/utils/query';
import type { AuditEvent, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AuditEventResponseDto,
  AuditQueryDto,
  AuditVerifyResponseDto,
  ChainBreakDto,
  LoginAttemptQueryDto,
  LoginAttemptResponseDto,
} from './dto/audit.dto';

function range(
  from?: string,
  to?: string,
): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined;
  const r = {
    gte: from ? new Date(from) : undefined,
    lte: to ? new Date(to) : undefined,
  };
  if (r.gte && r.lte && r.gte > r.lte)
    throw validationFailed('"from" must be before "to"');
  return r;
}

function toAudit(a: AuditEvent): AuditEventResponseDto {
  return {
    id: a.id,
    at: iso(a.at),
    actorUserId: a.actorUserId,
    actorRole: a.actorRole,
    action: a.action,
    resourceType: a.resourceType,
    resourceId: a.resourceId,
    patientId: a.patientId,
    ip: a.ip,
    outcome: a.outcome,
    detailHash: a.detailHash,
    prevHash: a.prevHash,
    hash: a.hash,
  };
}

/** Same formula as writeAudit() in the template's transaction-helpers. */
export function auditHash(
  a: Pick<
    AuditEvent,
    | 'prevHash'
    | 'at'
    | 'actorUserId'
    | 'action'
    | 'resourceType'
    | 'resourceId'
    | 'outcome'
    | 'detailHash'
  >,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        a.prevHash,
        a.at.toISOString(),
        a.actorUserId ?? null,
        a.action,
        a.resourceType,
        a.resourceId ?? null,
        a.outcome,
        a.detailHash,
      ]),
    )
    .digest('hex');
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Reading the audit log is itself audited (it shows who looked at which patient). */
  async list(
    q: AuditQueryDto,
    actor: Actor,
  ): Promise<PageDto<AuditEventResponseDto>> {
    const where: Prisma.AuditEventWhereInput = {
      resourceType: q.resourceType,
      resourceId: q.resourceId,
      actorUserId: q.actorUserId,
      patientId: q.patientId,
      action: q.action,
      outcome: q.outcome,
      at: range(q.from, q.to),
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where,
        orderBy: parseSort(q.sort, { at: 'at', action: 'action' }, [
          { at: 'desc' },
          { id: 'desc' },
        ]),
        ...skipTake(q),
      }),
      this.prisma.auditEvent.count({ where }),
    ]);
    await this.prisma.$transaction((tx) =>
      writeAudit(tx, {
        ...auditActor(actor),
        action: 'AUDIT_LOG_VIEWED',
        resourceType: 'audit_event',
        patientId: q.patientId ?? null,
        outcome: 'SUCCESS',
        detail: { filters: Object.fromEntries(Object.entries(q)) },
      }),
    );
    return toPage(rows.map(toAudit), total, q);
  }

  async loginAttempts(
    q: LoginAttemptQueryDto,
  ): Promise<PageDto<LoginAttemptResponseDto>> {
    const where: Prisma.LoginAttemptWhereInput = {
      username: q.username?.toLowerCase(),
      outcome: q.outcome,
      at: range(q.from, q.to),
    };
    const [rows, total] = await Promise.all([
      this.prisma.loginAttempt.findMany({
        where,
        orderBy: parseSort(q.sort, { at: 'at', username: 'username' }, [
          { at: 'desc' },
        ]),
        ...skipTake(q),
      }),
      this.prisma.loginAttempt.count({ where }),
    ]);
    return toPage(
      rows.map((l) => ({
        id: l.id,
        username: l.username,
        ip: l.ip,
        outcome: l.outcome,
        at: iso(l.at),
      })),
      total,
      q,
    );
  }

  /**
   * Walks the whole chain in insertion order and recomputes every hash.
   * A changed row gives HASH_MISMATCH; a removed or inserted row gives PREV_HASH_MISMATCH on the next one.
   */
  async verify(): Promise<AuditVerifyResponseDto> {
    const breaks: ChainBreakDto[] = [];
    let checked = 0;
    let prev: string | null = null;
    let cursor: { at: Date; id: string } | undefined;
    const BATCH = 1000;
    for (;;) {
      const rows: AuditEvent[] = await this.prisma.auditEvent.findMany({
        where: cursor
          ? {
              OR: [
                { at: { gt: cursor.at } },
                { at: cursor.at, id: { gt: cursor.id } },
              ],
            }
          : undefined,
        orderBy: [{ at: 'asc' }, { id: 'asc' }],
        take: BATCH,
      });
      for (const r of rows) {
        checked++;
        if (r.prevHash !== prev && breaks.length < 20)
          breaks.push({
            id: r.id,
            at: iso(r.at),
            problem: 'PREV_HASH_MISMATCH',
          });
        if (auditHash(r) !== r.hash && breaks.length < 20)
          breaks.push({ id: r.id, at: iso(r.at), problem: 'HASH_MISMATCH' });
        prev = r.hash;
      }
      if (rows.length < BATCH) break;
      const last = rows[rows.length - 1];
      cursor = { at: last.at, id: last.id };
    }
    return {
      valid: breaks.length === 0,
      checked,
      breaks,
      verifiedAt: new Date().toISOString(),
    };
  }
}
