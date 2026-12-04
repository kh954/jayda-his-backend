import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, notFound } from '../../common/errors/app.exception';
import {
  type Tx,
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { assertRange, dateToDb, dbToDate } from '../../common/utils/clock';
import {
  ensureUpdated,
  ensureVersion,
  parseSort,
} from '../../common/utils/query';
import type { EnvVars } from '../../config/env.validation';
import {
  type Appointment,
  AppointmentEventType,
  AppointmentStatus,
  type Prisma,
  QueuePriority,
  WaitlistStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { appointmentPayload, BookingService } from '../core/booking.service';
import { assertDate, HospitalClock } from '../core/hospital-clock.service';
import { SlotEngine } from '../core/slot-engine.service';
import {
  APPOINTMENT_INCLUDE,
  APPOINTMENT_WITH_EVENTS,
  toAppointmentResponse,
} from './appointment-view';
import {
  AppointmentQueryDto,
  AppointmentResponseDto,
  BookAppointmentDto,
  CancelAppointmentDto,
  CancelResultDto,
  CheckInDto,
  MarkNoShowsDto,
  MarkNoShowsResultDto,
  RescheduleDto,
  SlipDto,
} from './dto/appointments.dto';

const MAX_LIST_DAYS = 92;

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly booking: BookingService,
    private readonly engine: SlotEngine,
    private readonly clock: HospitalClock,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  async book(
    dto: BookAppointmentDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<AppointmentResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /appointments',
        request: dto,
      },
      async (tx) => {
        const a = await this.booking.book(
          tx,
          {
            slotId: dto.slotId,
            typeId: dto.typeId,
            patientId: dto.patientId,
            patientName: dto.patientName,
            patientPhone: dto.patientPhone,
            source: dto.source,
            notes: dto.notes,
            overbook: dto.overbook,
            ivfCycleId: dto.ivfCycleId,
            ivfStageId: dto.ivfStageId,
          },
          actor,
        );
        return this.view(tx, a.id);
      },
    );
  }

  async list(q: AppointmentQueryDto): Promise<PageDto<AppointmentResponseDto>> {
    if (q.from) assertDate(q.from, 'from');
    if (q.to) assertDate(q.to, 'to');
    if (q.from && q.to) assertRange(q.from, q.to, MAX_LIST_DAYS);
    const where: Prisma.AppointmentWhereInput = {
      clinicId: q.clinicId,
      doctorProfileId: q.doctorProfileId,
      patientId: q.patientId,
      status: q.status,
      source: q.source,
      ivfCycleId: q.ivfCycleId,
      ...(q.from || q.to
        ? {
            startsAt: {
              ...(q.from ? { gte: this.clock.dayBounds(q.from).gte } : {}),
              ...(q.to ? { lt: this.clock.dayBounds(q.to).lt } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.appointment.findMany({
        where,
        include: APPOINTMENT_INCLUDE,
        orderBy: parseSort(
          q.sort,
          { startsAt: 'startsAt', bookedAt: 'bookedAt', status: 'status' },
          [{ startsAt: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.appointment.count({ where }),
    ]);
    return toPage(
      rows.map((r) => toAppointmentResponse(r, this.clock.tz)),
      total,
      q,
    );
  }

  async get(id: string): Promise<AppointmentResponseDto> {
    const a = await this.prisma.appointment.findUnique({
      where: { id },
      include: APPOINTMENT_WITH_EVENTS,
    });
    if (!a) throw notFound('Appointment', id);
    return toAppointmentResponse(a, this.clock.tz);
  }

  /** Moves a booked appointment: the old one is cancelled (reason kept) and a new one is booked, linked by rescheduledFrom. */
  async reschedule(
    id: string,
    dto: RescheduleDto,
    actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const old = await this.loadForChange(tx, id, dto.version, [
        AppointmentStatus.BOOKED,
      ]);
      if (old.slotId === dto.newSlotId)
        throw businessRule('SAME_SLOT', 'The new slot is the current one');
      await this.setStatus(tx, old, AppointmentStatus.CANCELLED, {
        cancelReason: `Rescheduled: ${dto.reason}`,
      });
      await this.engine.recount(tx, old.slotId);
      const fresh = await this.booking.book(
        tx,
        {
          slotId: dto.newSlotId,
          typeId: old.typeId,
          patientId: old.patientId,
          patientName: old.patientName,
          patientPhone: old.patientPhone,
          source: old.source,
          notes: old.notes,
          overbook: dto.overbook,
          ivfCycleId: old.ivfCycleId,
          ivfStageId: old.ivfStageId,
          rescheduledFrom: old.id,
        },
        actor,
      );
      await tx.appointmentEvent.create({
        data: {
          appointmentId: old.id,
          event: AppointmentEventType.RESCHEDULED,
          by: actor.userId,
          details: { reason: dto.reason, newAppointmentId: fresh.id },
        },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'APPOINTMENT_RESCHEDULED',
        resourceType: 'appointment',
        resourceId: old.id,
        patientId: old.patientId,
        outcome: 'SUCCESS',
        detail: { newAppointmentId: fresh.id, reason: dto.reason },
      });
      await writeOutbox(tx, {
        aggregateType: 'appointment',
        aggregateId: fresh.id,
        eventType: 'AppointmentRescheduled',
        payload: appointmentPayload(fresh, {
          previousAppointmentId: old.id,
          previousStartsAt: old.startsAt.toISOString(),
          reason: dto.reason,
        }),
      });
      return this.view(tx, fresh.id);
    });
  }

  /** Cancels a booked appointment, frees the slot and lists waitlisted patients who wanted that time. */
  async cancel(
    id: string,
    dto: CancelAppointmentDto,
    actor: Actor,
  ): Promise<CancelResultDto> {
    return this.prisma.$transaction(async (tx) => {
      const a = await this.loadForChange(tx, id, dto.version, [
        AppointmentStatus.BOOKED,
      ]);
      await this.setStatus(tx, a, AppointmentStatus.CANCELLED, {
        cancelReason: dto.reason,
      });
      await this.engine.recount(tx, a.slotId);
      await tx.appointmentEvent.create({
        data: {
          appointmentId: id,
          event: AppointmentEventType.CANCELLED,
          by: actor.userId,
          details: { reason: dto.reason },
        },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'APPOINTMENT_CANCELLED',
        resourceType: 'appointment',
        resourceId: id,
        patientId: a.patientId,
        outcome: 'SUCCESS',
        detail: { reason: dto.reason },
      });
      await writeOutbox(tx, {
        aggregateType: 'appointment',
        aggregateId: id,
        eventType: 'AppointmentCancelled',
        payload: appointmentPayload(
          { ...a, status: AppointmentStatus.CANCELLED },
          { reason: dto.reason },
        ),
      });
      const day = dateToDb(this.clock.dateOf(a.startsAt));
      const matches = await tx.waitlistEntry.findMany({
        where: {
          clinicId: a.clinicId,
          status: WaitlistStatus.WAITING,
          desiredFrom: { lte: day },
          desiredTo: { gte: day },
          patientId: { not: a.patientId },
          OR: [
            { doctorProfileId: null },
            { doctorProfileId: a.doctorProfileId },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: 20,
      });
      return {
        appointment: await this.view(tx, id),
        waitlistMatches: matches.map((m) => ({
          id: m.id,
          patientName: m.patientName,
          patientPhone: m.patientPhone,
          desiredFrom: dbToDate(m.desiredFrom),
          desiredTo: dbToDate(m.desiredTo),
        })),
      };
    });
  }

  /**
   * Arrival: only on the appointment's day. The patient gets the doctor's next queue number.
   * Writes PatientCheckedIn (access opens the outpatient visit; billing opens the account and posts the fee).
   */
  async checkIn(
    id: string,
    dto: CheckInDto,
    actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const a = await this.loadForChange(tx, id, dto.version, [
        AppointmentStatus.BOOKED,
      ]);
      const today = this.clock.today();
      const day = this.clock.dateOf(a.startsAt);
      if (day !== today)
        throw businessRule(
          'NOT_TODAY',
          `Check-in is only possible on the appointment day (${day})`,
          { appointmentDate: day, today },
        );
      const queueDate = dateToDb(today);
      const queueNo = await this.booking.nextQueueNo(
        tx,
        a.doctorProfileId,
        queueDate,
      );
      const entry = await tx.queueEntry.create({
        data: {
          appointmentId: a.id,
          patientId: a.patientId,
          patientName: a.patientName,
          clinicId: a.clinicId,
          doctorProfileId: a.doctorProfileId,
          queueDate,
          queueNo,
          priority: dto.priority ?? QueuePriority.NORMAL,
          checkedInAt: this.clock.now(),
        },
      });
      await this.setStatus(tx, a, AppointmentStatus.ARRIVED);
      await tx.appointmentEvent.create({
        data: {
          appointmentId: id,
          event: AppointmentEventType.CHECKED_IN,
          by: actor.userId,
          details: { queueNo, queueEntryId: entry.id },
        },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'PATIENT_CHECKED_IN',
        resourceType: 'appointment',
        resourceId: id,
        patientId: a.patientId,
        outcome: 'SUCCESS',
        detail: { queueNo },
      });
      await writeOutbox(tx, {
        aggregateType: 'appointment',
        aggregateId: id,
        eventType: 'PatientCheckedIn',
        payload: await checkInPayload(tx, a, entry.id, queueNo, today),
      });
      return this.view(tx, id);
    });
  }

  /** A booked patient who did not come, once NO_SHOW_GRACE_MINUTES have passed after the start. */
  async noShow(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const a = await this.loadForChange(tx, id, version, [
        AppointmentStatus.BOOKED,
      ]);
      const grace = this.config.get('NO_SHOW_GRACE_MINUTES', { infer: true });
      const allowedAt = new Date(a.startsAt.getTime() + grace * 60_000);
      if (this.clock.now() < allowedAt)
        throw businessRule(
          'TOO_EARLY',
          `A no-show can be recorded from ${allowedAt.toISOString()}`,
          { allowedAt: allowedAt.toISOString() },
        );
      await this.recordNoShow(tx, a, actor);
      return this.view(tx, id);
    });
  }

  /** End-of-day job: every booked appointment of the day whose grace time has passed becomes a no-show. */
  async markNoShows(
    dto: MarkNoShowsDto,
    actor: Actor,
  ): Promise<MarkNoShowsResultDto> {
    const date = dto.date ?? this.clock.today();
    assertDate(date, 'date');
    if (date > this.clock.today())
      throw businessRule(
        'DATE_IN_FUTURE',
        'No-shows can only be recorded for today or earlier',
      );
    const grace = this.config.get('NO_SHOW_GRACE_MINUTES', { infer: true });
    const cutoff = new Date(this.clock.now().getTime() - grace * 60_000);
    const day = this.clock.dayBounds(date);
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.appointment.findMany({
          where: {
            status: AppointmentStatus.BOOKED,
            clinicId: dto.clinicId,
            startsAt: { gte: day.gte, lt: day.lt < cutoff ? day.lt : cutoff },
          },
          orderBy: { startsAt: 'asc' },
        });
        const ids: string[] = [];
        for (const a of rows) {
          const res = await tx.appointment.updateMany({
            where: { id: a.id, status: AppointmentStatus.BOOKED },
            data: {
              status: AppointmentStatus.NO_SHOW,
              rowVersion: { increment: 1 },
            },
          });
          if (res.count === 0) continue;
          await this.afterNoShow(tx, a, actor);
          ids.push(a.id);
        }
        return { marked: ids.length, appointmentIds: ids };
      },
      { timeout: 60_000 },
    );
  }

  /** The values for platform's APPOINTMENT_SLIP template (POST /api/v1/platform/documents with this body). */
  async slip(id: string): Promise<SlipDto> {
    const a = await this.prisma.appointment.findUnique({
      where: { id },
      include: APPOINTMENT_INCLUDE,
    });
    if (!a) throw notFound('Appointment', id);
    if (a.status === AppointmentStatus.CANCELLED)
      throw businessRule('INVALID_STATE', 'The appointment is cancelled');
    return {
      templateCode: 'APPOINTMENT_SLIP',
      locale: 'AR',
      subjectType: 'appointment',
      subjectId: a.id,
      data: {
        clinicName: a.clinic.nameAr,
        doctorName: a.doctorProfile.displayNameAr,
        date: this.clock.dateOf(a.startsAt),
        time: this.clock.timeOf(a.startsAt),
        queueNo: a.queueEntries[0] ? String(a.queueEntries[0].queueNo) : '-',
      },
    };
  }

  // ---------------------------------------------------------------------------

  private async view(tx: Tx, id: string): Promise<AppointmentResponseDto> {
    return toAppointmentResponse(
      await tx.appointment.findUniqueOrThrow({
        where: { id },
        include: APPOINTMENT_INCLUDE,
      }),
      this.clock.tz,
    );
  }

  private async loadForChange(
    tx: Tx,
    id: string,
    version: number,
    allowed: AppointmentStatus[],
  ): Promise<Appointment> {
    const a = await tx.appointment.findUnique({ where: { id } });
    if (!a) throw notFound('Appointment', id);
    ensureVersion(a, version);
    if (!allowed.includes(a.status)) {
      throw businessRule(
        'INVALID_STATE',
        `Not possible while the appointment is ${a.status}`,
        { status: a.status, allowed },
      );
    }
    return a;
  }

  private async setStatus(
    tx: Tx,
    a: Appointment,
    status: AppointmentStatus,
    extra: Prisma.AppointmentUpdateManyMutationInput = {},
  ): Promise<void> {
    ensureUpdated(
      (
        await tx.appointment.updateMany({
          where: { id: a.id, rowVersion: a.rowVersion },
          data: { status, ...extra, rowVersion: { increment: 1 } },
        })
      ).count,
    );
  }

  private async recordNoShow(
    tx: Tx,
    a: Appointment,
    actor: Actor,
  ): Promise<void> {
    await this.setStatus(tx, a, AppointmentStatus.NO_SHOW);
    await this.afterNoShow(tx, a, actor);
  }

  private async afterNoShow(
    tx: Tx,
    a: Appointment,
    actor: Actor,
  ): Promise<void> {
    await tx.appointmentEvent.create({
      data: {
        appointmentId: a.id,
        event: AppointmentEventType.NO_SHOW,
        by: actor.userId,
      },
    });
    await writeAudit(tx, {
      ...auditActor(actor),
      action: 'APPOINTMENT_NO_SHOW',
      resourceType: 'appointment',
      resourceId: a.id,
      patientId: a.patientId,
      outcome: 'SUCCESS',
    });
    await writeOutbox(tx, {
      aggregateType: 'appointment',
      aggregateId: a.id,
      eventType: 'AppointmentNoShow',
      payload: appointmentPayload({ ...a, status: AppointmentStatus.NO_SHOW }),
    });
  }
}

/** PatientCheckedIn carries what access (visit) and billing (account + fee) need. Walk-ins have no appointment. */
export async function checkInPayload(
  tx: Tx,
  a: {
    id: string | null;
    patientId: string;
    clinicId: string;
    doctorProfileId: string;
    typeId: string | null;
    startsAt: Date | null;
  },
  queueEntryId: string,
  queueNo: number,
  queueDate: string,
): Promise<Prisma.InputJsonObject> {
  const dc = await tx.doctorClinic.findUnique({
    where: {
      doctorProfileId_clinicId: {
        doctorProfileId: a.doctorProfileId,
        clinicId: a.clinicId,
      },
    },
  });
  const type = a.typeId
    ? await tx.appointmentType.findUnique({ where: { id: a.typeId } })
    : null;
  return {
    appointmentId: a.id,
    queueEntryId,
    walkIn: a.id === null,
    patientId: a.patientId,
    clinicId: a.clinicId,
    doctorProfileId: a.doctorProfileId,
    typeId: a.typeId,
    typeCode: type?.code ?? null,
    startsAt: a.startsAt ? a.startsAt.toISOString() : null,
    queueDate,
    queueNo,
    feeServiceId: type?.feeServiceId ?? dc?.feeServiceId ?? null,
    consultationFeeServiceId: dc?.feeServiceId ?? null,
    followupFeeServiceId: dc?.followupFeeServiceId ?? null,
    occurredAt: new Date().toISOString(),
  };
}
