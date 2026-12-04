import { localDate, localTime } from '../../common/utils/clock';
import { iso } from '../../common/utils/query';
import type { Prisma } from '../../generated/prisma/client';
import type { AppointmentResponseDto } from './dto/appointments.dto';

export const APPOINTMENT_INCLUDE = {
  clinic: { select: { nameAr: true } },
  doctorProfile: { select: { displayNameAr: true } },
  type: { select: { code: true, nameAr: true } },
  slot: { select: { endsAt: true } },
  queueEntries: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { queueNo: true, state: true },
  },
} as const;
export type AppointmentRow = Prisma.AppointmentGetPayload<{
  include: typeof APPOINTMENT_INCLUDE;
}>;

export const APPOINTMENT_WITH_EVENTS = {
  ...APPOINTMENT_INCLUDE,
  events: { orderBy: { at: 'asc' } },
} as const;
type WithEvents = Prisma.AppointmentGetPayload<{
  include: typeof APPOINTMENT_WITH_EVENTS;
}>;

export function toAppointmentResponse(
  a: AppointmentRow | WithEvents,
  tz: string,
): AppointmentResponseDto {
  const q = a.queueEntries[0];
  return {
    id: a.id,
    patientId: a.patientId,
    patientName: a.patientName,
    patientPhone: a.patientPhone,
    clinicId: a.clinicId,
    clinicNameAr: a.clinic.nameAr,
    doctorProfileId: a.doctorProfileId,
    doctorNameAr: a.doctorProfile.displayNameAr,
    typeId: a.typeId,
    typeCode: a.type.code,
    typeNameAr: a.type.nameAr,
    slotId: a.slotId,
    startsAt: iso(a.startsAt),
    endsAt: iso(a.slot.endsAt),
    localDate: localDate(a.startsAt, tz),
    localTime: localTime(a.startsAt, tz),
    status: a.status,
    overbooked: a.overbooked,
    source: a.source,
    bookedBy: a.bookedBy,
    bookedAt: iso(a.bookedAt),
    cancelReason: a.cancelReason,
    rescheduledFrom: a.rescheduledFrom,
    ivfCycleId: a.ivfCycleId,
    ivfStageId: a.ivfStageId,
    notes: a.notes,
    queueNo: q?.queueNo ?? null,
    queueState: q?.state ?? null,
    version: a.rowVersion,
    ...('events' in a
      ? {
          events: a.events.map((e) => ({
            event: e.event,
            at: iso(e.at),
            by: e.by,
            details: e.details,
          })),
        }
      : {}),
  };
}
