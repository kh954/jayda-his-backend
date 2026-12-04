import { Injectable } from '@nestjs/common';
import { businessRule } from '../../common/errors/app.exception';
import type { Tx } from '../../common/events/transaction-helpers';
import {
  dateToDb,
  dbToDate,
  dbToTime,
  eachDate,
  minutesOf,
  timeOf,
  weekdayOf,
} from '../../common/utils/clock';
import {
  AppointmentStatus,
  type Prisma,
  SlotStatus,
} from '../../generated/prisma/client';
import { HospitalClock } from './hospital-clock.service';

/** Statuses that occupy a place in a slot (a cancelled appointment frees it). */
export const OCCUPYING: AppointmentStatus[] = [
  AppointmentStatus.BOOKED,
  AppointmentStatus.ARRIVED,
  AppointmentStatus.IN_CONSULTATION,
  AppointmentStatus.COMPLETED,
  AppointmentStatus.NO_SHOW,
];

/** blockReason written when the schedule (not a person) closed the slot. Only these are reopened automatically. */
export const SCHEDULE_BLOCK = 'SCHEDULE';

const BLOCKING_KINDS = ['LEAVE', 'HOLIDAY', 'CLOSURE'] as const;

export interface ReconcileResult {
  created: number;
  reopened: number;
  blocked: number;
  /** Booked appointments whose slot is no longer in the schedule (to move or cancel). */
  conflicts: { appointmentId: string; startsAt: string; patientName: string }[];
}

interface Wanted {
  endsAt: Date;
  templateId: string | null;
}

@Injectable()
export class SlotEngine {
  constructor(private readonly clock: HospitalClock) {}

  /**
   * Makes the slots of the given doctor clinics (default: all) match the schedule for the local dates from..to:
   * creates missing slots, blocks slots the schedule no longer has (when nobody is booked), reopens slots the
   * schedule blocked earlier, and reports booked appointments left outside the schedule. Past slots are never touched.
   */
  async reconcile(
    tx: Tx,
    from: string,
    to: string,
    doctorClinicIds?: string[],
  ): Promise<ReconcileResult> {
    const result: ReconcileResult = {
      created: 0,
      reopened: 0,
      blocked: 0,
      conflicts: [],
    };
    const dcs = await tx.doctorClinic.findMany({
      where: doctorClinicIds ? { id: { in: doctorClinicIds } } : {},
      include: {
        doctorProfile: { select: { active: true } },
        clinic: { select: { active: true } },
      },
    });
    if (dcs.length === 0) return result;
    const dcIds = dcs.map((d) => d.id);
    const fromDb = dateToDb(from);
    const toDb = dateToDb(to);

    const templates = await tx.scheduleTemplate.findMany({
      where: {
        doctorClinicId: { in: dcIds },
        validFrom: { lte: toDb },
        OR: [{ validTo: null }, { validTo: { gte: fromDb } }],
      },
    });
    const exceptions = await tx.scheduleException.findMany({
      where: {
        active: true,
        dateFrom: { lte: toDb },
        dateTo: { gte: fromDb },
        OR: [
          { doctorProfileId: null },
          { doctorProfileId: { in: dcs.map((d) => d.doctorProfileId) } },
        ],
      },
    });
    const range = {
      gte: this.clock.dayBounds(from).gte,
      lt: this.clock.dayBounds(to).lt,
    };
    const existing = await tx.slot.findMany({
      where: { doctorClinicId: { in: dcIds }, startsAt: range },
      include: {
        appointments: {
          where: { status: { in: OCCUPYING } },
          select: { id: true, startsAt: true, patientName: true },
        },
      },
    });
    const now = this.clock.now();

    for (const dc of dcs) {
      const enabled = dc.active && dc.doctorProfile.active && dc.clinic.active;
      const wanted = new Map<number, Wanted>();
      if (enabled) {
        for (const date of eachDate(from, to)) {
          const covers = (e: { dateFrom: Date; dateTo: Date }) =>
            dbToDate(e.dateFrom) <= date && date <= dbToDate(e.dateTo);
          const blocked = exceptions.some(
            (e) =>
              (BLOCKING_KINDS as readonly string[]).includes(e.kind) &&
              (e.doctorProfileId === null ||
                e.doctorProfileId === dc.doctorProfileId) &&
              covers(e),
          );
          if (blocked) continue;
          const weekday = weekdayOf(date);
          for (const t of templates) {
            if (t.doctorClinicId !== dc.id || t.weekday !== weekday) continue;
            if (
              dbToDate(t.validFrom) > date ||
              (t.validTo && dbToDate(t.validTo) < date)
            )
              continue;
            this.addSession(
              wanted,
              date,
              dbToTime(t.startTime),
              dbToTime(t.endTime),
              t.slotMinutes,
              t.id,
            );
          }
          for (const e of exceptions) {
            if (
              e.kind !== 'EXTRA_SESSION' ||
              e.doctorClinicId !== dc.id ||
              !covers(e) ||
              !e.startTime ||
              !e.endTime
            )
              continue;
            this.addSession(
              wanted,
              date,
              dbToTime(e.startTime),
              dbToTime(e.endTime),
              dc.consultationMinutes,
              null,
            );
          }
        }
      }

      const mine = existing.filter((s) => s.doctorClinicId === dc.id);
      const have = new Map(mine.map((s) => [s.startsAt.getTime(), s]));

      const toCreate: Prisma.SlotCreateManyInput[] = [];
      for (const [start, w] of wanted) {
        if (start <= now.getTime() || have.has(start)) continue;
        toCreate.push({
          doctorClinicId: dc.id,
          scheduleTemplateId: w.templateId,
          startsAt: new Date(start),
          endsAt: w.endsAt,
        });
      }
      if (toCreate.length) {
        const res = await tx.slot.createMany({
          data: toCreate,
          skipDuplicates: true,
        });
        result.created += res.count;
      }

      for (const s of mine) {
        if (s.startsAt <= now) continue;
        const w = wanted.get(s.startsAt.getTime());
        const used = s.appointments.length;
        if (w) {
          if (
            s.status === SlotStatus.BLOCKED &&
            s.blockReason === SCHEDULE_BLOCK
          ) {
            await tx.slot.update({
              where: { id: s.id },
              data: {
                status:
                  used >= s.capacity ? SlotStatus.BOOKED : SlotStatus.OPEN,
                blockReason: null,
                scheduleTemplateId: w.templateId,
                rowVersion: { increment: 1 },
              },
            });
            result.reopened++;
          }
        } else if (used === 0) {
          if (s.status !== SlotStatus.BLOCKED) {
            await tx.slot.update({
              where: { id: s.id },
              data: {
                status: SlotStatus.BLOCKED,
                blockReason: SCHEDULE_BLOCK,
                heldBy: null,
                heldUntil: null,
                rowVersion: { increment: 1 },
              },
            });
            result.blocked++;
          }
        } else {
          for (const a of s.appointments) {
            result.conflicts.push({
              appointmentId: a.id,
              startsAt: a.startsAt.toISOString(),
              patientName: a.patientName,
            });
          }
        }
      }
    }
    return result;
  }

  /** Re-derives a slot's status from its appointments and hold (a manual or schedule block stays). */
  async recount(tx: Tx, slotId: string): Promise<void> {
    const slot = await tx.slot.findUniqueOrThrow({ where: { id: slotId } });
    if (slot.status === SlotStatus.BLOCKED) return;
    const used = await tx.appointment.count({
      where: { slotId, status: { in: OCCUPYING } },
    });
    const holdActive =
      slot.heldUntil !== null && slot.heldUntil > this.clock.now();
    const status =
      used >= slot.capacity
        ? SlotStatus.BOOKED
        : holdActive
          ? SlotStatus.HELD
          : SlotStatus.OPEN;
    if (status !== slot.status) {
      await tx.slot.update({
        where: { id: slotId },
        data: { status, rowVersion: { increment: 1 } },
      });
    }
  }

  /**
   * Refuses (422 HAS_FUTURE_APPOINTMENTS) when booked appointments exist after now for the scope,
   * listing them so reception can move or cancel them first (plan, Module 8: removing a doctor).
   */
  async assertNoFutureBookings(
    tx: Tx,
    where: Prisma.AppointmentWhereInput,
    what: string,
  ): Promise<void> {
    const rows = await tx.appointment.findMany({
      where: {
        ...where,
        status: AppointmentStatus.BOOKED,
        startsAt: { gt: this.clock.now() },
      },
      select: { id: true, startsAt: true },
      orderBy: { startsAt: 'asc' },
      take: 50,
    });
    if (rows.length) {
      const total = await tx.appointment.count({
        where: {
          ...where,
          status: AppointmentStatus.BOOKED,
          startsAt: { gt: this.clock.now() },
        },
      });
      throw businessRule(
        'HAS_FUTURE_APPOINTMENTS',
        `${what} has ${total} future booked appointment(s). Move or cancel them first`,
        {
          total,
          appointments: rows.map((r) => ({
            id: r.id,
            startsAt: r.startsAt.toISOString(),
          })),
        },
      );
    }
  }

  /** The default generation window: today .. today + SLOT_HORIZON_WEEKS. */
  horizon(weeks: number): { from: string; to: string } {
    const from = this.clock.today();
    const [y, m, d] = from.split('-').map(Number);
    const to = new Date(Date.UTC(y, m - 1, d + weeks * 7))
      .toISOString()
      .slice(0, 10);
    return { from, to };
  }

  private addSession(
    wanted: Map<number, Wanted>,
    date: string,
    start: string,
    end: string,
    minutes: number,
    templateId: string | null,
  ): void {
    for (
      let t = minutesOf(start);
      t + minutes <= minutesOf(end);
      t += minutes
    ) {
      const startsAt = this.clock.toUtc(date, timeOf(t));
      const endsAt = this.clock.toUtc(date, timeOf(t + minutes));
      if (endsAt <= startsAt) continue; // the hour skipped by a daylight-saving change
      wanted.set(startsAt.getTime(), { endsAt, templateId });
    }
  }
}
