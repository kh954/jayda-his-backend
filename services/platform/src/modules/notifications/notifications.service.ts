import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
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
import { iso, parseSort } from '../../common/utils/query';
import type { EnvVars } from '../../config/env.validation';
import {
  DeliveryOutcome,
  DocumentLocale,
  NotificationChannel,
  NotificationStatus,
  type Prisma,
  RecipientType,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  DispatchResultDto,
  NotificationQueryDto,
  NotificationResponseDto,
  SendNotificationDto,
} from './dto/notifications.dto';
import { normaliseParams, renderMessage } from './message-text';

const INCLUDE = {
  template: { select: { bodyAr: true, bodyEn: true } },
  deliveryAttempts: { orderBy: { attemptNo: 'asc' } },
} as const;
type NotificationRow = Prisma.NotificationGetPayload<{
  include: typeof INCLUDE;
}>;

const MAX_SCHEDULE_DAYS = 90;
/** Minutes to wait before retry n (1-based). */
const backoffMinutes = (attempt: number) => 5 * attempt;

function toResponse(n: NotificationRow): NotificationResponseDto {
  const params = n.params as Record<string, string>;
  const body =
    n.locale === DocumentLocale.EN && n.template.bodyEn
      ? n.template.bodyEn
      : n.template.bodyAr;
  return {
    id: n.id,
    channel: n.channel,
    recipientType: n.recipientType,
    recipientId: n.recipientId,
    recipientAddress: n.recipientAddress,
    templateCode: n.templateCode,
    locale: n.locale,
    params,
    message: renderMessage(body, params),
    scheduledFor: iso(n.scheduledFor),
    status: n.status,
    attempts: n.attempts,
    sentAt: iso(n.sentAt),
    lastError: n.lastError,
    requestedByService: n.requestedByService,
    requestedBy: n.requestedBy,
    createdAt: iso(n.createdAt),
    deliveryAttempts: n.deliveryAttempts.map((a) => ({
      attemptNo: a.attemptNo,
      provider: a.provider,
      outcome: a.outcome,
      error: a.error,
      providerRef: a.providerRef,
      at: iso(a.at),
    })),
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  /** Queues a message. Nothing is sent here; the dispatcher sends due messages. */
  async send(
    dto: SendNotificationDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<NotificationResponseDto> {
    const locale = dto.locale ?? DocumentLocale.AR;
    const now = new Date();
    const scheduledFor = dto.scheduledFor ? new Date(dto.scheduledFor) : now;
    if (
      scheduledFor.getTime() >
      now.getTime() + MAX_SCHEDULE_DAYS * 86_400_000
    ) {
      throw businessRule(
        'SCHEDULE_TOO_FAR',
        `A notification can be scheduled at most ${MAX_SCHEDULE_DAYS} days ahead`,
      );
    }
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /notifications',
        request: { ...Object.fromEntries(Object.entries(dto)), locale },
      },
      async (tx) => {
        const template = await tx.notificationTemplate.findUnique({
          where: { code: dto.templateCode },
        });
        if (!template)
          throw businessRule(
            'TEMPLATE_NOT_FOUND',
            `Notification template ${dto.templateCode} does not exist`,
          );
        if (!template.active)
          throw businessRule(
            'TEMPLATE_INACTIVE',
            `Notification template ${dto.templateCode} is inactive`,
          );
        if (locale === DocumentLocale.EN && !template.bodyEn)
          throw businessRule(
            'LOCALE_NOT_AVAILABLE',
            'This template has no English text',
          );
        const params = normaliseParams(template.params as string[], dto.params);
        const channel = template.channel;

        if (channel === NotificationChannel.IN_APP) {
          if (dto.recipientType === RecipientType.PATIENT)
            throw businessRule(
              'INVALID_RECIPIENT',
              'In-app messages go to staff or users, not patients',
            );
          await this.assertInternalRecipientExists(
            tx,
            dto.recipientType,
            dto.recipientId,
          );
        } else {
          if (!dto.recipientAddress)
            throw businessRule(
              'ADDRESS_REQUIRED',
              `recipientAddress (phone) is required for ${channel}`,
            );
          if (dto.recipientType === RecipientType.PATIENT)
            await this.assertOptedIn(tx, dto.recipientId, channel);
          else
            await this.assertInternalRecipientExists(
              tx,
              dto.recipientType,
              dto.recipientId,
            );
        }

        const n = await tx.notification.create({
          data: {
            channel,
            recipientType: dto.recipientType,
            recipientId: dto.recipientId,
            recipientAddress:
              channel === NotificationChannel.IN_APP
                ? null
                : (dto.recipientAddress ?? null),
            templateCode: template.code,
            locale,
            params,
            scheduledFor,
            requestedByService: dto.requestedByService,
            requestedBy: actor.userId,
          },
          include: INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'NOTIFICATION_QUEUED',
          resourceType: 'notification',
          resourceId: n.id,
          patientId:
            dto.recipientType === RecipientType.PATIENT
              ? dto.recipientId
              : null,
          outcome: 'SUCCESS',
          detail: {
            templateCode: template.code,
            channel,
            requestedByService: dto.requestedByService,
          },
        });
        return toResponse(n);
      },
    );
  }

  async list(
    q: NotificationQueryDto,
  ): Promise<PageDto<NotificationResponseDto>> {
    const where: Prisma.NotificationWhereInput = {
      status: q.status,
      channel: q.channel,
      recipientType: q.recipientType,
      recipientId: q.recipientId,
      templateCode: q.templateCode,
    };
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        include: INCLUDE,
        orderBy: parseSort(
          q.sort,
          {
            createdAt: 'createdAt',
            scheduledFor: 'scheduledFor',
            status: 'status',
          },
          [{ createdAt: 'desc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.notification.count({ where }),
    ]);
    return toPage(rows.map(toResponse), total, q);
  }

  async get(id: string): Promise<NotificationResponseDto> {
    const n = await this.prisma.notification.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!n) throw notFound('Notification', id);
    return toResponse(n);
  }

  /** In-app messages delivered to the current user (as a user, or as a staff member). */
  async inbox(
    actor: Actor,
    q: NotificationQueryDto,
  ): Promise<PageDto<NotificationResponseDto>> {
    const recipients: Prisma.NotificationWhereInput[] = [
      { recipientType: RecipientType.USER, recipientId: actor.userId },
    ];
    if (actor.staffId)
      recipients.push({
        recipientType: RecipientType.STAFF,
        recipientId: actor.staffId,
      });
    const where: Prisma.NotificationWhereInput = {
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.SENT,
      OR: recipients,
    };
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ sentAt: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.notification.count({ where }),
    ]);
    return toPage(rows.map(toResponse), total, q);
  }

  async cancel(id: string, actor: Actor): Promise<NotificationResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.notification.findUnique({ where: { id } });
      if (!n) throw notFound('Notification', id);
      if (n.status !== NotificationStatus.QUEUED)
        throw businessRule(
          'INVALID_STATE',
          `Only queued notifications can be cancelled (this one is ${n.status})`,
        );
      const res = await tx.notification.updateMany({
        where: { id, status: NotificationStatus.QUEUED },
        data: { status: NotificationStatus.CANCELLED },
      });
      if (res.count === 0)
        throw businessRule(
          'INVALID_STATE',
          'The notification was processed at the same time',
        );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'NOTIFICATION_CANCELLED',
        resourceType: 'notification',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toResponse(
        await tx.notification.findUniqueOrThrow({
          where: { id },
          include: INCLUDE,
        }),
      );
    });
  }

  /**
   * Sends due QUEUED notifications through their channel. Safe to run from several places at once:
   * each notification is claimed with a guarded update before it is processed.
   * Failures are retried with a growing delay until NOTIFICATION_MAX_ATTEMPTS.
   */
  async dispatch(limit: number, actor: Actor): Promise<DispatchResultDto> {
    const maxAttempts = this.config.get('NOTIFICATION_MAX_ATTEMPTS', {
      infer: true,
    });
    const due = await this.prisma.notification.findMany({
      where: {
        status: NotificationStatus.QUEUED,
        scheduledFor: { lte: new Date() },
      },
      orderBy: { scheduledFor: 'asc' },
      take: limit,
      select: { id: true },
    });
    const result: DispatchResultDto = {
      processed: 0,
      sent: 0,
      failed: 0,
      retrying: 0,
    };
    for (const { id } of due) {
      try {
        const outcome = await this.deliverOne(id, maxAttempts);
        if (!outcome) continue;
        result.processed++;
        result[outcome]++;
      } catch (e) {
        this.logger.error(
          `Dispatch of notification ${id} failed unexpectedly`,
          e instanceof Error ? e.stack : String(e),
        );
      }
    }
    await this.prisma.$transaction((tx) =>
      writeAudit(tx, {
        ...auditActor(actor),
        action: 'NOTIFICATIONS_DISPATCHED',
        resourceType: 'notification',
        outcome: 'SUCCESS',
        detail: result,
      }),
    );
    return result;
  }

  private async deliverOne(
    id: string,
    maxAttempts: number,
  ): Promise<'sent' | 'failed' | 'retrying' | null> {
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.notification.findUnique({
        where: { id },
        include: INCLUDE,
      });
      if (!n || n.status !== NotificationStatus.QUEUED) return null;
      // claim: bump attempts only if nobody else did in the meantime
      const claim = await tx.notification.updateMany({
        where: { id, status: NotificationStatus.QUEUED, attempts: n.attempts },
        data: { attempts: { increment: 1 } },
      });
      if (claim.count === 0) return null;
      const attemptNo = n.attempts + 1;

      const cfg = await tx.channelConfig.findUnique({
        where: { channel: n.channel },
      });
      let error: string | null = null;
      let permanent = false;
      let providerRef: string | null = null;
      const provider = cfg?.provider ?? 'NONE';
      if (!cfg || !cfg.enabled) {
        error = 'CHANNEL_DISABLED';
      } else if (
        n.recipientType === RecipientType.PATIENT &&
        n.channel !== NotificationChannel.IN_APP &&
        !(await this.isOptedIn(tx, n.recipientId, n.channel))
      ) {
        error = 'NO_OPT_IN'; // consent was withdrawn after queueing: never retry
        permanent = true;
      } else if (cfg.provider === 'INTERNAL' || cfg.provider === 'LOG') {
        // INTERNAL: the message is stored for the in-app inbox. LOG: development simulator (logs the length only, never the text).
        providerRef = `${cfg.provider.toLowerCase()}-${randomUUID()}`;
        if (cfg.provider === 'LOG')
          this.logger.log(
            `[LOG provider] ${n.channel} message ${id} (${toResponse(n).message.length} characters) "sent"`,
          );
      } else {
        error = 'PROVIDER_NOT_IMPLEMENTED';
      }

      await tx.deliveryAttempt.create({
        data: {
          notificationId: id,
          attemptNo,
          provider,
          outcome: error ? DeliveryOutcome.FAILED : DeliveryOutcome.DELIVERED,
          error,
          providerRef,
        },
      });

      if (!error) {
        await tx.notification.update({
          where: { id },
          data: {
            status: NotificationStatus.SENT,
            sentAt: new Date(),
            lastError: null,
          },
        });
        await writeOutbox(tx, {
          aggregateType: 'notification',
          aggregateId: id,
          eventType: 'NotificationSent',
          payload: {
            notificationId: id,
            channel: n.channel,
            templateCode: n.templateCode,
            requestedByService: n.requestedByService,
            occurredAt: new Date().toISOString(),
          },
        });
        return 'sent';
      }
      if (permanent || attemptNo >= maxAttempts) {
        await tx.notification.update({
          where: { id },
          data: { status: NotificationStatus.FAILED, lastError: error },
        });
        await writeOutbox(tx, {
          aggregateType: 'notification',
          aggregateId: id,
          eventType: 'NotificationFailed',
          payload: {
            notificationId: id,
            channel: n.channel,
            templateCode: n.templateCode,
            requestedByService: n.requestedByService,
            error,
            occurredAt: new Date().toISOString(),
          },
        });
        return 'failed';
      }
      await tx.notification.update({
        where: { id },
        data: {
          lastError: error,
          scheduledFor: new Date(
            Date.now() + backoffMinutes(attemptNo) * 60_000,
          ),
        },
      });
      return 'retrying';
    });
  }

  private async isOptedIn(
    tx: Tx,
    patientId: string,
    channel: NotificationChannel,
  ): Promise<boolean> {
    const o = await tx.optIn.findUnique({
      where: { patientId_channel: { patientId, channel } },
    });
    return !!o?.optedIn;
  }

  private async assertOptedIn(
    tx: Tx,
    patientId: string,
    channel: NotificationChannel,
  ): Promise<void> {
    if (!(await this.isOptedIn(tx, patientId, channel))) {
      throw businessRule(
        'NO_OPT_IN',
        `The patient has not agreed to receive ${channel} messages`,
      );
    }
  }

  /** USER and STAFF recipients live in this database, so they can be checked now. */
  private async assertInternalRecipientExists(
    tx: Tx,
    type: RecipientType,
    id: string,
  ): Promise<void> {
    const exists =
      type === RecipientType.USER
        ? await tx.userAccount.count({ where: { id } })
        : await tx.staff.count({ where: { id, active: true } });
    if (!exists)
      throw businessRule(
        'UNKNOWN_RECIPIENT',
        `No ${type === RecipientType.USER ? 'user account' : 'active staff member'} with id ${id}`,
      );
  }
}
