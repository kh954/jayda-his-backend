import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  forbidden,
  notFound,
} from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { PERM } from '../../common/permissions';
import { type Actor, auditActor } from '../../common/utils/actor';
import { addDays, assertRange } from '../../common/utils/clock';
import { ensureUpdated, ensureVersion } from '../../common/utils/query';
import type { EnvVars } from '../../config/env.validation';
import { type Prisma, SlotStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { assertDate, HospitalClock } from '../core/hospital-clock.service';
import {
  OCCUPYING,
  type ReconcileResult,
  SCHEDULE_BLOCK,
  SlotEngine,
} from '../core/slot-engine.service';
import {
  effectiveStatus,
  isAvailable,
  SLOT_INCLUDE,
  toSlotResponse,
} from '../core/slot-view';
import {
  BlockSlotDto,
  GenerateSlotsDto,
  HoldSlotDto,
  SlotQueryDto,
  SlotResponseDto,
} from './dto/schedules.dto';

const MAX_GENERATE_DAYS = 26 * 7;
const MAX_LIST_DAYS = 30;

@Injectable()
export class SlotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: SlotEngine,
    private readonly clock: HospitalClock,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  /** Creates and re-syncs slots from the schedule. Safe to run any number of times (scheduled job later). */
  async generate(
    dto: GenerateSlotsDto,
    actor: Actor,
  ): Promise<ReconcileResult> {
    const h = this.engine.horizon(
      this.config.get('SLOT_HORIZON_WEEKS', { infer: true }),
    );
    const today = this.clock.today();
    const from = dto.from ?? h.from;
    const to = dto.to ?? h.to;
    assertDate(from, 'from');
    assertDate(to, 'to');
    assertRange(from, to, MAX_GENERATE_DAYS);
    if (to < today)
      throw businessRule('DATE_IN_PAST', 'The range is in the past');
    return this.prisma.$transaction(
      async (tx) => {
        if (
          dto.doctorClinicId &&
          !(await tx.doctorClinic.findUnique({
            where: { id: dto.doctorClinicId },
            select: { id: true },
          }))
        ) {
          throw notFound('Doctor clinic', dto.doctorClinicId);
        }
        const result = await this.engine.reconcile(
          tx,
          from < today ? today : from,
          to,
          dto.doctorClinicId ? [dto.doctorClinicId] : undefined,
        );
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'SLOTS_GENERATED',
          resourceType: 'slot',
          resourceId: dto.doctorClinicId ?? null,
          outcome: 'SUCCESS',
          detail: {
            from,
            to,
            created: result.created,
            reopened: result.reopened,
            blocked: result.blocked,
            conflicts: result.conflicts.length,
          },
        });
        return result;
      },
      { timeout: 60_000 },
    );
  }

  /** The calendar of slots for a day or a week (available=true gives the free slots reception can book). */
  async list(q: SlotQueryDto): Promise<PageDto<SlotResponseDto>> {
    const from = q.from ?? this.clock.today();
    const to = q.to ?? addDays(from, 6);
    assertDate(from, 'from');
    assertDate(to, 'to');
    assertRange(from, to, MAX_LIST_DAYS);
    const now = this.clock.now();
    const range = {
      gte: this.clock.dayBounds(from).gte,
      lt: this.clock.dayBounds(to).lt,
    };
    const where: Prisma.SlotWhereInput = {
      doctorClinicId: q.doctorClinicId,
      doctorClinic: {
        clinicId: q.clinicId,
        doctorProfileId: q.doctorProfileId,
      },
      startsAt: q.available
        ? { gte: now > range.gte ? now : range.gte, lt: range.lt }
        : range,
      ...(q.available
        ? {
            doctorClinic: {
              clinicId: q.clinicId,
              doctorProfileId: q.doctorProfileId,
              active: true,
              doctorProfile: { active: true },
              clinic: { active: true },
            },
            OR: [
              { status: SlotStatus.OPEN },
              { status: SlotStatus.HELD, heldUntil: { lte: now } },
            ],
          }
        : q.status === SlotStatus.OPEN
          ? {
              OR: [
                { status: SlotStatus.OPEN },
                { status: SlotStatus.HELD, heldUntil: { lte: now } },
              ],
            }
          : q.status === SlotStatus.HELD
            ? { status: SlotStatus.HELD, heldUntil: { gt: now } }
            : { status: q.status }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.slot.findMany({
        where,
        include: SLOT_INCLUDE,
        orderBy: [{ startsAt: 'asc' }, { doctorClinicId: 'asc' }],
        ...skipTake(q),
      }),
      this.prisma.slot.count({ where }),
    ]);
    return toPage(
      rows.map((r) => toSlotResponse(r, now, this.clock.tz)),
      total,
      q,
    );
  }

  async get(id: string): Promise<SlotResponseDto> {
    const s = await this.prisma.slot.findUnique({
      where: { id },
      include: SLOT_INCLUDE,
    });
    if (!s) throw notFound('Slot', id);
    return toSlotResponse(s, this.clock.now(), this.clock.tz);
  }

  /**
   * Reserves a free slot for a few minutes while reception registers the patient (the slot lock of the plan).
   * Holding again by the same user extends the hold. Others cannot book it until it is released or expires.
   */
  async hold(
    id: string,
    dto: HoldSlotDto,
    actor: Actor,
  ): Promise<SlotResponseDto> {
    const minutes =
      dto.minutes ?? this.config.get('SLOT_HOLD_MINUTES', { infer: true });
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM slot WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.slot.findUnique({
        where: { id },
        include: SLOT_INCLUDE,
      });
      if (!s) throw notFound('Slot', id);
      const now = this.clock.now();
      const status = effectiveStatus(s, now);
      if (status === SlotStatus.HELD && s.heldBy !== actor.userId) {
        throw conflict('SLOT_HELD', 'Another user is holding this slot', {
          heldUntil: s.heldUntil?.toISOString(),
        });
      }
      if (!isAvailable(s, now, actor.userId)) {
        throw businessRule(
          'SLOT_UNAVAILABLE',
          s.startsAt <= now
            ? 'The slot is in the past'
            : `The slot cannot be held (${status})`,
        );
      }
      const heldUntil = new Date(now.getTime() + minutes * 60_000);
      await tx.slot.update({
        where: { id },
        data: {
          status: SlotStatus.HELD,
          heldBy: actor.userId,
          heldUntil,
          rowVersion: { increment: 1 },
        },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'SLOT_HELD',
        resourceType: 'slot',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { minutes },
      });
      return toSlotResponse(
        await tx.slot.findUniqueOrThrow({
          where: { id },
          include: SLOT_INCLUDE,
        }),
        now,
        this.clock.tz,
      );
    });
  }

  /** Ends a hold. Only the holder, or a user with outpatient.slot.write. */
  async release(id: string, actor: Actor): Promise<SlotResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM slot WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.slot.findUnique({ where: { id } });
      if (!s) throw notFound('Slot', id);
      const now = this.clock.now();
      if (effectiveStatus(s, now) !== SlotStatus.HELD)
        throw businessRule('INVALID_STATE', 'The slot is not held');
      if (
        s.heldBy !== actor.userId &&
        !actor.permissions.includes(PERM.slotWrite)
      ) {
        throw forbidden('Only the user holding the slot can release it', {
          missing: [PERM.slotWrite],
        });
      }
      await tx.slot.update({
        where: { id },
        data: {
          status: SlotStatus.OPEN,
          heldBy: null,
          heldUntil: null,
          rowVersion: { increment: 1 },
        },
      });
      await this.engine.recount(tx, id);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'SLOT_RELEASED',
        resourceType: 'slot',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toSlotResponse(
        await tx.slot.findUniqueOrThrow({
          where: { id },
          include: SLOT_INCLUDE,
        }),
        now,
        this.clock.tz,
      );
    });
  }

  /** Closes one slot by hand (it stays closed even when slots are generated again). */
  async block(
    id: string,
    dto: BlockSlotDto,
    actor: Actor,
  ): Promise<SlotResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM slot WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.slot.findUnique({ where: { id } });
      if (!s) throw notFound('Slot', id);
      ensureVersion(s, dto.version);
      if (s.status === SlotStatus.BLOCKED)
        throw businessRule('INVALID_STATE', 'The slot is already blocked');
      const used = await tx.appointment.count({
        where: { slotId: id, status: { in: OCCUPYING } },
      });
      if (used > 0)
        throw businessRule(
          'SLOT_HAS_APPOINTMENTS',
          'Move or cancel the appointments in this slot first',
          { appointments: used },
        );
      ensureUpdated(
        (
          await tx.slot.updateMany({
            where: { id, rowVersion: dto.version },
            data: {
              status: SlotStatus.BLOCKED,
              blockReason: dto.reason,
              heldBy: null,
              heldUntil: null,
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'SLOT_BLOCKED',
        resourceType: 'slot',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { reason: dto.reason },
      });
      return toSlotResponse(
        await tx.slot.findUniqueOrThrow({
          where: { id },
          include: SLOT_INCLUDE,
        }),
        this.clock.now(),
        this.clock.tz,
      );
    });
  }

  async unblock(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<SlotResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.slot.findUnique({ where: { id } });
      if (!s) throw notFound('Slot', id);
      ensureVersion(s, version);
      if (s.status !== SlotStatus.BLOCKED)
        throw businessRule('INVALID_STATE', 'The slot is not blocked');
      if (s.startsAt <= this.clock.now())
        throw businessRule('SLOT_IN_PAST', 'The slot is in the past');
      if (s.blockReason === SCHEDULE_BLOCK) {
        throw businessRule(
          'SCHEDULE_BLOCKED',
          'The schedule closed this slot (leave, holiday or a session change). Change the schedule instead',
        );
      }
      ensureUpdated(
        (
          await tx.slot.updateMany({
            where: { id, rowVersion: version },
            data: {
              status: SlotStatus.OPEN,
              blockReason: null,
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await this.engine.recount(tx, id);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'SLOT_UNBLOCKED',
        resourceType: 'slot',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toSlotResponse(
        await tx.slot.findUniqueOrThrow({
          where: { id },
          include: SLOT_INCLUDE,
        }),
        this.clock.now(),
        this.clock.tz,
      );
    });
  }
}
