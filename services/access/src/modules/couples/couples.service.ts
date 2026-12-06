import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, conflict, notFound, validationFailed } from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { formatDateOnly, parseDateOnly } from '../../common/utils/date-only';
import { requireLivePatient } from '../../common/utils/patients';
import { ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import type { Couple, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CoupleQueryDto, CoupleResponseDto, CreateCoupleDto, UpdateCoupleDto } from './dto/couples.dto';

function toView(c: Couple): CoupleResponseDto {
  return {
    id: c.id,
    femalePatientId: c.femalePatientId,
    malePatientId: c.malePatientId,
    marriageDate: c.marriageDate ? formatDateOnly(c.marriageDate) : null,
    infertilityYears: c.infertilityYears,
    status: c.status,
    createdAt: iso(c.createdAt),
    updatedAt: iso(c.updatedAt),
    version: c.rowVersion,
  };
}

/** A marriage date must be a real date that is not in the future. */
function marriageDateOf(text: string): Date {
  const d = parseDateOnly(text);
  if (!d) throw validationFailed('Validation failed', ['marriageDate is not a real calendar date']);
  if (d.getTime() > Date.now()) throw validationFailed('Validation failed', ['marriageDate cannot be in the future']);
  return d;
}

@Injectable()
export class CouplesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  create(dto: CreateCoupleDto, actor: Actor, key: string | undefined): Promise<CoupleResponseDto> {
    if (dto.femalePatientId === dto.malePatientId) {
      throw businessRule('SAME_PATIENT', 'The wife and the husband must be two different patients');
    }
    const marriageDate = dto.marriageDate ? marriageDateOf(dto.marriageDate) : null;
    return this.idempotency.execute({ key, userId: actor.userId, operation: 'POST /couples', request: dto }, async (tx) => {
      const wife = await requireLivePatient(tx, dto.femalePatientId);
      const husband = await requireLivePatient(tx, dto.malePatientId);
      if (wife.sex !== 'FEMALE') throw businessRule('PATIENT_SEX_MISMATCH', 'femalePatientId must be a FEMALE patient', { field: 'femalePatientId' });
      if (husband.sex !== 'MALE') throw businessRule('PATIENT_SEX_MISMATCH', 'malePatientId must be a MALE patient', { field: 'malePatientId' });
      const same = await tx.couple.findFirst({
        where: { femalePatientId: dto.femalePatientId, malePatientId: dto.malePatientId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (same) throw conflict('DUPLICATE', 'These two patients already have an active couple record', { coupleId: same.id });
      const row = await tx.couple.create({
        data: { femalePatientId: dto.femalePatientId, malePatientId: dto.malePatientId, marriageDate, infertilityYears: dto.infertilityYears },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'COUPLE_CREATED',
        resourceType: 'couple',
        resourceId: row.id,
        patientId: dto.femalePatientId,
        outcome: 'SUCCESS',
        detail: { malePatientId: dto.malePatientId },
      });
      return toView(row);
    });
  }

  async getOne(id: string): Promise<CoupleResponseDto> {
    const row = await this.prisma.couple.findUnique({ where: { id } });
    if (!row) throw notFound('Couple', id);
    return toView(row);
  }

  async search(q: CoupleQueryDto): Promise<PageDto<CoupleResponseDto>> {
    const where: Prisma.CoupleWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.patientId) where.OR = [{ femalePatientId: q.patientId }, { malePatientId: q.patientId }];
    const [rows, total] = await Promise.all([
      this.prisma.couple.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...skipTake(q) }),
      this.prisma.couple.count({ where }),
    ]);
    return toPage(rows.map(toView), total, q);
  }

  update(id: string, dto: UpdateCoupleDto, actor: Actor): Promise<CoupleResponseDto> {
    const { version, ...rest } = dto;
    const changed = Object.entries(rest).filter(([, v]) => v !== undefined);
    if (changed.length === 0) throw businessRule('NOTHING_TO_UPDATE', 'Send at least one field to change');
    const data: Prisma.CoupleUpdateManyMutationInput = {};
    if (dto.marriageDate !== undefined) data.marriageDate = dto.marriageDate === null ? null : marriageDateOf(dto.marriageDate);
    if (dto.infertilityYears !== undefined) data.infertilityYears = dto.infertilityYears;
    if (dto.status !== undefined) data.status = dto.status;
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.couple.findUnique({ where: { id } });
      if (!cur) throw notFound('Couple', id);
      ensureVersion(cur, version);
      if (dto.status === 'ACTIVE' && cur.status !== 'ACTIVE') {
        const other = await tx.couple.findFirst({
          where: { femalePatientId: cur.femalePatientId, malePatientId: cur.malePatientId, status: 'ACTIVE', id: { not: id } },
          select: { id: true },
        });
        if (other) throw conflict('DUPLICATE', 'These two patients already have another active couple record', { coupleId: other.id });
      }
      ensureUpdated((await tx.couple.updateMany({ where: { id, rowVersion: version }, data: { ...data, rowVersion: { increment: 1 } } })).count);
      const row = await tx.couple.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'COUPLE_UPDATED',
        resourceType: 'couple',
        resourceId: id,
        patientId: row.femalePatientId,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      return toView(row);
    });
  }
}
