import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { ensureUpdated, ensureVersion } from '../../common/utils/query';
import {
  AppointmentStatus,
  ReminderChannel,
  type ReminderRule,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { HospitalClock } from '../core/hospital-clock.service';
import {
  CreateReminderRuleDto,
  DueReminderDto,
  DueRemindersQueryDto,
  ReminderRuleQueryDto,
  ReminderRuleResponseDto,
  UpdateReminderRuleDto,
} from './dto/waitlist.dto';

const toRule = (r: ReminderRule): ReminderRuleResponseDto => ({
  id: r.id,
  clinicId: r.clinicId,
  hoursBefore: r.hoursBefore,
  channel: r.channel,
  active: r.active,
  version: r.rowVersion,
});

const MAX_WINDOW_MS = 7 * 86_400_000;

/** platform-service notification template per channel (the template decides the channel there). */
export const REMINDER_TEMPLATE: Record<ReminderChannel, string> = {
  SMS: 'APPOINTMENT_REMINDER',
  WHATSAPP: 'APPOINTMENT_REMINDER_WHATSAPP',
};

/**
 * Reminder rules per clinic, and the list of reminders due in a time window. Outpatient does not send messages:
 * each due item carries the exact body for platform-service POST /notifications (time and clinic only).
 */
@Injectable()
export class RemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly clock: HospitalClock,
  ) {}

  async create(
    dto: CreateReminderRuleDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<ReminderRuleResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /reminder-rules',
        request: dto,
      },
      async (tx) => {
        const clinic = await tx.clinic.findUnique({
          where: { id: dto.clinicId },
          select: { id: true },
        });
        if (!clinic) throw notFound('Clinic', dto.clinicId);
        const dup = await tx.reminderRule.findUnique({
          where: {
            clinicId_hoursBefore_channel: {
              clinicId: dto.clinicId,
              hoursBefore: dto.hoursBefore,
              channel: dto.channel,
            },
          },
        });
        if (dup)
          throw conflict('DUPLICATE', 'The clinic already has this reminder', {
            reminderRuleId: dup.id,
          });
        const r = await tx.reminderRule.create({
          data: {
            clinicId: dto.clinicId,
            hoursBefore: dto.hoursBefore,
            channel: dto.channel,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'REMINDER_RULE_CREATED',
          resourceType: 'reminder_rule',
          resourceId: r.id,
          outcome: 'SUCCESS',
          detail: {
            clinicId: dto.clinicId,
            hoursBefore: dto.hoursBefore,
            channel: dto.channel,
          },
        });
        return toRule(r);
      },
    );
  }

  async list(
    q: ReminderRuleQueryDto,
  ): Promise<PageDto<ReminderRuleResponseDto>> {
    const where = { clinicId: q.clinicId };
    const [rows, total] = await Promise.all([
      this.prisma.reminderRule.findMany({
        where,
        orderBy: [{ clinicId: 'asc' }, { hoursBefore: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.reminderRule.count({ where }),
    ]);
    return toPage(rows.map(toRule), total, q);
  }

  async update(
    id: string,
    dto: UpdateReminderRuleDto,
    actor: Actor,
  ): Promise<ReminderRuleResponseDto> {
    if (dto.hoursBefore === undefined && dto.active === undefined)
      throw businessRule('NOTHING_TO_UPDATE', 'Send hoursBefore or active');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.reminderRule.findUnique({ where: { id } });
      if (!r) throw notFound('Reminder rule', id);
      ensureVersion(r, dto.version);
      if (dto.hoursBefore !== undefined && dto.hoursBefore !== r.hoursBefore) {
        const dup = await tx.reminderRule.findUnique({
          where: {
            clinicId_hoursBefore_channel: {
              clinicId: r.clinicId,
              hoursBefore: dto.hoursBefore,
              channel: r.channel,
            },
          },
        });
        if (dup)
          throw conflict('DUPLICATE', 'The clinic already has this reminder', {
            reminderRuleId: dup.id,
          });
      }
      ensureUpdated(
        (
          await tx.reminderRule.updateMany({
            where: { id, rowVersion: dto.version },
            data: {
              hoursBefore: dto.hoursBefore,
              active: dto.active,
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'REMINDER_RULE_UPDATED',
        resourceType: 'reminder_rule',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { hoursBefore: dto.hoursBefore, active: dto.active },
      });
      return toRule(await tx.reminderRule.findUniqueOrThrow({ where: { id } }));
    });
  }

  /** Reminders whose send time (start − hoursBefore) falls in [from, to). A scheduler calls this and forwards to platform. */
  async due(q: DueRemindersQueryDto): Promise<DueReminderDto[]> {
    const from = q.from ? new Date(q.from) : this.clock.now();
    const to = q.to ? new Date(q.to) : new Date(from.getTime() + 3_600_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
      throw validationFailed('from and to must be ISO date-times');
    if (to <= from) throw validationFailed('"to" must be after "from"');
    if (to.getTime() - from.getTime() > MAX_WINDOW_MS)
      throw validationFailed('The window may cover at most 7 days');

    const rules = await this.prisma.reminderRule.findMany({
      where: { active: true, clinic: { active: true } },
      include: { clinic: { select: { nameAr: true } } },
    });
    const out: DueReminderDto[] = [];
    for (const rule of rules) {
      const shift = rule.hoursBefore * 3_600_000;
      const appts = await this.prisma.appointment.findMany({
        where: {
          clinicId: rule.clinicId,
          status: AppointmentStatus.BOOKED,
          startsAt: {
            gte: new Date(from.getTime() + shift),
            lt: new Date(to.getTime() + shift),
          },
        },
        orderBy: { startsAt: 'asc' },
      });
      for (const a of appts) {
        const sendAt = new Date(a.startsAt.getTime() - shift).toISOString();
        out.push({
          appointmentId: a.id,
          ruleId: rule.id,
          channel: rule.channel,
          sendAt,
          skipped: a.patientPhone ? null : 'NO_PHONE',
          notification: {
            templateCode: REMINDER_TEMPLATE[rule.channel],
            recipientType: 'PATIENT',
            recipientId: a.patientId,
            recipientAddress: a.patientPhone,
            locale: 'AR',
            params: {
              clinicName: rule.clinic.nameAr,
              date: this.clock.dateOf(a.startsAt),
              time: this.clock.timeOf(a.startsAt),
            },
            scheduledFor: sendAt,
            requestedByService: 'outpatient',
          },
        });
      }
    }
    return out.sort((x, y) => x.sendAt.localeCompare(y.sendAt));
  }
}
