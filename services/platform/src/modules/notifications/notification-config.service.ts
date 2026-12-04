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
import {
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import {
  type ChannelConfig,
  NotificationChannel,
  type NotificationTemplate,
  type OptIn,
  type Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ChannelConfigResponseDto,
  CreateNotificationTemplateDto,
  NotificationTemplateQueryDto,
  NotificationTemplateResponseDto,
  OptInQueryDto,
  OptInResponseDto,
  UpdateNotificationTemplateDto,
  UpsertChannelConfigDto,
  UpsertOptInDto,
} from './dto/notifications.dto';
import { assertTemplateConsistent } from './message-text';

/** Providers implemented in this phase. Real SMS / WhatsApp providers are added later behind the same channel abstraction. */
export const PROVIDERS_BY_CHANNEL: Record<NotificationChannel, string[]> = {
  IN_APP: ['INTERNAL'],
  SMS: ['LOG'],
  WHATSAPP: ['LOG'],
};
const SECRET_KEY = /(key|secret|token|password|passwd|credential)/i;

export function toTemplateResponse(
  t: NotificationTemplate,
): NotificationTemplateResponseDto {
  return {
    code: t.code,
    channel: t.channel,
    bodyAr: t.bodyAr,
    bodyEn: t.bodyEn,
    params: t.params as string[],
    active: t.active,
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
    version: t.rowVersion,
  };
}

function toChannelResponse(c: ChannelConfig): ChannelConfigResponseDto {
  return {
    channel: c.channel,
    enabled: c.enabled,
    provider: c.provider,
    settings: c.settings as Record<string, unknown>,
    updatedBy: c.updatedBy,
    updatedAt: iso(c.updatedAt),
    version: c.rowVersion,
  };
}

function toOptInResponse(o: OptIn): OptInResponseDto {
  return {
    id: o.id,
    patientId: o.patientId,
    channel: o.channel,
    optedIn: o.optedIn,
    source: o.source,
    recordedBy: o.recordedBy,
    updatedAt: iso(o.updatedAt),
    version: o.rowVersion,
  };
}

@Injectable()
export class NotificationConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ---------------- templates ----------------

  async createTemplate(
    dto: CreateNotificationTemplateDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<NotificationTemplateResponseDto> {
    assertTemplateConsistent(dto.channel, dto.params, [dto.bodyAr, dto.bodyEn]);
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /notification-templates',
        request: dto,
      },
      async (tx) => {
        if (
          await tx.notificationTemplate.findUnique({
            where: { code: dto.code },
          })
        ) {
          throw conflict(
            'DUPLICATE',
            `Notification template ${dto.code} already exists`,
            { field: 'code' },
          );
        }
        const t = await tx.notificationTemplate.create({
          data: {
            code: dto.code,
            channel: dto.channel,
            bodyAr: dto.bodyAr,
            bodyEn: dto.bodyEn ?? null,
            params: dto.params,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'NOTIFICATION_TEMPLATE_CREATED',
          resourceType: 'notification_template',
          resourceId: t.code,
          outcome: 'SUCCESS',
        });
        return toTemplateResponse(t);
      },
    );
  }

  async listTemplates(
    q: NotificationTemplateQueryDto,
  ): Promise<PageDto<NotificationTemplateResponseDto>> {
    const where: Prisma.NotificationTemplateWhereInput = {
      channel: q.channel,
      active: q.active,
    };
    const [rows, total] = await Promise.all([
      this.prisma.notificationTemplate.findMany({
        where,
        orderBy: parseSort(q.sort, { code: 'code', channel: 'channel' }, [
          { code: 'asc' },
        ]),
        ...skipTake(q),
      }),
      this.prisma.notificationTemplate.count({ where }),
    ]);
    return toPage(rows.map(toTemplateResponse), total, q);
  }

  async getTemplate(code: string): Promise<NotificationTemplateResponseDto> {
    const t = await this.prisma.notificationTemplate.findUnique({
      where: { code },
    });
    if (!t) throw notFound('Notification template', code);
    return toTemplateResponse(t);
  }

  async updateTemplate(
    code: string,
    dto: UpdateNotificationTemplateDto,
    actor: Actor,
  ): Promise<NotificationTemplateResponseDto> {
    const { version, ...changes } = dto;
    const changed = Object.entries(changes).filter(([, v]) => v !== undefined);
    if (changed.length === 0)
      throw businessRule(
        'NOTHING_TO_UPDATE',
        'Send at least one field to change',
      );
    return this.prisma.$transaction(async (tx) => {
      const t = await tx.notificationTemplate.findUnique({ where: { code } });
      if (!t) throw notFound('Notification template', code);
      ensureVersion(t, version);
      const params = changes.params ?? (t.params as string[]);
      const bodyAr = changes.bodyAr ?? t.bodyAr;
      const bodyEn = changes.bodyEn === undefined ? t.bodyEn : changes.bodyEn;
      assertTemplateConsistent(t.channel, params, [bodyAr, bodyEn]);
      const res = await tx.notificationTemplate.updateMany({
        where: { code, rowVersion: version },
        data: {
          bodyAr,
          bodyEn,
          params,
          active: changes.active ?? t.active,
          rowVersion: { increment: 1 },
        },
      });
      ensureUpdated(res.count);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'NOTIFICATION_TEMPLATE_UPDATED',
        resourceType: 'notification_template',
        resourceId: code,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      return toTemplateResponse(
        await tx.notificationTemplate.findUniqueOrThrow({ where: { code } }),
      );
    });
  }

  // ---------------- channel configuration ----------------

  async listChannels(): Promise<ChannelConfigResponseDto[]> {
    const rows = await this.prisma.channelConfig.findMany({
      orderBy: { channel: 'asc' },
    });
    return rows.map(toChannelResponse);
  }

  async getChannel(
    channel: NotificationChannel,
  ): Promise<ChannelConfigResponseDto> {
    const c = await this.prisma.channelConfig.findUnique({
      where: { channel },
    });
    if (!c) throw notFound('Channel configuration', channel);
    return toChannelResponse(c);
  }

  /** Creates or changes a channel's settings. Each channel can be switched off (architecture plan B5, rule 2). */
  async upsertChannel(
    channel: NotificationChannel,
    dto: UpsertChannelConfigDto,
    actor: Actor,
  ): Promise<ChannelConfigResponseDto> {
    if (!PROVIDERS_BY_CHANNEL[channel].includes(dto.provider)) {
      throw businessRule(
        'UNSUPPORTED_PROVIDER',
        `Provider ${dto.provider} is not available for ${channel}`,
        { allowed: PROVIDERS_BY_CHANNEL[channel] },
      );
    }
    const secrets = Object.keys(dto.settings ?? {}).filter((k) =>
      SECRET_KEY.test(k),
    );
    if (secrets.length)
      throw businessRule(
        'SECRET_NOT_ALLOWED',
        'Secrets are set through environment variables, never stored in the database',
        { keys: secrets },
      );
    const settings = (dto.settings ?? {}) as Prisma.InputJsonValue;

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.channelConfig.findUnique({ where: { channel } });
      let row: ChannelConfig;
      if (current) {
        if (dto.version === undefined)
          throw validationFailed(
            'version is required to change an existing channel configuration',
          );
        ensureVersion(current, dto.version);
        const res = await tx.channelConfig.updateMany({
          where: { channel, rowVersion: dto.version },
          data: {
            enabled: dto.enabled,
            provider: dto.provider,
            settings,
            updatedBy: actor.userId,
            rowVersion: { increment: 1 },
          },
        });
        ensureUpdated(res.count);
        row = await tx.channelConfig.findUniqueOrThrow({ where: { channel } });
      } else {
        row = await tx.channelConfig.create({
          data: {
            channel,
            enabled: dto.enabled,
            provider: dto.provider,
            settings,
            updatedBy: actor.userId,
          },
        });
      }
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'CHANNEL_CONFIG_SET',
        resourceType: 'channel_config',
        resourceId: channel,
        outcome: 'SUCCESS',
        detail: { enabled: dto.enabled, provider: dto.provider },
      });
      return toChannelResponse(row);
    });
  }

  // ---------------- patient consent ----------------

  /** Records (or changes) a patient's consent for SMS or WhatsApp. In-app messages are for staff only. */
  async upsertOptIn(
    dto: UpsertOptInDto,
    actor: Actor,
  ): Promise<OptInResponseDto> {
    if (dto.channel === NotificationChannel.IN_APP) {
      throw businessRule(
        'INVALID_CHANNEL',
        'Consent is recorded for SMS and WHATSAPP only (in-app messages go to staff)',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.optIn.findUnique({
        where: {
          patientId_channel: { patientId: dto.patientId, channel: dto.channel },
        },
      });
      const row = current
        ? await tx.optIn.update({
            where: { id: current.id },
            data: {
              optedIn: dto.optedIn,
              source: dto.source ?? current.source,
              recordedBy: actor.userId,
              rowVersion: { increment: 1 },
            },
          })
        : await tx.optIn.create({
            data: {
              patientId: dto.patientId,
              channel: dto.channel,
              optedIn: dto.optedIn,
              source: dto.source ?? null,
              recordedBy: actor.userId,
            },
          });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: dto.optedIn ? 'OPT_IN_RECORDED' : 'OPT_OUT_RECORDED',
        resourceType: 'opt_in',
        resourceId: row.id,
        patientId: dto.patientId,
        outcome: 'SUCCESS',
        detail: { channel: dto.channel, source: dto.source ?? null },
      });
      return toOptInResponse(row);
    });
  }

  async listOptIns(q: OptInQueryDto): Promise<PageDto<OptInResponseDto>> {
    const where: Prisma.OptInWhereInput = {
      patientId: q.patientId,
      channel: q.channel,
    };
    const [rows, total] = await Promise.all([
      this.prisma.optIn.findMany({
        where,
        orderBy: parseSort(q.sort, { updatedAt: 'updatedAt' }, [
          { updatedAt: 'desc' },
        ]),
        ...skipTake(q),
      }),
      this.prisma.optIn.count({ where }),
    ]);
    return toPage(rows.map(toOptInResponse), total, q);
  }
}
