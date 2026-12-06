import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, conflict, notFound, validationFailed } from '../../common/errors/app.exception';
import { writeAudit, writeOutbox } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { formatDateOnly, parseDateOnly } from '../../common/utils/date-only';
import { parseNationalId } from '../../common/utils/national-id';
import { contains, ensureUpdated, ensureVersion, parseSort } from '../../common/utils/query';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreatePatientDto, PatientQueryDto, PatientResponseDto, UpdatePatientDto } from './dto/patients.dto';
import { toPatientView } from './patient-view';

/** API sort name -> Prisma field name. Anything else is rejected with 400. */
const SORT_FIELDS: Record<string, string> = {
  fullNameAr: 'fullNameAr',
  fullNameEn: 'fullNameEn',
  mrn: 'mrn',
  birthDate: 'birthDate',
  createdAt: 'createdAt',
};

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /**
   * Register a patient. Rules:
   *  - With a national id: birth date and sex are DERIVED from it. If the client also sent
   *    them and they disagree -> 422 NATIONAL_ID_MISMATCH. A bad id -> 422 INVALID_NATIONAL_ID.
   *  - Without a national id: `sex` is required and birthDate (if any) must be a real past date.
   * The MRN, status, timestamps and version come from database defaults, not from here.
   * Safe to repeat: the Idempotency-Key makes a retry return the first response.
   * The row, its audit_event and its PatientRegistered outbox_event are written in ONE transaction.
   */
  async create(
    dto: CreatePatientDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<PatientResponseDto> {
    // Rules that need no database run first, outside the transaction.
    const { birthDate, sex } = this.resolveIdentity(dto);

    return this.idempotency.execute(
      { key, userId: actor.userId, operation: 'POST /patients', request: dto },
      async (tx) => {
        if (dto.nationalId) {
          const same = await tx.patient.findUnique({
            where: { nationalId: dto.nationalId },
            select: { id: true },
          });
          if (same) {
            throw conflict('DUPLICATE', 'A patient with this national id already exists', {
              field: 'nationalId',
            });
          }
        }
        const row = await tx.patient.create({
          data: {
            fullNameAr: dto.fullNameAr,
            fullNameEn: dto.fullNameEn,
            nationalId: dto.nationalId,
            birthDate,
            sex,
            nationality: dto.nationality,
            religion: dto.religion,
            maritalStatus: dto.maritalStatus,
            bloodGroup: dto.bloodGroup,
            phone: dto.phone,
            whatsapp: dto.whatsapp,
            email: dto.email,
            address: dto.address,
            governorate: dto.governorate,
            occupation: dto.occupation,
            referralSource: dto.referralSource,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'PATIENT_REGISTERED',
          resourceType: 'patient',
          resourceId: row.id,
          patientId: row.id,
          outcome: 'SUCCESS',
          detail: { mrn: row.mrn },
        });
        await writeOutbox(tx, {
          aggregateType: 'patient',
          aggregateId: row.id,
          eventType: 'PatientRegistered',
          // Minimum payload from docs/event-catalogue.md: ids, mrn and a name snapshot.
          payload: {
            patientId: row.id,
            mrn: row.mrn,
            fullNameAr: row.fullNameAr,
            fullNameEn: row.fullNameEn,
            occurredAt: row.createdAt.toISOString(),
          },
        });
        return toPatientView(row);
      },
    );
  }

  /**
   * Change some fields of a patient. `version` must be the one the client last read:
   * if someone else saved in between we answer 409 VERSION_STALE instead of overwriting their work.
   */
  async update(id: string, dto: UpdatePatientDto, actor: Actor): Promise<PatientResponseDto> {
    const { version, ...rest } = dto;
    const changed = Object.entries(rest).filter(([, v]) => v !== undefined);
    if (changed.length === 0) {
      throw businessRule('NOTHING_TO_UPDATE', 'Send at least one field to change');
    }
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.patient.findUnique({ where: { id } });
      if (!cur) throw notFound('Patient', id);
      if (cur.status === 'MERGED') {
        throw businessRule('INVALID_STATE', 'A merged patient cannot be edited. Edit the record it was merged into', {
          mergedIntoId: cur.mergedIntoId,
        });
      }
      ensureVersion(cur, version);
      // Guarded update: matches only if the version is STILL the one we read. 0 rows = we lost a race.
      ensureUpdated(
        (
          await tx.patient.updateMany({
            where: { id, rowVersion: version },
            data: { ...Object.fromEntries(changed), rowVersion: { increment: 1 } },
          })
        ).count,
      );
      const row = await tx.patient.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'PATIENT_UPDATED',
        resourceType: 'patient',
        resourceId: id,
        patientId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) }, // field NAMES only, never the values
      });
      // No outbox event: docs/event-catalogue.md defines no "patient updated" event. Not invented here.
      return toPatientView(row);
    });
  }

  async getOne(id: string): Promise<PatientResponseDto> {
    const row = await this.prisma.patient.findUnique({ where: { id } });
    if (!row) throw notFound('Patient', id);
    return toPatientView(row);
  }

  async search(q: PatientQueryDto): Promise<PageDto<PatientResponseDto>> {
    const where: Prisma.PatientWhereInput = {
      // Merged duplicates are hidden unless the caller asks for a status explicitly.
      status: q.status ? q.status : { not: 'MERGED' },
    };
    if (q.q) {
      where.OR = [{ fullNameAr: contains(q.q) }, { fullNameEn: contains(q.q) }];
    }
    if (q.nationalId) where.nationalId = q.nationalId;
    if (q.mrn) where.mrn = { equals: q.mrn, mode: 'insensitive' };
    if (q.phone) where.phone = q.phone;
    if (q.identifier) where.identifiers = { some: { value: q.identifier } };

    // `id` is the tie-breaker so pages never overlap when the sort column has equal values.
    const orderBy = [
      ...parseSort(q.sort, SORT_FIELDS, [{ createdAt: 'desc' }]),
      { id: 'asc' as const },
    ];

    const [rows, total] = await Promise.all([
      this.prisma.patient.findMany({ where, orderBy, ...skipTake(q) }),
      this.prisma.patient.count({ where }),
    ]);
    return toPage(rows.map((r) => toPatientView(r)), total, q);
  }

  /** Works out birth date and sex from the national id or the client's fields. See create(). */
  private resolveIdentity(dto: CreatePatientDto): { birthDate: Date | null; sex: NonNullable<CreatePatientDto['sex']> } {
    const today = new Date();
    const sentBirth = dto.birthDate ? parseDateOnly(dto.birthDate) : null;
    if (dto.birthDate && !sentBirth) {
      throw validationFailed('Validation failed', ['birthDate is not a real calendar date']);
    }

    if (dto.nationalId) {
      const parsed = parseNationalId(dto.nationalId, today);
      if (!parsed) {
        throw businessRule('INVALID_NATIONAL_ID', 'The national id is not valid');
      }
      if ((sentBirth && formatDateOnly(sentBirth) !== parsed.birthDate) || (dto.sex && dto.sex !== parsed.sex)) {
        throw businessRule('NATIONAL_ID_MISMATCH', 'Birth date or sex does not match the national id', {
          fromNationalId: { birthDate: parsed.birthDate, sex: parsed.sex },
        });
      }
      return { birthDate: parseDateOnly(parsed.birthDate), sex: parsed.sex };
    }

    if (!dto.sex) {
      throw validationFailed('Validation failed', ['sex is required when there is no national id']);
    }
    if (sentBirth && sentBirth.getTime() > today.getTime()) {
      throw validationFailed('Validation failed', ['birthDate cannot be in the future']);
    }
    return { birthDate: sentBirth, sex: dto.sex };
  }
}
