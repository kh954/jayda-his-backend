import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, conflict, notFound } from '../../common/errors/app.exception';
import { writeAudit, writeOutbox } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { requireLivePatient } from '../../common/utils/patients';
import { ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import type { Prisma, Visit } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateVisitDto, VisitQueryDto, VisitResponseDto } from './dto/visits.dto';

export function toVisitView(v: Visit): VisitResponseDto {
  return {
    id: v.id, patientId: v.patientId, visitType: v.visitType, specialtyId: v.specialtyId, attendingStaffId: v.attendingStaffId,
    referringDoctor: v.referringDoctor, payerType: v.payerType, payerContractId: v.payerContractId, priceTierId: v.priceTierId,
    appointmentId: v.appointmentId, ivfCycleId: v.ivfCycleId, pregnancyEpisodeId: v.pregnancyEpisodeId, legacyVisitCode: v.legacyVisitCode,
    status: v.status, openedAt: iso(v.openedAt), closedAt: iso(v.closedAt), createdAt: iso(v.createdAt), updatedAt: iso(v.updatedAt), version: v.rowVersion,
  };
}

/** Stay statuses that mean the patient is still "in the stay" (not finished, not cancelled). */
export const LIVE_STAY_STATUSES = ['PLANNED', 'ADMITTED', 'CLINICALLY_DISCHARGED', 'FIN_CLEARED'] as const;

@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /**
   * Open a visit. The visit row, its audit row and the VisitOpened event are written in one transaction.
   * Cross-service ids (specialty, staff, contract, tier, appointment, cycle, pregnancy) are stored as given:
   * checking that they exist is integration work (docs/reference-register.md).
   */
  open(dto: CreateVisitDto, actor: Actor, key: string | undefined): Promise<VisitResponseDto> {
    if (dto.ivfCycleId && dto.pregnancyEpisodeId) {
      throw businessRule('EPISODE_CONFLICT', 'A visit belongs to an IVF cycle or to a pregnancy, not both');
    }
    return this.idempotency.execute({ key, userId: actor.userId, operation: 'POST /visits', request: dto }, async (tx) => {
      await requireLivePatient(tx, dto.patientId);
      if (dto.appointmentId) {
        const same = await tx.visit.findUnique({ where: { appointmentId: dto.appointmentId }, select: { id: true } });
        if (same) throw conflict('DUPLICATE', 'A visit was already opened for this appointment', { field: 'appointmentId', visitId: same.id });
      }
      const row = await tx.visit.create({
        data: {
          patientId: dto.patientId, visitType: dto.visitType, specialtyId: dto.specialtyId, attendingStaffId: dto.attendingStaffId,
          referringDoctor: dto.referringDoctor, payerType: dto.payerType, payerContractId: dto.payerContractId, priceTierId: dto.priceTierId,
          appointmentId: dto.appointmentId, ivfCycleId: dto.ivfCycleId, pregnancyEpisodeId: dto.pregnancyEpisodeId, legacyVisitCode: dto.legacyVisitCode,
        },
      });
      await writeAudit(tx, {
        ...auditActor(actor), action: 'VISIT_OPENED', resourceType: 'visit', resourceId: row.id, patientId: row.patientId, outcome: 'SUCCESS', detail: { visitType: row.visitType },
      });
      await writeOutbox(tx, {
        aggregateType: 'visit', aggregateId: row.id, eventType: 'VisitOpened',
        payload: {
          visitId: row.id, patientId: row.patientId, visitType: row.visitType, specialtyId: row.specialtyId, attendingStaffId: row.attendingStaffId,
          payerType: row.payerType, payerContractId: row.payerContractId, priceTierId: row.priceTierId, appointmentId: row.appointmentId,
          ivfCycleId: row.ivfCycleId, pregnancyEpisodeId: row.pregnancyEpisodeId, openedAt: row.openedAt.toISOString(),
        },
      });
      return toVisitView(row);
    });
  }

  async getOne(id: string): Promise<VisitResponseDto> {
    const row = await this.prisma.visit.findUnique({ where: { id } });
    if (!row) throw notFound('Visit', id);
    return toVisitView(row);
  }

  async search(q: VisitQueryDto): Promise<PageDto<VisitResponseDto>> {
    const where: Prisma.VisitWhereInput = {};
    if (q.patientId) where.patientId = q.patientId;
    if (q.status) where.status = q.status;
    if (q.visitType) where.visitType = q.visitType;
    const [rows, total] = await Promise.all([
      this.prisma.visit.findMany({ where, orderBy: [{ openedAt: 'desc' }, { id: 'asc' }], ...skipTake(q) }),
      this.prisma.visit.count({ where }),
    ]);
    return toPage(rows.map(toVisitView), total, q);
  }

  /** Close a visit. Refused while a stay of the visit is still going (it must be departed or cancelled first). */
  close(id: string, version: number, actor: Actor): Promise<VisitResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.visit.findUnique({ where: { id } });
      if (!cur) throw notFound('Visit', id);
      if (cur.status !== 'OPEN') throw businessRule('INVALID_STATE', 'The visit is already closed');
      ensureVersion(cur, version);
      const live = await tx.stay.findMany({ where: { visitId: id, status: { in: [...LIVE_STAY_STATUSES] } }, select: { id: true, status: true } });
      if (live.length) throw businessRule('HAS_ACTIVE_STAY', 'The visit still has a stay that is not finished', { stays: live });
      ensureUpdated(
        (await tx.visit.updateMany({ where: { id, rowVersion: version }, data: { status: 'CLOSED', closedAt: new Date(), rowVersion: { increment: 1 } } })).count,
      );
      const row = await tx.visit.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { ...auditActor(actor), action: 'VISIT_CLOSED', resourceType: 'visit', resourceId: id, patientId: row.patientId, outcome: 'SUCCESS' });
      // No event: docs/event-catalogue.md defines VisitOpened only. Not invented here.
      return toVisitView(row);
    });
  }
}
