import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, notFound } from '../../common/errors/app.exception';
import { type Tx, writeAudit, writeOutbox } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import type { Prisma, StayStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BedStatusService } from '../core/bed-status.service';
import { LIVE_STAY_STATUSES } from '../visits/visits.service';
import {
  AdmitStayDto, BedAssignmentResponseDto, ClinicalDischargeDto, CompanionDto, CompanionResponseDto, CreateStayDto,
  StayQueryDto, StayResponseDto, TransferStayDto,
} from './dto/stays.dto';
import { STAY_INCLUDE, statusFromClearances, toStayView } from './stay-view';

/** Statuses in which the patient is physically in a bed. */
const IN_BED: StayStatus[] = ['ADMITTED', 'CLINICALLY_DISCHARGED', 'FIN_CLEARED'];

/**
 * The life of one admission:
 *   PLANNED --admit--> ADMITTED --clinical-discharge--> CLINICALLY_DISCHARGED --\
 *                         \--financial-clear (any order)--> FIN_CLEARED --depart--> DEPARTED
 *   PLANNED --cancel--> CANCELLED
 * Every step is one transaction: the stay, the bed assignment, the bed status, the audit row and the event
 * either all happen or none do. Every step needs the stay `version` the client last read.
 */
@Injectable()
export class StaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly beds: BedStatusService,
  ) {}

  // ----- create / read -----
  create(visitId: string, dto: CreateStayDto, actor: Actor, key: string | undefined): Promise<StayResponseDto> {
    return this.idempotency.execute({ key, userId: actor.userId, operation: `POST /visits/${visitId}/stays`, request: dto }, async (tx) => {
      const visit = await tx.visit.findUnique({ where: { id: visitId } });
      if (!visit) throw notFound('Visit', visitId);
      if (visit.status !== 'OPEN') throw businessRule('INVALID_STATE', 'The visit is closed');
      if (visit.visitType === 'OUTPATIENT') throw businessRule('VISIT_TYPE_NOT_ADMITTABLE', 'An outpatient visit has no stay. Open an in-patient, day-case or emergency visit');
      // Part E (E8): one stay per visit (visit_id is unique). A finished or cancelled stay is not replaced by a new one.
      const existing = await tx.stay.findFirst({ where: { visitId }, select: { id: true, status: true } });
      if (existing) {
        const live = (LIVE_STAY_STATUSES as readonly string[]).includes(existing.status);
        throw businessRule(live ? 'STAY_ALREADY_ACTIVE' : 'STAY_ALREADY_EXISTS', live ? 'This visit already has a stay that is not finished' : 'This visit already had its stay. Open a new visit for a new admission', { stayId: existing.id, status: existing.status });
      }
      const row = await tx.stay.create({
        data: {
          visitId,
          admissionReason: dto.admissionReason,
          packageId: dto.packageId,
          expectedDischargeAt: dto.expectedDischargeAt ? new Date(dto.expectedDischargeAt) : undefined,
          companions: dto.companions?.length ? { create: dto.companions.map((c) => ({ fullName: c.fullName, nationalId: c.nationalId, relation: c.relation })) } : undefined,
        },
        include: STAY_INCLUDE,
      });
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_PLANNED', resourceType: 'stay', resourceId: row.id, patientId: visit.patientId, outcome: 'SUCCESS' });
      return toStayView(row);
    });
  }

  async getOne(id: string): Promise<StayResponseDto> {
    const row = await this.prisma.stay.findUnique({ where: { id }, include: STAY_INCLUDE });
    if (!row) throw notFound('Stay', id);
    return toStayView(row);
  }

  async search(q: StayQueryDto): Promise<PageDto<StayResponseDto>> {
    const where: Prisma.StayWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.visitId) where.visitId = q.visitId;
    if (q.patientId) where.visit = { patientId: q.patientId };
    const [rows, total] = await Promise.all([
      this.prisma.stay.findMany({ where, include: STAY_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...skipTake(q) }),
      this.prisma.stay.count({ where }),
    ]);
    return toPage(rows.map(toStayView), total, q);
  }

  async assignments(id: string): Promise<BedAssignmentResponseDto[]> {
    const stay = await this.prisma.stay.findUnique({ where: { id }, select: { id: true } });
    if (!stay) throw notFound('Stay', id);
    const rows = await this.prisma.bedAssignment.findMany({ where: { stayId: id }, include: { bed: { include: { room: true } } }, orderBy: [{ fromTs: 'asc' }, { id: 'asc' }] });
    return rows.map((a) => ({ id: a.id, stayId: a.stayId, bedId: a.bedId, bedCode: a.bed.code, roomCode: a.bed.room.code, fromTs: iso(a.fromTs), toTs: iso(a.toTs), reason: a.reason }));
  }

  addCompanion(id: string, dto: CompanionDto, actor: Actor, key: string | undefined): Promise<CompanionResponseDto> {
    return this.idempotency.execute({ key, userId: actor.userId, operation: `POST /stays/${id}/companions`, request: dto }, async (tx) => {
      const stay = await tx.stay.findUnique({ where: { id }, include: { visit: { select: { patientId: true } } } });
      if (!stay) throw notFound('Stay', id);
      if (stay.status === 'DEPARTED' || stay.status === 'CANCELLED') throw businessRule('INVALID_STATE', `The stay is ${stay.status}`);
      const c = await tx.stayCompanion.create({ data: { stayId: id, fullName: dto.fullName, nationalId: dto.nationalId, relation: dto.relation } });
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_COMPANION_ADDED', resourceType: 'stay', resourceId: id, patientId: stay.visit.patientId, outcome: 'SUCCESS' });
      return { id: c.id, fullName: c.fullName, nationalId: c.nationalId, relation: c.relation };
    });
  }

  // ----- transitions -----
  /** Load the stay inside the transaction, check the version, and (optionally) the allowed statuses. */
  private async load(tx: Tx, id: string, version: number, allowed: StayStatus[], what: string) {
    const stay = await tx.stay.findUnique({ where: { id }, include: { visit: true } });
    if (!stay) throw notFound('Stay', id);
    if (!allowed.includes(stay.status)) {
      throw businessRule('INVALID_STATE', `A stay that is ${stay.status} cannot be ${what}`, { status: stay.status, allowed });
    }
    ensureVersion(stay, version);
    return stay;
  }

  /** Guarded update: matches only if the stay still has the version AND status we read. 0 rows means we lost a race. */
  private async save(tx: Tx, stay: { id: string; rowVersion: number; status: StayStatus }, data: Prisma.StayUpdateManyMutationInput) {
    ensureUpdated((await tx.stay.updateMany({ where: { id: stay.id, rowVersion: stay.rowVersion, status: stay.status }, data: { ...data, rowVersion: { increment: 1 } } })).count);
  }

  private async vacantBed(tx: Tx, bedId: string) {
    const bed = await tx.bed.findUnique({ where: { id: bedId }, include: { room: true } });
    if (!bed) throw notFound('Bed', bedId);
    if (bed.currentStatus !== 'VACANT') throw businessRule('BED_NOT_AVAILABLE', `The bed is ${bed.currentStatus}, not VACANT`, { bedId, status: bed.currentStatus });
    return bed;
  }

  private async currentAssignment(tx: Tx, stayId: string) {
    const a = await tx.bedAssignment.findFirst({ where: { stayId, toTs: null }, include: { bed: { include: { room: true } } } });
    if (!a) throw businessRule('INVALID_STATE', 'The stay has no current bed');
    return a;
  }

  private reread(tx: Tx, id: string) {
    return tx.stay.findUniqueOrThrow({ where: { id }, include: STAY_INCLUDE });
  }

  admit(id: string, dto: AdmitStayDto, actor: Actor): Promise<StayResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const stay = await this.load(tx, id, dto.version, ['PLANNED'], 'admitted');
      if (stay.visit.status !== 'OPEN') throw businessRule('INVALID_STATE', 'The visit is closed');
      const bed = await this.vacantBed(tx, dto.bedId);
      const now = new Date();
      await this.save(tx, stay, { status: 'ADMITTED', admittedAt: now });
      await tx.bedAssignment.create({ data: { stayId: id, bedId: bed.id, fromTs: now, reason: 'ADMISSION' } });
      await this.beds.set(tx, bed, 'OCCUPIED', actor.userId);
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_ADMITTED', resourceType: 'stay', resourceId: id, patientId: stay.visit.patientId, outcome: 'SUCCESS', detail: { bedId: bed.id } });
      await writeOutbox(tx, {
        aggregateType: 'stay', aggregateId: id, eventType: 'PatientAdmitted',
        payload: { stayId: id, visitId: stay.visitId, patientId: stay.visit.patientId, bedId: bed.id, bedCode: bed.code, roomId: bed.roomId, roomCode: bed.room.code, admittedAt: now.toISOString() },
      });
      return toStayView(await this.reread(tx, id));
    });
  }

  transfer(id: string, dto: TransferStayDto, actor: Actor): Promise<StayResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const stay = await this.load(tx, id, dto.version, IN_BED, 'transferred');
      const from = await this.currentAssignment(tx, id);
      if (from.bedId === dto.bedId) throw businessRule('SAME_BED', 'The patient is already in this bed');
      const to = await this.vacantBed(tx, dto.bedId);
      const now = new Date();
      await this.save(tx, stay, {});
      await tx.bedAssignment.update({ where: { id: from.id }, data: { toTs: now } });
      await tx.bedAssignment.create({ data: { stayId: id, bedId: to.id, fromTs: now, reason: dto.reason ?? 'TRANSFER' } });
      // The bed the patient leaves needs cleaning; the new bed is now taken.
      await this.beds.set(tx, from.bed, 'CLEANING', actor.userId);
      await this.beds.set(tx, to, 'OCCUPIED', actor.userId);
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_TRANSFERRED', resourceType: 'stay', resourceId: id, patientId: stay.visit.patientId, outcome: 'SUCCESS', detail: { fromBedId: from.bedId, toBedId: to.id } });
      await writeOutbox(tx, {
        aggregateType: 'stay', aggregateId: id, eventType: 'PatientTransferred',
        payload: {
          stayId: id, visitId: stay.visitId, patientId: stay.visit.patientId, reason: dto.reason ?? null,
          fromBedId: from.bedId, fromRoomId: from.bed.roomId, fromRoomCode: from.bed.room.code,
          toBedId: to.id, toRoomId: to.roomId, toRoomCode: to.room.code, transferredAt: now.toISOString(),
        },
      });
      return toStayView(await this.reread(tx, id));
    });
  }

  /** The doctor released the patient. The bed is now waiting for the patient to leave. */
  clinicalDischarge(id: string, dto: ClinicalDischargeDto, actor: Actor): Promise<StayResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const stay = await this.load(tx, id, dto.version, ['ADMITTED'], 'clinically discharged');
      const bedNow = await this.currentAssignment(tx, id);
      const now = new Date();
      await this.save(tx, stay, {
        clinicalDischargeAt: now,
        dischargeCondition: dto.dischargeCondition,
        status: statusFromClearances({ clinicalDischargeAt: now, financialClearAt: stay.financialClearAt }),
      });
      await this.beds.set(tx, bedNow.bed, 'AWAITING_EXIT', actor.userId);
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_CLINICALLY_DISCHARGED', resourceType: 'stay', resourceId: id, patientId: stay.visit.patientId, outcome: 'SUCCESS' });
      // No event: ClinicalDischargeCompleted is produced by clinical-service and consumed here later.
      return toStayView(await this.reread(tx, id));
    });
  }

  /** The account is settled. Can happen before or after the clinical discharge. */
  financialClear(id: string, version: number, actor: Actor): Promise<StayResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const stay = await this.load(tx, id, version, ['ADMITTED', 'CLINICALLY_DISCHARGED'], 'financially cleared');
      if (stay.financialClearAt) throw businessRule('INVALID_STATE', 'The stay is already financially cleared');
      const now = new Date();
      await this.save(tx, stay, { financialClearAt: now, status: statusFromClearances({ clinicalDischargeAt: stay.clinicalDischargeAt, financialClearAt: now }) });
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_FINANCIALLY_CLEARED', resourceType: 'stay', resourceId: id, patientId: stay.visit.patientId, outcome: 'SUCCESS' });
      // No event: AccountCleared is produced by billing-service and consumed here later.
      return toStayView(await this.reread(tx, id));
    });
  }

  depart(id: string, version: number, actor: Actor): Promise<StayResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const stay = await this.load(tx, id, version, IN_BED, 'departed');
      const missing: string[] = [];
      if (!stay.clinicalDischargeAt) missing.push('CLINICAL_DISCHARGE');
      if (!stay.financialClearAt) missing.push('FINANCIAL_CLEARANCE');
      if (missing.length) throw businessRule('DEPARTURE_BLOCKED', 'The patient cannot leave yet', { blockers: missing });
      const from = await this.currentAssignment(tx, id);
      const now = new Date();
      await this.save(tx, stay, { status: 'DEPARTED', departedAt: now });
      await tx.bedAssignment.update({ where: { id: from.id }, data: { toTs: now } });
      await this.beds.set(tx, from.bed, 'CLEANING', actor.userId);
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_DEPARTED', resourceType: 'stay', resourceId: id, patientId: stay.visit.patientId, outcome: 'SUCCESS' });
      await writeOutbox(tx, {
        aggregateType: 'stay', aggregateId: id, eventType: 'PatientDeparted',
        payload: {
          stayId: id, visitId: stay.visitId, patientId: stay.visit.patientId, bedId: from.bedId, roomId: from.bed.roomId, roomCode: from.bed.room.code,
          admittedAt: stay.admittedAt?.toISOString() ?? null, departedAt: now.toISOString(),
        },
      });
      return toStayView(await this.reread(tx, id));
    });
  }

  cancel(id: string, version: number, actor: Actor): Promise<StayResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const stay = await this.load(tx, id, version, ['PLANNED'], 'cancelled');
      await this.save(tx, stay, { status: 'CANCELLED' });
      await writeAudit(tx, { ...auditActor(actor), action: 'STAY_CANCELLED', resourceType: 'stay', resourceId: id, patientId: stay.visit.patientId, outcome: 'SUCCESS' });
      return toStayView(await this.reread(tx, id));
    });
  }
}
