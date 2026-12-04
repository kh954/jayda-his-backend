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
  contains,
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import type {
  HospitalSetting,
  Prisma,
  ReferenceCode,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateReferenceCodeDto,
  ReferenceCodeQueryDto,
  ReferenceCodeResponseDto,
  ReferenceSystemDto,
  SETTING_KEY_REGEX,
  SettingQueryDto,
  SettingResponseDto,
  UpdateReferenceCodeDto,
  UpsertSettingDto,
} from './dto/settings.dto';

const MAX_SETTING_JSON = 10_000;

function toSetting(s: HospitalSetting): SettingResponseDto {
  return {
    key: s.key,
    value: s.value,
    description: s.description,
    updatedBy: s.updatedBy,
    updatedAt: iso(s.updatedAt),
    version: s.rowVersion,
  };
}

function toRef(r: ReferenceCode): ReferenceCodeResponseDto {
  return {
    id: r.id,
    system: r.system,
    code: r.code,
    nameAr: r.nameAr,
    nameEn: r.nameEn,
    active: r.active,
    updatedAt: iso(r.updatedAt),
    version: r.rowVersion,
  };
}

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ---------------- hospital settings ----------------

  async list(q: SettingQueryDto): Promise<PageDto<SettingResponseDto>> {
    const where: Prisma.HospitalSettingWhereInput = q.prefix
      ? { key: { startsWith: q.prefix } }
      : {};
    const [rows, total] = await Promise.all([
      this.prisma.hospitalSetting.findMany({
        where,
        orderBy: parseSort(q.sort, { key: 'key', updatedAt: 'updatedAt' }, [
          { key: 'asc' },
        ]),
        ...skipTake(q),
      }),
      this.prisma.hospitalSetting.count({ where }),
    ]);
    return toPage(rows.map(toSetting), total, q);
  }

  async get(key: string): Promise<SettingResponseDto> {
    const s = await this.prisma.hospitalSetting.findUnique({ where: { key } });
    if (!s) throw notFound('Setting', key);
    return toSetting(s);
  }

  /** Creates the setting, or changes it (then "version" is required). Settings are never deleted. */
  async upsert(
    key: string,
    dto: UpsertSettingDto,
    actor: Actor,
  ): Promise<SettingResponseDto> {
    if (!SETTING_KEY_REGEX.test(key) || key.length > 100) {
      throw validationFailed(
        'The key must be lower snake case, optionally dotted, e.g. discharge.cutoff_time',
      );
    }
    if (JSON.stringify(dto.value).length > MAX_SETTING_JSON)
      throw businessRule(
        'VALUE_TOO_LARGE',
        `A setting value may be at most ${MAX_SETTING_JSON} characters as JSON`,
      );
    const value = dto.value as Prisma.InputJsonValue;
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.hospitalSetting.findUnique({ where: { key } });
      let row: HospitalSetting;
      if (current) {
        if (dto.version === undefined)
          throw validationFailed(
            'version is required to change an existing setting',
          );
        ensureVersion(current, dto.version);
        const res = await tx.hospitalSetting.updateMany({
          where: { key, rowVersion: dto.version },
          data: {
            value,
            description: dto.description ?? current.description,
            updatedBy: actor.userId,
            rowVersion: { increment: 1 },
          },
        });
        ensureUpdated(res.count);
        row = await tx.hospitalSetting.findUniqueOrThrow({ where: { key } });
      } else {
        row = await tx.hospitalSetting.create({
          data: {
            key,
            value,
            description: dto.description ?? null,
            updatedBy: actor.userId,
          },
        });
      }
      await writeAudit(tx, {
        ...auditActor(actor),
        action: current ? 'SETTING_CHANGED' : 'SETTING_CREATED',
        resourceType: 'hospital_setting',
        resourceId: key,
        outcome: 'SUCCESS',
        detail: { from: current?.value ?? null, to: dto.value },
      });
      return toSetting(row);
    });
  }

  // ---------------- reference codes ----------------

  async createCode(
    dto: CreateReferenceCodeDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<ReferenceCodeResponseDto> {
    const code = dto.code.toUpperCase();
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /reference-codes',
        request: dto,
      },
      async (tx) => {
        const exists = await tx.referenceCode.findUnique({
          where: { system_code: { system: dto.system, code } },
        });
        if (exists)
          throw conflict('DUPLICATE', `${dto.system} ${code} already exists`, {
            id: exists.id,
          });
        const r = await tx.referenceCode.create({
          data: {
            system: dto.system,
            code,
            nameAr: dto.nameAr,
            nameEn: dto.nameEn ?? null,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'REFERENCE_CODE_CREATED',
          resourceType: 'reference_code',
          resourceId: r.id,
          outcome: 'SUCCESS',
          detail: { system: r.system, code },
        });
        return toRef(r);
      },
    );
  }

  async listCodes(
    q: ReferenceCodeQueryDto,
  ): Promise<PageDto<ReferenceCodeResponseDto>> {
    const where: Prisma.ReferenceCodeWhereInput = {
      system: q.system,
      active: q.active,
      ...(q.q
        ? {
            OR: [
              { code: contains(q.q) },
              { nameAr: contains(q.q) },
              { nameEn: contains(q.q) },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.referenceCode.findMany({
        where,
        orderBy: parseSort(
          q.sort,
          { system: 'system', code: 'code', nameAr: 'nameAr' },
          [{ system: 'asc' }, { code: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.referenceCode.count({ where }),
    ]);
    return toPage(rows.map(toRef), total, q);
  }

  async systems(): Promise<ReferenceSystemDto[]> {
    const [all, active] = await Promise.all([
      this.prisma.referenceCode.groupBy({
        by: ['system'],
        _count: { _all: true },
        orderBy: { system: 'asc' },
      }),
      this.prisma.referenceCode.groupBy({
        by: ['system'],
        where: { active: true },
        _count: { _all: true },
        orderBy: { system: 'asc' },
      }),
    ]);
    return all.map((s) => ({
      system: s.system,
      total: s._count._all,
      active: active.find((a) => a.system === s.system)?._count._all ?? 0,
    }));
  }

  async getCode(id: string): Promise<ReferenceCodeResponseDto> {
    const r = await this.prisma.referenceCode.findUnique({ where: { id } });
    if (!r) throw notFound('Reference code', id);
    return toRef(r);
  }

  /** Codes are never deleted (old records point to them): retire them with active=false. */
  async updateCode(
    id: string,
    dto: UpdateReferenceCodeDto,
    actor: Actor,
  ): Promise<ReferenceCodeResponseDto> {
    const { version, ...changes } = dto;
    const changed = Object.entries(changes).filter(([, v]) => v !== undefined);
    if (changed.length === 0)
      throw businessRule(
        'NOTHING_TO_UPDATE',
        'Send at least one field to change',
      );
    if (changes.nameAr === null)
      throw validationFailed('nameAr cannot be empty');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.referenceCode.findUnique({ where: { id } });
      if (!r) throw notFound('Reference code', id);
      ensureVersion(r, version);
      const res = await tx.referenceCode.updateMany({
        where: { id, rowVersion: version },
        data: { ...Object.fromEntries(changed), rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'REFERENCE_CODE_UPDATED',
        resourceType: 'reference_code',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      return toRef(await tx.referenceCode.findUniqueOrThrow({ where: { id } }));
    });
  }
}
