import { Injectable } from '@nestjs/common';
import {
  businessRule,
  conflict,
  forbidden,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import {
  type Tx,
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import { PERM } from '../../common/permissions';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  type Appointment,
  AppointmentEventType,
  type AppointmentSource,
  AppointmentStatus,
  SlotStatus,
} from '../../generated/prisma/client';
import { HospitalClock } from './hospital-clock.service';
import { OCCUPYING, SlotEngine } from './slot-engine.service';
import { effectiveStatus } from './slot-view';

/** Statuses during which the patient is expected at a time (used to refuse overlapping bookings). */
export const ACTIVE_FOR_PATIENT: AppointmentStatus[] = [
  AppointmentStatus.BOOKED,
  AppointmentStatus.ARRIVED,
  AppointmentStatus.IN_CONSULTATION,
];

export interface BookingInput {
  slotId: string;
  typeId: string;
  patientId: string;
  patientName: string;
  patientPhone?: string | null;
  source: AppointmentSource;
  notes?: string | null;
  overbook?: boolean;
  ivfCycleId?: string | null;
  ivfStageId?: string | null;
  rescheduledFrom?: string | null;
}

/**
 * The one booking path (new booking, reschedule, booking from the waitlist), inside the caller's transaction.
 * Double booking is prevented by locking the slot row (SELECT ... FOR UPDATE) before counting.
 */
@Injectable()
export class BookingService {
  constructor(
    private readonly clock: HospitalClock,
    private readonly engine: SlotEngine,
  ) {}

  async book(tx: Tx, input: BookingInput, actor: Actor): Promise<Appointment> {
    if (input.ivfStageId && !input.ivfCycleId)
      throw validationFailed('ivfStageId needs ivfCycleId');
    await tx.$queryRaw`SELECT id FROM slot WHERE id = ${input.slotId}::uuid FOR UPDATE`;
    const slot = await tx.slot.findUnique({
      where: { id: input.slotId },
      include: {
        doctorClinic: { include: { doctorProfile: true, clinic: true } },
        scheduleTemplate: true,
      },
    });
    if (!slot) throw notFound('Slot', input.slotId);
    const now = this.clock.now();
    if (slot.startsAt <= now)
      throw businessRule('SLOT_IN_PAST', 'The slot has already started');
    const dc = slot.doctorClinic;
    if (
      slot.status === SlotStatus.BLOCKED ||
      !dc.active ||
      !dc.doctorProfile.active ||
      !dc.clinic.active
    ) {
      throw businessRule(
        'SLOT_UNAVAILABLE',
        'The slot is closed (blocked, or the doctor or clinic is inactive)',
      );
    }
    if (
      effectiveStatus(slot, now) === SlotStatus.HELD &&
      slot.heldBy !== actor.userId
    ) {
      throw conflict('SLOT_HELD', 'Another user is holding this slot', {
        heldUntil: slot.heldUntil?.toISOString(),
      });
    }

    const type = await tx.appointmentType.findUnique({
      where: { id: input.typeId },
    });
    if (!type) throw notFound('Appointment type', input.typeId);
    if (!type.active)
      throw businessRule('TYPE_INACTIVE', 'This appointment type is retired');

    const clash = await tx.appointment.findFirst({
      where: {
        patientId: input.patientId,
        status: { in: ACTIVE_FOR_PATIENT },
        slot: { startsAt: { lt: slot.endsAt }, endsAt: { gt: slot.startsAt } },
      },
      select: { id: true, startsAt: true, clinicId: true },
    });
    if (clash) {
      throw conflict(
        'PATIENT_TIME_CONFLICT',
        'The patient already has an appointment at that time',
        {
          appointmentId: clash.id,
          startsAt: clash.startsAt.toISOString(),
        },
      );
    }

    const used = await tx.appointment.count({
      where: { slotId: slot.id, status: { in: OCCUPYING } },
    });
    let overbooked = false;
    if (used >= slot.capacity) {
      if (!input.overbook)
        throw conflict(
          'SLOT_FULL',
          'The slot is already booked. A permitted user can overbook with "overbook": true',
        );
      if (!actor.permissions.includes(PERM.appointmentOverbook)) {
        throw forbidden('Overbooking needs a separate permission', {
          missing: [PERM.appointmentOverbook],
        });
      }
      const limit = slot.scheduleTemplate?.maxOverbook ?? 0;
      const day = this.clock.dayBounds(this.clock.dateOf(slot.startsAt));
      const already = slot.scheduleTemplateId
        ? await tx.appointment.count({
            where: {
              overbooked: true,
              status: { in: OCCUPYING },
              slot: {
                scheduleTemplateId: slot.scheduleTemplateId,
                startsAt: day,
              },
            },
          })
        : 0;
      if (already >= limit) {
        throw businessRule(
          'OVERBOOK_LIMIT_REACHED',
          `This session allows ${limit} extra patient(s) and has ${already}`,
          { limit, already },
        );
      }
      overbooked = true;
    }

    const appointment = await tx.appointment.create({
      data: {
        patientId: input.patientId,
        patientName: input.patientName,
        patientPhone: input.patientPhone ?? null,
        clinicId: dc.clinicId,
        doctorProfileId: dc.doctorProfileId,
        typeId: type.id,
        slotId: slot.id,
        startsAt: slot.startsAt,
        overbooked,
        bookedBy: actor.userId,
        source: input.source,
        notes: input.notes ?? null,
        rescheduledFrom: input.rescheduledFrom ?? null,
        ivfCycleId: input.ivfCycleId ?? null,
        ivfStageId: input.ivfStageId ?? null,
      },
    });
    if (slot.heldBy)
      await tx.slot.update({
        where: { id: slot.id },
        data: { heldBy: null, heldUntil: null, status: SlotStatus.OPEN },
      });
    await this.engine.recount(tx, slot.id);
    await tx.appointmentEvent.create({
      data: {
        appointmentId: appointment.id,
        event: AppointmentEventType.BOOKED,
        by: actor.userId,
        details: {
          slotId: slot.id,
          source: input.source,
          overbooked,
          rescheduledFrom: input.rescheduledFrom ?? null,
        },
      },
    });
    await writeAudit(tx, {
      ...auditActor(actor),
      action: 'APPOINTMENT_BOOKED',
      resourceType: 'appointment',
      resourceId: appointment.id,
      patientId: input.patientId,
      outcome: 'SUCCESS',
      detail: { slotId: slot.id, overbooked, source: input.source },
    });
    if (!input.rescheduledFrom) {
      await writeOutbox(tx, {
        aggregateType: 'appointment',
        aggregateId: appointment.id,
        eventType: 'AppointmentBooked',
        payload: appointmentPayload(appointment),
      });
    }
    return appointment;
  }

  /** Next queue number of the doctor for that local day (serialised with an advisory lock). */
  async nextQueueNo(
    tx: Tx,
    doctorProfileId: string,
    queueDate: Date,
  ): Promise<number> {
    const key = `${doctorProfileId}:${queueDate.toISOString().slice(0, 10)}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const last = await tx.queueEntry.findFirst({
      where: { doctorProfileId, queueDate },
      orderBy: { queueNo: 'desc' },
      select: { queueNo: true },
    });
    return (last?.queueNo ?? 0) + 1;
  }
}

/** The event payload of an appointment (no patient name or phone: other services own the patient). */
export function appointmentPayload(
  a: Appointment,
  extra: Record<string, unknown> = {},
) {
  return {
    appointmentId: a.id,
    patientId: a.patientId,
    clinicId: a.clinicId,
    doctorProfileId: a.doctorProfileId,
    typeId: a.typeId,
    startsAt: a.startsAt.toISOString(),
    status: a.status,
    source: a.source,
    ivfCycleId: a.ivfCycleId,
    ivfStageId: a.ivfStageId,
    occurredAt: new Date().toISOString(),
    ...extra,
  };
}
