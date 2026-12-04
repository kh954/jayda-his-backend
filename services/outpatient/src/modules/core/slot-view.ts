import { localDate, localTime } from '../../common/utils/clock';
import { iso } from '../../common/utils/query';
import { type Prisma, SlotStatus } from '../../generated/prisma/client';
import type { SlotResponseDto } from '../schedules/dto/schedules.dto';
import { OCCUPYING } from './slot-engine.service';

/** What a slot read needs: its doctor clinic (doctor, clinic) and its occupying appointments. */
export const SLOT_INCLUDE = {
  doctorClinic: {
    include: {
      doctorProfile: {
        select: { id: true, displayNameAr: true, active: true },
      },
      clinic: { select: { id: true, nameAr: true, active: true } },
    },
  },
  _count: {
    select: { appointments: { where: { status: { in: OCCUPYING } } } },
  },
} as const;
export type SlotRow = Prisma.SlotGetPayload<{ include: typeof SLOT_INCLUDE }>;

/** HELD with an expired hold behaves as OPEN. */
export function effectiveStatus(
  s: { status: SlotStatus; heldUntil: Date | null },
  now: Date,
): SlotStatus {
  if (s.status === SlotStatus.HELD && (!s.heldUntil || s.heldUntil <= now))
    return SlotStatus.OPEN;
  return s.status;
}

/** Bookable now: in the future, free (or held by this user), and slot / doctor / clinic / assignment all active. */
export function isAvailable(s: SlotRow, now: Date, userId?: string): boolean {
  const status = effectiveStatus(s, now);
  const free =
    status === SlotStatus.OPEN ||
    (status === SlotStatus.HELD && !!userId && s.heldBy === userId);
  return (
    free &&
    s.startsAt > now &&
    s._count.appointments < s.capacity &&
    s.doctorClinic.active &&
    s.doctorClinic.doctorProfile.active &&
    s.doctorClinic.clinic.active
  );
}

export function toSlotResponse(
  s: SlotRow,
  now: Date,
  tz: string,
): SlotResponseDto {
  const status = effectiveStatus(s, now);
  return {
    id: s.id,
    doctorClinicId: s.doctorClinicId,
    doctorProfileId: s.doctorClinic.doctorProfile.id,
    doctorNameAr: s.doctorClinic.doctorProfile.displayNameAr,
    clinicId: s.doctorClinic.clinic.id,
    clinicNameAr: s.doctorClinic.clinic.nameAr,
    startsAt: iso(s.startsAt),
    endsAt: iso(s.endsAt),
    localDate: localDate(s.startsAt, tz),
    localTime: localTime(s.startsAt, tz),
    capacity: s.capacity,
    booked: s._count.appointments,
    status,
    available: isAvailable(s, now),
    heldBy: status === SlotStatus.HELD ? s.heldBy : null,
    heldUntil: status === SlotStatus.HELD ? iso(s.heldUntil) : null,
    blockReason: s.blockReason,
    version: s.rowVersion,
  };
}
