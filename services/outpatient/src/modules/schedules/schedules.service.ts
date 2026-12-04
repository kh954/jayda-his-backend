import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
  assertRange,
  dateToDb,
  dbToDate,
  dbToTime,
  eachDate,
  minutesOf,
  timeToDb,
  weekdayOf,
} from '../../common/utils/clock';
import {
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import type { EnvVars } from '../../config/env.validation';
import {
  type Prisma,
  ScheduleExceptionKind,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { assertDate, HospitalClock } from '../core/hospital-clock.service';
import { type ReconcileResult, SlotEngine } from '../core/slot-engine.service';
import {
  CreateScheduleExceptionDto,
  CreateScheduleTemplateDto,
  ScheduleExceptionQueryDto,
  ScheduleExceptionResponseDto,
  ScheduleTemplateQueryDto,
  ScheduleTemplateResponseDto,
  UpdateScheduleTemplateDto,
} from './dto/schedules.dto';

const TEMPLATE_INCLUDE = {
  doctorClinic: { select: { doctorProfileId: true, clinicId: true } },
} as const;
type TemplateRow = Prisma.ScheduleTemplateGetPayload<{
  include: typeof TEMPLATE_INCLUDE;
}>;
type ExceptionRow = Prisma.ScheduleExceptionGetPayload<object>;

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
  aStart < bEnd && bStart < aEnd;
const FAR_FUTURE = '9999-12-31';
const MAX_EXCEPTION_DAYS = 365;

function toTemplate(
  t: TemplateRow,
  slots?: ReconcileResult,
): ScheduleTemplateResponseDto {
  return {
    id: t.id,
    doctorClinicId: t.doctorClinicId,
    doctorProfileId: t.doctorClinic.doctorProfileId,
    clinicId: t.doctorClinic.clinicId,
    weekday: t.weekday,
    startTime: dbToTime(t.startTime),
    endTime: dbToTime(t.endTime),
    slotMinutes: t.slotMinutes,
    maxOverbook: t.maxOverbook,
    validFrom: dbToDate(t.validFrom),
    validTo: t.validTo ? dbToDate(t.validTo) : null,
    createdAt: iso(t.createdAt),
    version: t.rowVersion,
    ...(slots ? { slots } : {}),
  };
}

function toException(
  e: ExceptionRow,
  slots?: ReconcileResult,
): ScheduleExceptionResponseDto {
  return {
    id: e.id,
    kind: e.kind,
    doctorProfileId: e.doctorProfileId,
    dateFrom: dbToDate(e.dateFrom),
    dateTo: dbToDate(e.dateTo),
    reason: e.reason,
    doctorClinicId: e.doctorClinicId,
    startTime: e.startTime ? dbToTime(e.startTime) : null,
    endTime: e.endTime ? dbToTime(e.endTime) : null,
    active: e.active,
    createdAt: iso(e.createdAt),
    version: e.rowVersion,
    ...(slots ? { slots } : {}),
  };
}

/** Weekly sessions and exceptions (leave, holiday, closure, extra session). Every change re-syncs the slots. */
@Injectable()
export class SchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly engine: SlotEngine,
    private readonly clock: HospitalClock,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  // ---------------- weekly sessions ----------------

  async createTemplate(
    doctorClinicId: string,
    dto: CreateScheduleTemplateDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<ScheduleTemplateResponseDto> {
    assertDate(dto.validFrom, 'validFrom');
    if (dto.validTo) {
      assertDate(dto.validTo, 'validTo');
      if (dto.validTo < dto.validFrom)
        throw validationFailed('validTo must not be before validFrom');
    }
    if (minutesOf(dto.endTime) <= minutesOf(dto.startTime))
      throw validationFailed('endTime must be after startTime');

    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: `POST /doctor-clinics/${doctorClinicId}/schedule-templates`,
        request: dto,
      },
      async (tx) => {
        const dc = await tx.doctorClinic.findUnique({
          where: { id: doctorClinicId },
          include: { doctorProfile: true, clinic: true },
        });
        if (!dc) throw notFound('Doctor clinic', doctorClinicId);
        if (!dc.active || !dc.doctorProfile.active || !dc.clinic.active) {
          throw businessRule(
            'INVALID_STATE',
            'The doctor, the clinic and the assignment must all be active',
          );
        }
        const slotMinutes = dto.slotMinutes ?? dc.consultationMinutes;
        if (minutesOf(dto.endTime) - minutesOf(dto.startTime) < slotMinutes) {
          throw businessRule(
            'SESSION_TOO_SHORT',
            `The session is shorter than one slot (${slotMinutes} minutes)`,
          );
        }
        await this.assertNoTemplateOverlap(
          tx,
          dc.doctorProfileId,
          dto.weekday,
          dto.startTime,
          dto.endTime,
          dto.validFrom,
          dto.validTo ?? FAR_FUTURE,
        );

        const t = await tx.scheduleTemplate.create({
          data: {
            doctorClinicId,
            weekday: dto.weekday,
            startTime: timeToDb(dto.startTime),
            endTime: timeToDb(dto.endTime),
            slotMinutes,
            maxOverbook: dto.maxOverbook ?? 0,
            validFrom: dateToDb(dto.validFrom),
            validTo: dto.validTo ? dateToDb(dto.validTo) : null,
          },
          include: TEMPLATE_INCLUDE,
        });
        const slots = await this.resync(
          tx,
          [doctorClinicId],
          dto.validFrom,
          dto.validTo ?? FAR_FUTURE,
        );
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'SCHEDULE_TEMPLATE_CREATED',
          resourceType: 'schedule_template',
          resourceId: t.id,
          outcome: 'SUCCESS',
          detail: {
            doctorClinicId,
            weekday: dto.weekday,
            startTime: dto.startTime,
            endTime: dto.endTime,
            slotsCreated: slots.created,
          },
        });
        return toTemplate(t, slots);
      },
    );
  }

  async listTemplates(
    q: ScheduleTemplateQueryDto,
  ): Promise<PageDto<ScheduleTemplateResponseDto>> {
    if (q.activeOn) assertDate(q.activeOn, 'activeOn');
    const on = q.activeOn ? dateToDb(q.activeOn) : undefined;
    const where: Prisma.ScheduleTemplateWhereInput = {
      doctorClinicId: q.doctorClinicId,
      doctorClinic: {
        doctorProfileId: q.doctorProfileId,
        clinicId: q.clinicId,
      },
      ...(on
        ? {
            validFrom: { lte: on },
            OR: [{ validTo: null }, { validTo: { gte: on } }],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.scheduleTemplate.findMany({
        where,
        include: TEMPLATE_INCLUDE,
        orderBy: parseSort(
          q.sort,
          {
            weekday: 'weekday',
            startTime: 'startTime',
            validFrom: 'validFrom',
          },
          [{ weekday: 'asc' }, { startTime: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.scheduleTemplate.count({ where }),
    ]);
    return toPage(
      rows.map((r) => toTemplate(r)),
      total,
      q,
    );
  }

  async getTemplate(id: string): Promise<ScheduleTemplateResponseDto> {
    const t = await this.prisma.scheduleTemplate.findUnique({
      where: { id },
      include: TEMPLATE_INCLUDE,
    });
    if (!t) throw notFound('Schedule template', id);
    return toTemplate(t);
  }

  /** Sessions are not edited in place: end one (validTo) and add a new one. maxOverbook can change. */
  async updateTemplate(
    id: string,
    dto: UpdateScheduleTemplateDto,
    actor: Actor,
  ): Promise<ScheduleTemplateResponseDto> {
    if (dto.validTo === undefined && dto.maxOverbook === undefined)
      throw businessRule('NOTHING_TO_UPDATE', 'Send validTo or maxOverbook');
    if (dto.validTo) assertDate(dto.validTo, 'validTo');
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.scheduleTemplate.findUnique({
        where: { id },
        include: TEMPLATE_INCLUDE,
      });
      if (!cur) throw notFound('Schedule template', id);
      ensureVersion(cur, dto.version);
      const validFrom = dbToDate(cur.validFrom);
      if (dto.validTo && dto.validTo < validFrom)
        throw validationFailed('validTo must not be before validFrom');
      if (dto.validTo === null) {
        // re-opening the end: the extended period must not collide with another session
        await this.assertNoTemplateOverlap(
          tx,
          cur.doctorClinic.doctorProfileId,
          cur.weekday,
          dbToTime(cur.startTime),
          dbToTime(cur.endTime),
          validFrom,
          FAR_FUTURE,
          id,
        );
      } else if (
        dto.validTo &&
        cur.validTo &&
        dto.validTo > dbToDate(cur.validTo)
      ) {
        await this.assertNoTemplateOverlap(
          tx,
          cur.doctorClinic.doctorProfileId,
          cur.weekday,
          dbToTime(cur.startTime),
          dbToTime(cur.endTime),
          validFrom,
          dto.validTo,
          id,
        );
      }
      const data: Prisma.ScheduleTemplateUpdateManyMutationInput = {
        rowVersion: { increment: 1 },
      };
      if (dto.validTo !== undefined)
        data.validTo = dto.validTo === null ? null : dateToDb(dto.validTo);
      if (dto.maxOverbook !== undefined) data.maxOverbook = dto.maxOverbook;
      ensureUpdated(
        (
          await tx.scheduleTemplate.updateMany({
            where: { id, rowVersion: dto.version },
            data,
          })
        ).count,
      );
      const slots = await this.resync(
        tx,
        [cur.doctorClinicId],
        validFrom,
        FAR_FUTURE,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'SCHEDULE_TEMPLATE_UPDATED',
        resourceType: 'schedule_template',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: {
          validTo: dto.validTo,
          maxOverbook: dto.maxOverbook,
          slotsBlocked: slots.blocked,
        },
      });
      return toTemplate(
        await tx.scheduleTemplate.findUniqueOrThrow({
          where: { id },
          include: TEMPLATE_INCLUDE,
        }),
        slots,
      );
    });
  }

  // ---------------- exceptions ----------------

  /**
   * LEAVE / HOLIDAY / CLOSURE close the free slots in the range; EXTRA_SESSION adds slots.
   * Booked appointments inside a closed range are returned in slots.conflicts so reception can move them.
   */
  async createException(
    dto: CreateScheduleExceptionDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<ScheduleExceptionResponseDto> {
    assertDate(dto.dateFrom, 'dateFrom');
    assertDate(dto.dateTo, 'dateTo');
    assertRange(dto.dateFrom, dto.dateTo, MAX_EXCEPTION_DAYS);
    if (dto.dateTo < this.clock.today())
      throw businessRule('DATE_IN_PAST', 'The exception ends in the past');
    const extra = dto.kind === ScheduleExceptionKind.EXTRA_SESSION;
    if (extra) {
      if (!dto.doctorClinicId || !dto.startTime || !dto.endTime)
        throw validationFailed(
          'EXTRA_SESSION needs doctorClinicId, startTime and endTime',
        );
      if (minutesOf(dto.endTime) <= minutesOf(dto.startTime))
        throw validationFailed('endTime must be after startTime');
    } else if (dto.doctorClinicId || dto.startTime || dto.endTime) {
      throw validationFailed(
        `${dto.kind} covers whole days: send no doctorClinicId, startTime or endTime`,
      );
    }
    if (dto.kind === ScheduleExceptionKind.LEAVE && !dto.doctorProfileId)
      throw validationFailed('LEAVE needs doctorProfileId');

    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /schedule-exceptions',
        request: dto,
      },
      async (tx) => {
        let doctorProfileId = dto.doctorProfileId ?? null;
        let dcIds: string[] | undefined;
        if (extra) {
          const dc = await tx.doctorClinic.findUnique({
            where: { id: dto.doctorClinicId as string },
            include: { doctorProfile: true, clinic: true },
          });
          if (!dc)
            throw notFound('Doctor clinic', dto.doctorClinicId as string);
          if (doctorProfileId && doctorProfileId !== dc.doctorProfileId)
            throw validationFailed(
              'doctorProfileId does not match doctorClinicId',
            );
          if (!dc.active || !dc.doctorProfile.active || !dc.clinic.active)
            throw businessRule(
              'INVALID_STATE',
              'The doctor, the clinic and the assignment must all be active',
            );
          if (
            minutesOf(dto.endTime as string) -
              minutesOf(dto.startTime as string) <
            dc.consultationMinutes
          ) {
            throw businessRule(
              'SESSION_TOO_SHORT',
              `The session is shorter than one consultation (${dc.consultationMinutes} minutes)`,
            );
          }
          doctorProfileId = dc.doctorProfileId;
          await this.assertExtraSessionFree(
            tx,
            doctorProfileId,
            dto.dateFrom,
            dto.dateTo,
            dto.startTime as string,
            dto.endTime as string,
          );
          dcIds = [dc.id];
        } else if (doctorProfileId) {
          const d = await tx.doctorProfile.findUnique({
            where: { id: doctorProfileId },
            include: { doctorClinics: { select: { id: true } } },
          });
          if (!d) throw notFound('Doctor profile', doctorProfileId);
          dcIds = d.doctorClinics.map((x) => x.id);
        }
        const e = await tx.scheduleException.create({
          data: {
            kind: dto.kind,
            doctorProfileId,
            dateFrom: dateToDb(dto.dateFrom),
            dateTo: dateToDb(dto.dateTo),
            reason: dto.reason,
            doctorClinicId: dto.doctorClinicId ?? null,
            startTime: dto.startTime ? timeToDb(dto.startTime) : null,
            endTime: dto.endTime ? timeToDb(dto.endTime) : null,
            createdBy: actor.userId,
          },
        });
        const slots =
          dcIds && dcIds.length === 0
            ? { created: 0, reopened: 0, blocked: 0, conflicts: [] }
            : await this.resync(tx, dcIds, dto.dateFrom, dto.dateTo);
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'SCHEDULE_EXCEPTION_CREATED',
          resourceType: 'schedule_exception',
          resourceId: e.id,
          outcome: 'SUCCESS',
          detail: {
            kind: dto.kind,
            doctorProfileId,
            dateFrom: dto.dateFrom,
            dateTo: dto.dateTo,
            blocked: slots.blocked,
            conflicts: slots.conflicts.length,
          },
        });
        return toException(e, slots);
      },
    );
  }

  async listExceptions(
    q: ScheduleExceptionQueryDto,
  ): Promise<PageDto<ScheduleExceptionResponseDto>> {
    for (const [k, v] of [
      ['from', q.from],
      ['to', q.to],
    ] as const)
      if (v) assertDate(v, k);
    const where: Prisma.ScheduleExceptionWhereInput = {
      kind: q.kind,
      active: q.active,
      ...(q.doctorProfileId
        ? {
            OR: [
              { doctorProfileId: q.doctorProfileId },
              { doctorProfileId: null },
            ],
          }
        : {}),
      ...(q.from ? { dateTo: { gte: dateToDb(q.from) } } : {}),
      ...(q.to ? { dateFrom: { lte: dateToDb(q.to) } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.scheduleException.findMany({
        where,
        orderBy: parseSort(
          q.sort,
          { dateFrom: 'dateFrom', createdAt: 'createdAt' },
          [{ dateFrom: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.scheduleException.count({ where }),
    ]);
    return toPage(
      rows.map((r) => toException(r)),
      total,
      q,
    );
  }

  async getException(id: string): Promise<ScheduleExceptionResponseDto> {
    const e = await this.prisma.scheduleException.findUnique({ where: { id } });
    if (!e) throw notFound('Schedule exception', id);
    return toException(e);
  }

  /** Cancelling a leave reopens the slots it closed; cancelling an extra session closes its free slots. */
  async cancelException(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<ScheduleExceptionResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.scheduleException.findUnique({ where: { id } });
      if (!e) throw notFound('Schedule exception', id);
      ensureVersion(e, version);
      if (!e.active)
        throw businessRule(
          'INVALID_STATE',
          'The exception is already cancelled',
        );
      ensureUpdated(
        (
          await tx.scheduleException.updateMany({
            where: { id, rowVersion: version },
            data: { active: false, rowVersion: { increment: 1 } },
          })
        ).count,
      );
      let dcIds: string[] | undefined;
      if (e.doctorClinicId) dcIds = [e.doctorClinicId];
      else if (e.doctorProfileId)
        dcIds = (
          await tx.doctorClinic.findMany({
            where: { doctorProfileId: e.doctorProfileId },
            select: { id: true },
          })
        ).map((d) => d.id);
      const slots =
        dcIds && dcIds.length === 0
          ? { created: 0, reopened: 0, blocked: 0, conflicts: [] }
          : await this.resync(
              tx,
              dcIds,
              dbToDate(e.dateFrom),
              dbToDate(e.dateTo),
            );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'SCHEDULE_EXCEPTION_CANCELLED',
        resourceType: 'schedule_exception',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toException(
        await tx.scheduleException.findUniqueOrThrow({ where: { id } }),
        slots,
      );
    });
  }

  // ---------------- helpers ----------------

  /** Reconciles the slots of the doctor clinics for the part of [from, to] between today and the horizon. */
  private async resync(
    tx: Tx,
    dcIds: string[] | undefined,
    from: string,
    to: string,
  ): Promise<ReconcileResult> {
    const h = this.engine.horizon(
      this.config.get('SLOT_HORIZON_WEEKS', { infer: true }),
    );
    const start = from > h.from ? from : h.from;
    const end = to < h.to ? to : h.to;
    if (start > end)
      return { created: 0, reopened: 0, blocked: 0, conflicts: [] };
    return this.engine.reconcile(tx, start, end, dcIds);
  }

  /** A doctor cannot be in two sessions at once, in any clinic (409 SCHEDULE_OVERLAP). */
  private async assertNoTemplateOverlap(
    tx: Tx,
    doctorProfileId: string,
    weekday: number,
    start: string,
    end: string,
    validFrom: string,
    validTo: string,
    exceptId?: string,
  ): Promise<void> {
    const others = await tx.scheduleTemplate.findMany({
      where: {
        weekday,
        doctorClinic: { doctorProfileId },
        ...(exceptId ? { id: { not: exceptId } } : {}),
        validFrom: { lte: dateToDb(validTo) },
        OR: [{ validTo: null }, { validTo: { gte: dateToDb(validFrom) } }],
      },
    });
    const clash = others.find((o) =>
      overlaps(
        minutesOf(start),
        minutesOf(end),
        minutesOf(dbToTime(o.startTime)),
        minutesOf(dbToTime(o.endTime)),
      ),
    );
    if (clash) {
      throw conflict(
        'SCHEDULE_OVERLAP',
        'The doctor already has a session at that time',
        {
          templateId: clash.id,
          startTime: dbToTime(clash.startTime),
          endTime: dbToTime(clash.endTime),
        },
      );
    }
  }

  /** An extra session may not overlap the doctor's weekly sessions or other extra sessions on those dates. */
  private async assertExtraSessionFree(
    tx: Tx,
    doctorProfileId: string,
    from: string,
    to: string,
    start: string,
    end: string,
  ): Promise<void> {
    const templates = await tx.scheduleTemplate.findMany({
      where: {
        doctorClinic: { doctorProfileId },
        validFrom: { lte: dateToDb(to) },
        OR: [{ validTo: null }, { validTo: { gte: dateToDb(from) } }],
      },
    });
    const extras = await tx.scheduleException.findMany({
      where: {
        doctorProfileId,
        kind: ScheduleExceptionKind.EXTRA_SESSION,
        active: true,
        dateFrom: { lte: dateToDb(to) },
        dateTo: { gte: dateToDb(from) },
      },
    });
    const s = minutesOf(start);
    const e = minutesOf(end);
    for (const date of eachDate(from, to)) {
      const wd = weekdayOf(date);
      const t = templates.find(
        (x) =>
          x.weekday === wd &&
          dbToDate(x.validFrom) <= date &&
          (!x.validTo || dbToDate(x.validTo) >= date) &&
          overlaps(
            s,
            e,
            minutesOf(dbToTime(x.startTime)),
            minutesOf(dbToTime(x.endTime)),
          ),
      );
      const x = extras.find(
        (y) =>
          dbToDate(y.dateFrom) <= date &&
          date <= dbToDate(y.dateTo) &&
          y.startTime &&
          y.endTime &&
          overlaps(
            s,
            e,
            minutesOf(dbToTime(y.startTime)),
            minutesOf(dbToTime(y.endTime)),
          ),
      );
      if (t || x)
        throw conflict(
          'SCHEDULE_OVERLAP',
          `The doctor already has a session at that time on ${date}`,
          { date, templateId: t?.id, exceptionId: x?.id },
        );
    }
  }
}
