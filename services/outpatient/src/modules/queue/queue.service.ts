import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import {
  type Tx,
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { dateToDb, dbToDate } from '../../common/utils/clock';
import { ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import {
  AppointmentEventType,
  AppointmentStatus,
  type Prisma,
  type QueueEntry,
  QueuePriority,
  QueueState,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { checkInPayload } from '../appointments/appointments.service';
import { appointmentPayload, BookingService } from '../core/booking.service';
import { assertDate, HospitalClock } from '../core/hospital-clock.service';
import {
  DayListDto,
  DayListQueryDto,
  DayListRowDto,
  LeaveQueueDto,
  PriorityDto,
  QueueDisplayDto,
  QueueEntryResponseDto,
  QueueQueryDto,
  WalkInDto,
} from './dto/queue.dto';

const QUEUE_INCLUDE = {
  clinic: { select: { nameAr: true } },
  doctorProfile: { select: { displayNameAr: true } },
  appointment: { select: { startsAt: true } },
} as const;
type QueueRow = Prisma.QueueEntryGetPayload<{ include: typeof QUEUE_INCLUDE }>;

/** Waiting order: URGENT, then PRIORITY, then NORMAL; inside a priority, by queue number. */
const ORDER: Prisma.QueueEntryOrderByWithRelationInput[] = [
  { priority: 'desc' },
  { queueNo: 'asc' },
];

@Injectable()
export class QueueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly booking: BookingService,
    private readonly clock: HospitalClock,
  ) {}

  /** A patient without an appointment joins today's queue of a doctor. */
  async walkIn(
    dto: WalkInDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<QueueEntryResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /queue/walk-ins',
        request: dto,
      },
      async (tx) => {
        const dc = await tx.doctorClinic.findUnique({
          where: {
            doctorProfileId_clinicId: {
              doctorProfileId: dto.doctorProfileId,
              clinicId: dto.clinicId,
            },
          },
          include: { doctorProfile: true, clinic: true },
        });
        if (!dc)
          throw businessRule(
            'DOCTOR_NOT_IN_CLINIC',
            'This doctor does not serve this clinic',
          );
        if (!dc.active || !dc.doctorProfile.active || !dc.clinic.active)
          throw businessRule(
            'INVALID_STATE',
            'The doctor, the clinic and the assignment must all be active',
          );
        const today = this.clock.today();
        const queueDate = dateToDb(today);
        const already = await tx.queueEntry.findFirst({
          where: {
            patientId: dto.patientId,
            queueDate,
            state: {
              in: [
                QueueState.WAITING,
                QueueState.CALLED,
                QueueState.IN_CONSULTATION,
              ],
            },
          },
          select: { id: true, queueNo: true },
        });
        if (already)
          throw conflict(
            'ALREADY_IN_QUEUE',
            'The patient is already waiting today',
            { queueEntryId: already.id, queueNo: already.queueNo },
          );
        const queueNo = await this.booking.nextQueueNo(
          tx,
          dto.doctorProfileId,
          queueDate,
        );
        const entry = await tx.queueEntry.create({
          data: {
            patientId: dto.patientId,
            patientName: dto.patientName,
            clinicId: dto.clinicId,
            doctorProfileId: dto.doctorProfileId,
            queueDate,
            queueNo,
            priority: dto.priority ?? QueuePriority.NORMAL,
            checkedInAt: this.clock.now(),
          },
          include: QUEUE_INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'WALK_IN_CHECKED_IN',
          resourceType: 'queue_entry',
          resourceId: entry.id,
          patientId: dto.patientId,
          outcome: 'SUCCESS',
          detail: { queueNo },
        });
        await writeOutbox(tx, {
          aggregateType: 'queue_entry',
          aggregateId: entry.id,
          eventType: 'PatientCheckedIn',
          payload: await checkInPayload(
            tx,
            {
              id: null,
              patientId: dto.patientId,
              clinicId: dto.clinicId,
              doctorProfileId: dto.doctorProfileId,
              typeId: null,
              startsAt: null,
            },
            entry.id,
            queueNo,
            today,
          ),
        });
        return this.toResponse(entry);
      },
    );
  }

  async list(q: QueueQueryDto): Promise<PageDto<QueueEntryResponseDto>> {
    const date = q.date ?? this.clock.today();
    assertDate(date, 'date');
    const where: Prisma.QueueEntryWhereInput = {
      queueDate: dateToDb(date),
      clinicId: q.clinicId,
      doctorProfileId: q.doctorProfileId,
      state: q.state,
    };
    const [rows, total] = await Promise.all([
      this.prisma.queueEntry.findMany({
        where,
        include: QUEUE_INCLUDE,
        orderBy: [{ state: 'asc' }, ...ORDER],
        ...skipTake(q),
      }),
      this.prisma.queueEntry.count({ where }),
    ]);
    return toPage(
      rows.map((r) => this.toResponse(r)),
      total,
      q,
    );
  }

  async get(id: string): Promise<QueueEntryResponseDto> {
    const e = await this.prisma.queueEntry.findUnique({
      where: { id },
      include: QUEUE_INCLUDE,
    });
    if (!e) throw notFound('Queue entry', id);
    return this.toResponse(e);
  }

  /** The day's list per clinic (reception) or per doctor (the doctor's daily list): appointments and walk-ins together. */
  async dayList(q: DayListQueryDto): Promise<DayListDto> {
    if (!q.clinicId && !q.doctorProfileId)
      throw validationFailed('Send clinicId or doctorProfileId');
    const date = q.date ?? this.clock.today();
    assertDate(date, 'date');
    const day = this.clock.dayBounds(date);
    const appts = await this.prisma.appointment.findMany({
      where: {
        clinicId: q.clinicId,
        doctorProfileId: q.doctorProfileId,
        startsAt: day,
        ...(q.includeCancelled
          ? {}
          : { status: { not: AppointmentStatus.CANCELLED } }),
      },
      include: {
        type: { select: { code: true } },
        doctorProfile: { select: { displayNameAr: true } },
        queueEntries: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { startsAt: 'asc' },
    });
    const walkIns = await this.prisma.queueEntry.findMany({
      where: {
        appointmentId: null,
        queueDate: dateToDb(date),
        clinicId: q.clinicId,
        doctorProfileId: q.doctorProfileId,
      },
      include: { doctorProfile: { select: { displayNameAr: true } } },
      orderBy: { checkedInAt: 'asc' },
    });
    const rows: DayListRowDto[] = [
      ...appts.map((a) => {
        const e = a.queueEntries[0];
        return {
          kind: 'APPOINTMENT' as const,
          time: this.clock.timeOf(a.startsAt),
          patientId: a.patientId,
          patientName: a.patientName,
          appointmentId: a.id,
          appointmentStatus: a.status,
          typeCode: a.type.code,
          doctorProfileId: a.doctorProfileId,
          doctorNameAr: a.doctorProfile.displayNameAr,
          queueEntryId: e?.id ?? null,
          queueNo: e?.queueNo ?? null,
          queueState: e?.state ?? null,
          queueVersion: e?.rowVersion ?? null,
          appointmentVersion: a.rowVersion,
        };
      }),
      ...walkIns.map((w) => ({
        kind: 'WALK_IN' as const,
        time: this.clock.timeOf(w.checkedInAt),
        patientId: w.patientId,
        patientName: w.patientName,
        appointmentId: null,
        appointmentStatus: null,
        typeCode: null,
        doctorProfileId: w.doctorProfileId,
        doctorNameAr: w.doctorProfile.displayNameAr,
        queueEntryId: w.id,
        queueNo: w.queueNo,
        queueState: w.state,
        queueVersion: w.rowVersion,
        appointmentVersion: null,
      })),
    ].sort((a, b) => a.time.localeCompare(b.time));
    const count = (s: AppointmentStatus) =>
      appts.filter((a) => a.status === s).length;
    return {
      date,
      rows,
      counts: {
        booked: count(AppointmentStatus.BOOKED),
        arrived: count(AppointmentStatus.ARRIVED),
        inConsultation: count(AppointmentStatus.IN_CONSULTATION),
        completed: count(AppointmentStatus.COMPLETED),
        noShow: count(AppointmentStatus.NO_SHOW),
        cancelled: count(AppointmentStatus.CANCELLED),
        walkIns: walkIns.length,
      },
    };
  }

  /** Waiting-room screen: numbers only, never names (the screen is public). */
  async display(clinicId: string): Promise<QueueDisplayDto> {
    const clinic = await this.prisma.clinic.findUnique({
      where: { id: clinicId },
      select: { nameAr: true },
    });
    if (!clinic) throw notFound('Clinic', clinicId);
    const where = { clinicId, queueDate: dateToDb(this.clock.today()) };
    const include = {
      doctorProfile: { select: { displayNameAr: true } },
    } as const;
    const [now, next] = await Promise.all([
      this.prisma.queueEntry.findMany({
        where: {
          ...where,
          state: { in: [QueueState.CALLED, QueueState.IN_CONSULTATION] },
        },
        include,
        orderBy: { calledAt: 'desc' },
      }),
      this.prisma.queueEntry.findMany({
        where: { ...where, state: QueueState.WAITING },
        include,
        orderBy: ORDER,
        take: 10,
      }),
    ]);
    const item = (
      e: QueueEntry & { doctorProfile: { displayNameAr: string } },
    ) => ({
      queueNo: e.queueNo,
      doctorNameAr: e.doctorProfile.displayNameAr,
      state: e.state,
    });
    return {
      clinicNameAr: clinic.nameAr,
      now: now.map(item),
      next: next.map(item),
      updatedAt: this.clock.now().toISOString(),
    };
  }

  /** WAITING → CALLED (calling again updates the time). */
  call(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.move(
      id,
      version,
      actor,
      [QueueState.WAITING, QueueState.CALLED],
      QueueState.CALLED,
      'QUEUE_CALLED',
      async () => ({ calledAt: this.clock.now() }),
    );
  }

  /** CALLED → WAITING (the patient was not there when called). */
  requeue(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.move(
      id,
      version,
      actor,
      [QueueState.CALLED],
      QueueState.WAITING,
      'QUEUE_REQUEUED',
      async () => ({}),
    );
  }

  /** The consultation starts: one patient at a time per doctor (409 DOCTOR_BUSY). The appointment becomes IN_CONSULTATION. */
  start(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.move(
      id,
      version,
      actor,
      [QueueState.WAITING, QueueState.CALLED],
      QueueState.IN_CONSULTATION,
      'CONSULTATION_STARTED',
      async (tx, e) => {
        const busy = await tx.queueEntry.findFirst({
          where: {
            doctorProfileId: e.doctorProfileId,
            queueDate: e.queueDate,
            state: QueueState.IN_CONSULTATION,
            id: { not: e.id },
          },
          select: { id: true, queueNo: true },
        });
        if (busy)
          throw conflict(
            'DOCTOR_BUSY',
            `The doctor is still with queue number ${busy.queueNo}. Complete it first`,
            { queueEntryId: busy.id },
          );
        await this.appointmentStep(
          tx,
          e,
          AppointmentStatus.ARRIVED,
          AppointmentStatus.IN_CONSULTATION,
          AppointmentEventType.STARTED,
          actor,
        );
        return {
          startedAt: this.clock.now(),
          calledAt: e.calledAt ?? this.clock.now(),
        };
      },
    );
  }

  /** The consultation ends. The appointment becomes COMPLETED. */
  complete(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.move(
      id,
      version,
      actor,
      [QueueState.IN_CONSULTATION],
      QueueState.DONE,
      'CONSULTATION_COMPLETED',
      async (tx, e) => {
        await this.appointmentStep(
          tx,
          e,
          AppointmentStatus.IN_CONSULTATION,
          AppointmentStatus.COMPLETED,
          AppointmentEventType.COMPLETED,
          actor,
        );
        return { completedAt: this.clock.now() };
      },
    );
  }

  /** The patient left before being seen. An appointment behind it is cancelled with that reason. */
  leave(
    id: string,
    dto: LeaveQueueDto,
    actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.move(
      id,
      dto.version,
      actor,
      [QueueState.WAITING, QueueState.CALLED],
      QueueState.LEFT,
      'QUEUE_LEFT',
      async (tx, e) => {
        if (e.appointmentId) {
          const a = await tx.appointment.findUniqueOrThrow({
            where: { id: e.appointmentId },
          });
          if (a.status === AppointmentStatus.ARRIVED) {
            const reason = `Left before consultation: ${dto.reason}`;
            await tx.appointment.update({
              where: { id: a.id },
              data: {
                status: AppointmentStatus.CANCELLED,
                cancelReason: reason,
                rowVersion: { increment: 1 },
              },
            });
            await tx.appointmentEvent.create({
              data: {
                appointmentId: a.id,
                event: AppointmentEventType.CANCELLED,
                by: actor.userId,
                details: { reason, queueEntryId: e.id },
              },
            });
            await writeOutbox(tx, {
              aggregateType: 'appointment',
              aggregateId: a.id,
              eventType: 'AppointmentCancelled',
              payload: appointmentPayload(
                { ...a, status: AppointmentStatus.CANCELLED },
                { reason },
              ),
            });
          }
        }
        return { leftReason: dto.reason, completedAt: this.clock.now() };
      },
    );
  }

  async setPriority(
    id: string,
    dto: PriorityDto,
    actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const e = await this.load(tx, id, dto.version);
      if (e.state !== QueueState.WAITING && e.state !== QueueState.CALLED)
        throw businessRule('INVALID_STATE', `Not possible while ${e.state}`);
      ensureUpdated(
        (
          await tx.queueEntry.updateMany({
            where: { id, rowVersion: dto.version },
            data: { priority: dto.priority, rowVersion: { increment: 1 } },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'QUEUE_PRIORITY_SET',
        resourceType: 'queue_entry',
        resourceId: id,
        patientId: e.patientId,
        outcome: 'SUCCESS',
        detail: { priority: dto.priority },
      });
      return this.toResponse(
        await tx.queueEntry.findUniqueOrThrow({
          where: { id },
          include: QUEUE_INCLUDE,
        }),
      );
    });
  }

  // ---------------------------------------------------------------------------

  private async move(
    id: string,
    version: number,
    actor: Actor,
    from: QueueState[],
    to: QueueState,
    action: string,
    extra: (
      tx: Tx,
      e: QueueEntry,
    ) => Promise<Prisma.QueueEntryUpdateManyMutationInput>,
  ): Promise<QueueEntryResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const e = await this.load(tx, id, version);
      if (dbToDate(e.queueDate) !== this.clock.today())
        throw businessRule('NOT_TODAY', "Only today's queue can change");
      if (!from.includes(e.state))
        throw businessRule('INVALID_STATE', `Not possible while ${e.state}`, {
          state: e.state,
          allowed: from,
        });
      const data = await extra(tx, e);
      ensureUpdated(
        (
          await tx.queueEntry.updateMany({
            where: { id, rowVersion: version },
            data: { ...data, state: to, rowVersion: { increment: 1 } },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action,
        resourceType: 'queue_entry',
        resourceId: id,
        patientId: e.patientId,
        outcome: 'SUCCESS',
        detail: { from: e.state, to, queueNo: e.queueNo },
      });
      return this.toResponse(
        await tx.queueEntry.findUniqueOrThrow({
          where: { id },
          include: QUEUE_INCLUDE,
        }),
      );
    });
  }

  private async load(tx: Tx, id: string, version: number): Promise<QueueEntry> {
    const e = await tx.queueEntry.findUnique({ where: { id } });
    if (!e) throw notFound('Queue entry', id);
    ensureVersion(e, version);
    return e;
  }

  /** Keeps the appointment status in step with the queue (walk-ins have no appointment). */
  private async appointmentStep(
    tx: Tx,
    e: QueueEntry,
    from: AppointmentStatus,
    to: AppointmentStatus,
    event: AppointmentEventType,
    actor: Actor,
  ): Promise<void> {
    if (!e.appointmentId) return;
    const res = await tx.appointment.updateMany({
      where: { id: e.appointmentId, status: from },
      data: { status: to, rowVersion: { increment: 1 } },
    });
    if (res.count === 0) return; // already moved on (e.g. changed by the clinical service later)
    await tx.appointmentEvent.create({
      data: {
        appointmentId: e.appointmentId,
        event,
        by: actor.userId,
        details: { queueEntryId: e.id },
      },
    });
  }

  private toResponse(e: QueueRow): QueueEntryResponseDto {
    const end =
      e.startedAt ??
      (e.state === QueueState.WAITING || e.state === QueueState.CALLED
        ? this.clock.now()
        : (e.completedAt ?? this.clock.now()));
    return {
      id: e.id,
      appointmentId: e.appointmentId,
      walkIn: e.appointmentId === null,
      patientId: e.patientId,
      patientName: e.patientName,
      clinicId: e.clinicId,
      clinicNameAr: e.clinic.nameAr,
      doctorProfileId: e.doctorProfileId,
      doctorNameAr: e.doctorProfile.displayNameAr,
      queueDate: dbToDate(e.queueDate),
      queueNo: e.queueNo,
      priority: e.priority,
      state: e.state,
      appointmentTime: e.appointment
        ? this.clock.timeOf(e.appointment.startsAt)
        : null,
      checkedInAt: iso(e.checkedInAt),
      calledAt: iso(e.calledAt),
      startedAt: iso(e.startedAt),
      completedAt: iso(e.completedAt),
      waitedMinutes: Math.max(
        0,
        Math.round((end.getTime() - e.checkedInAt.getTime()) / 60_000),
      ),
      leftReason: e.leftReason,
      version: e.rowVersion,
    };
  }
}
