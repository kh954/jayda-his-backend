import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import { type Tx, writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  addDays,
  assertRange,
  dateToDb,
  dbToDate,
} from '../../common/utils/clock';
import {
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import {
  AppointmentSource,
  AppointmentStatus,
  type Prisma,
  SlotStatus,
  WaitlistStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  APPOINTMENT_INCLUDE,
  toAppointmentResponse,
} from '../appointments/appointment-view';
import type { AppointmentResponseDto } from '../appointments/dto/appointments.dto';
import type { SlotResponseDto } from '../schedules/dto/schedules.dto';
import { BookingService } from '../core/booking.service';
import { assertDate, HospitalClock } from '../core/hospital-clock.service';
import { isAvailable, SLOT_INCLUDE, toSlotResponse } from '../core/slot-view';
import {
  BookFromWaitlistDto,
  CreateWaitlistDto,
  FollowUpDto,
  WaitlistQueryDto,
  WaitlistResponseDto,
} from './dto/waitlist.dto';

const INCLUDE = {
  clinic: { select: { nameAr: true } },
  doctorProfile: { select: { displayNameAr: true } },
} as const;
type Row = Prisma.WaitlistEntryGetPayload<{ include: typeof INCLUDE }>;
const MAX_WINDOW_DAYS = 90;

@Injectable()
export class WaitlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly booking: BookingService,
    private readonly clock: HospitalClock,
  ) {}

  /** A patient who wants an earlier slot. One open entry per patient, clinic and doctor. */
  async create(
    dto: CreateWaitlistDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<WaitlistResponseDto> {
    this.assertWindow(dto.desiredFrom, dto.desiredTo);
    return this.idempotency.execute(
      { key, userId: actor.userId, operation: 'POST /waitlist', request: dto },
      async (tx) => {
        const e = await this.insert(
          tx,
          {
            patientId: dto.patientId,
            patientName: dto.patientName,
            patientPhone: dto.patientPhone,
            clinicId: dto.clinicId,
            doctorProfileId: dto.doctorProfileId ?? null,
            desiredFrom: dto.desiredFrom,
            desiredTo: dto.desiredTo,
            notes: dto.notes,
          },
          actor,
        );
        return this.toResponse(e);
      },
    );
  }

  /** The doctor asks to see the patient again: a waitlist entry for the same clinic and doctor in the wanted window. */
  async followUp(
    appointmentId: string,
    dto: FollowUpDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<WaitlistResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: `POST /appointments/${appointmentId}/follow-up`,
        request: dto,
      },
      async (tx) => {
        const a = await tx.appointment.findUnique({
          where: { id: appointmentId },
        });
        if (!a) throw notFound('Appointment', appointmentId);
        const allowed: AppointmentStatus[] = [
          AppointmentStatus.ARRIVED,
          AppointmentStatus.IN_CONSULTATION,
          AppointmentStatus.COMPLETED,
        ];
        if (!allowed.includes(a.status))
          throw businessRule(
            'INVALID_STATE',
            'A follow-up is requested during or after the consultation',
            { status: a.status },
          );
        const from = addDays(this.clock.today(), dto.afterDays);
        const to = addDays(from, (dto.windowDays ?? 7) - 1);
        const e = await this.insert(
          tx,
          {
            patientId: a.patientId,
            patientName: a.patientName,
            patientPhone: a.patientPhone ?? undefined,
            clinicId: a.clinicId,
            doctorProfileId: a.doctorProfileId,
            desiredFrom: from,
            desiredTo: to,
            notes: dto.notes ?? `Follow-up of appointment ${a.id}`,
          },
          actor,
        );
        return this.toResponse(e);
      },
    );
  }

  async list(q: WaitlistQueryDto): Promise<PageDto<WaitlistResponseDto>> {
    const today = dateToDb(this.clock.today());
    const status: Prisma.WaitlistEntryWhereInput =
      q.status === WaitlistStatus.EXPIRED
        ? {
            OR: [
              { status: WaitlistStatus.EXPIRED },
              { status: WaitlistStatus.WAITING, desiredTo: { lt: today } },
            ],
          }
        : q.status === WaitlistStatus.WAITING
          ? { status: WaitlistStatus.WAITING, desiredTo: { gte: today } }
          : { status: q.status };
    const where: Prisma.WaitlistEntryWhereInput = {
      clinicId: q.clinicId,
      doctorProfileId: q.doctorProfileId,
      patientId: q.patientId,
      ...status,
    };
    const [rows, total] = await Promise.all([
      this.prisma.waitlistEntry.findMany({
        where,
        include: INCLUDE,
        orderBy: parseSort(
          q.sort,
          { createdAt: 'createdAt', desiredFrom: 'desiredFrom' },
          [{ createdAt: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.waitlistEntry.count({ where }),
    ]);
    return toPage(
      rows.map((r) => this.toResponse(r)),
      total,
      q,
    );
  }

  async get(id: string): Promise<WaitlistResponseDto> {
    const e = await this.prisma.waitlistEntry.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!e) throw notFound('Waitlist entry', id);
    return this.toResponse(e);
  }

  /** Free slots of the clinic (and doctor) inside the wanted days, soonest first (max 50). */
  async matchingSlots(id: string): Promise<SlotResponseDto[]> {
    const e = await this.prisma.waitlistEntry.findUnique({ where: { id } });
    if (!e) throw notFound('Waitlist entry', id);
    if (this.effectiveStatus(e) !== WaitlistStatus.WAITING) return [];
    const now = this.clock.now();
    const from =
      dbToDate(e.desiredFrom) > this.clock.today()
        ? dbToDate(e.desiredFrom)
        : this.clock.today();
    const rows = await this.prisma.slot.findMany({
      where: {
        doctorClinic: {
          clinicId: e.clinicId,
          ...(e.doctorProfileId ? { doctorProfileId: e.doctorProfileId } : {}),
        },
        startsAt: {
          gte:
            this.clock.dayBounds(from).gte > now
              ? this.clock.dayBounds(from).gte
              : now,
          lt: this.clock.dayBounds(dbToDate(e.desiredTo)).lt,
        },
        OR: [
          { status: SlotStatus.OPEN },
          { status: SlotStatus.HELD, heldUntil: { lte: now } },
        ],
      },
      include: SLOT_INCLUDE,
      orderBy: { startsAt: 'asc' },
      take: 100,
    });
    return rows
      .filter((s) => isAvailable(s, now))
      .slice(0, 50)
      .map((s) => toSlotResponse(s, now, this.clock.tz));
  }

  /** Books the waitlisted patient into a slot inside the wanted days; the entry becomes BOOKED. */
  async book(
    id: string,
    dto: BookFromWaitlistDto,
    actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.waitlistEntry.findUnique({ where: { id } });
      if (!e) throw notFound('Waitlist entry', id);
      ensureVersion(e, dto.version);
      const status = this.effectiveStatus(e);
      if (status !== WaitlistStatus.WAITING)
        throw businessRule('INVALID_STATE', `The entry is ${status}`);
      const slot = await tx.slot.findUnique({
        where: { id: dto.slotId },
        include: { doctorClinic: true },
      });
      if (!slot) throw notFound('Slot', dto.slotId);
      const day = this.clock.dateOf(slot.startsAt);
      const fits =
        slot.doctorClinic.clinicId === e.clinicId &&
        (!e.doctorProfileId ||
          slot.doctorClinic.doctorProfileId === e.doctorProfileId) &&
        day >= dbToDate(e.desiredFrom) &&
        day <= dbToDate(e.desiredTo);
      if (!fits)
        throw businessRule(
          'SLOT_OUTSIDE_WAITLIST',
          'The slot is not in the clinic, doctor or days the patient asked for',
        );
      const a = await this.booking.book(
        tx,
        {
          slotId: dto.slotId,
          typeId: dto.typeId,
          patientId: e.patientId,
          patientName: e.patientName,
          patientPhone: e.patientPhone,
          source: dto.source ?? AppointmentSource.PHONE,
          notes: e.notes,
          overbook: dto.overbook,
        },
        actor,
      );
      ensureUpdated(
        (
          await tx.waitlistEntry.updateMany({
            where: { id, rowVersion: dto.version },
            data: {
              status: WaitlistStatus.BOOKED,
              appointmentId: a.id,
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'WAITLIST_BOOKED',
        resourceType: 'waitlist_entry',
        resourceId: id,
        patientId: e.patientId,
        outcome: 'SUCCESS',
        detail: { appointmentId: a.id },
      });
      return toAppointmentResponse(
        await tx.appointment.findUniqueOrThrow({
          where: { id: a.id },
          include: APPOINTMENT_INCLUDE,
        }),
        this.clock.tz,
      );
    });
  }

  async cancel(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<WaitlistResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.waitlistEntry.findUnique({ where: { id } });
      if (!e) throw notFound('Waitlist entry', id);
      ensureVersion(e, version);
      if (e.status !== WaitlistStatus.WAITING)
        throw businessRule('INVALID_STATE', `The entry is ${e.status}`);
      ensureUpdated(
        (
          await tx.waitlistEntry.updateMany({
            where: { id, rowVersion: version },
            data: {
              status: WaitlistStatus.CANCELLED,
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'WAITLIST_CANCELLED',
        resourceType: 'waitlist_entry',
        resourceId: id,
        patientId: e.patientId,
        outcome: 'SUCCESS',
      });
      return this.toResponse(
        await tx.waitlistEntry.findUniqueOrThrow({
          where: { id },
          include: INCLUDE,
        }),
      );
    });
  }

  // ---------------------------------------------------------------------------

  private assertWindow(from: string, to: string): void {
    assertDate(from, 'desiredFrom');
    assertDate(to, 'desiredTo');
    if (from < this.clock.today())
      throw businessRule('DATE_IN_PAST', 'desiredFrom is in the past');
    assertRange(from, to, MAX_WINDOW_DAYS);
  }

  private async insert(
    tx: Tx,
    d: {
      patientId: string;
      patientName: string;
      patientPhone?: string;
      clinicId: string;
      doctorProfileId: string | null;
      desiredFrom: string;
      desiredTo: string;
      notes?: string;
    },
    actor: Actor,
  ): Promise<Row> {
    const clinic = await tx.clinic.findUnique({ where: { id: d.clinicId } });
    if (!clinic) throw notFound('Clinic', d.clinicId);
    if (!clinic.active)
      throw businessRule('CLINIC_INACTIVE', 'The clinic is inactive');
    if (d.doctorProfileId) {
      const dc = await tx.doctorClinic.findUnique({
        where: {
          doctorProfileId_clinicId: {
            doctorProfileId: d.doctorProfileId,
            clinicId: d.clinicId,
          },
        },
        include: { doctorProfile: true },
      });
      if (!dc || !dc.active || !dc.doctorProfile.active)
        throw businessRule(
          'DOCTOR_NOT_IN_CLINIC',
          'This doctor does not actively serve this clinic',
        );
    }
    const open = await tx.waitlistEntry.findFirst({
      where: {
        patientId: d.patientId,
        clinicId: d.clinicId,
        doctorProfileId: d.doctorProfileId,
        status: WaitlistStatus.WAITING,
        desiredTo: { gte: dateToDb(this.clock.today()) },
      },
      select: { id: true },
    });
    if (open)
      throw conflict(
        'DUPLICATE',
        'The patient is already on the waitlist for this clinic and doctor',
        { waitlistEntryId: open.id },
      );
    if (d.desiredTo < d.desiredFrom)
      throw validationFailed('desiredTo must not be before desiredFrom');
    const e = await tx.waitlistEntry.create({
      data: {
        patientId: d.patientId,
        patientName: d.patientName,
        patientPhone: d.patientPhone ?? null,
        clinicId: d.clinicId,
        doctorProfileId: d.doctorProfileId,
        desiredFrom: dateToDb(d.desiredFrom),
        desiredTo: dateToDb(d.desiredTo),
        notes: d.notes ?? null,
        createdBy: actor.userId,
      },
      include: INCLUDE,
    });
    await writeAudit(tx, {
      ...auditActor(actor),
      action: 'WAITLIST_ADDED',
      resourceType: 'waitlist_entry',
      resourceId: e.id,
      patientId: d.patientId,
      outcome: 'SUCCESS',
      detail: {
        clinicId: d.clinicId,
        doctorProfileId: d.doctorProfileId,
        desiredFrom: d.desiredFrom,
        desiredTo: d.desiredTo,
      },
    });
    return e;
  }

  private effectiveStatus(e: {
    status: WaitlistStatus;
    desiredTo: Date;
  }): WaitlistStatus {
    return e.status === WaitlistStatus.WAITING &&
      dbToDate(e.desiredTo) < this.clock.today()
      ? WaitlistStatus.EXPIRED
      : e.status;
  }

  private toResponse(e: Row): WaitlistResponseDto {
    return {
      id: e.id,
      patientId: e.patientId,
      patientName: e.patientName,
      patientPhone: e.patientPhone,
      clinicId: e.clinicId,
      clinicNameAr: e.clinic.nameAr,
      doctorProfileId: e.doctorProfileId,
      doctorNameAr: e.doctorProfile?.displayNameAr ?? null,
      desiredFrom: dbToDate(e.desiredFrom),
      desiredTo: dbToDate(e.desiredTo),
      status: this.effectiveStatus(e),
      notes: e.notes,
      appointmentId: e.appointmentId,
      createdAt: iso(e.createdAt),
      version: e.rowVersion,
    };
  }
}
