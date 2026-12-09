import { Injectable } from '@nestjs/common';
import { businessRule, notFound } from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { requireLivePatient } from '../../common/utils/patients';
import { ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import type { RelatedPerson } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateRelatedPersonDto, RelatedPersonResponseDto, UpdateRelatedPersonDto } from './dto/related-persons.dto';

function toView(r: RelatedPerson): RelatedPersonResponseDto {
  return {
    id: r.id,
    patientId: r.patientId,
    relation: r.relation,
    fullName: r.fullName,
    nationalId: r.nationalId,
    phone: r.phone,
    isGuarantor: r.isGuarantor,
    isConsentSignatory: r.isConsentSignatory,
    linkedPatientId: r.linkedPatientId,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    version: r.rowVersion,
  };
}

@Injectable()
export class RelatedPersonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** The linked patient (if any) must exist and must not be the patient themselves. */
  private async checkLink(tx: Pick<PrismaService, 'patient'>, patientId: string, linkedPatientId: string | null | undefined) {
    if (!linkedPatientId) return;
    if (linkedPatientId === patientId) {
      throw businessRule('SELF_LINK', 'A patient cannot be linked to themselves');
    }
    const other = await tx.patient.findUnique({ where: { id: linkedPatientId }, select: { id: true } });
    if (!other) throw businessRule('LINKED_PATIENT_NOT_FOUND', 'The linked patient does not exist', { linkedPatientId });
  }

  create(patientId: string, dto: CreateRelatedPersonDto, actor: Actor, key: string | undefined): Promise<RelatedPersonResponseDto> {
    return this.idempotency.execute(
      { key, userId: actor.userId, operation: `POST /patients/${patientId}/related-persons`, request: dto },
      async (tx) => {
        await requireLivePatient(tx, patientId);
        await this.checkLink(tx, patientId, dto.linkedPatientId);
        const row = await tx.relatedPerson.create({
          data: {
            patientId,
            relation: dto.relation,
            fullName: dto.fullName,
            nationalId: dto.nationalId,
            phone: dto.phone,
            isGuarantor: dto.isGuarantor ?? false,
            isConsentSignatory: dto.isConsentSignatory ?? false,
            linkedPatientId: dto.linkedPatientId,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'RELATED_PERSON_ADDED',
          resourceType: 'related_person',
          resourceId: row.id,
          patientId,
          outcome: 'SUCCESS',
          detail: { relation: dto.relation },
        });
        return toView(row);
      },
    );
  }

  async list(patientId: string): Promise<RelatedPersonResponseDto[]> {
    const patient = await this.prisma.patient.findUnique({ where: { id: patientId }, select: { id: true } });
    if (!patient) throw notFound('Patient', patientId);
    const rows = await this.prisma.relatedPerson.findMany({ where: { patientId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map(toView);
  }

  update(patientId: string, id: string, dto: UpdateRelatedPersonDto, actor: Actor): Promise<RelatedPersonResponseDto> {
    const { version, ...rest } = dto;
    const changed = Object.entries(rest).filter(([, v]) => v !== undefined);
    if (changed.length === 0) throw businessRule('NOTHING_TO_UPDATE', 'Send at least one field to change');
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.relatedPerson.findFirst({ where: { id, patientId } });
      if (!cur) throw notFound('Related person', id);
      ensureVersion(cur, version);
      await this.checkLink(tx, patientId, dto.linkedPatientId);
      ensureUpdated(
        (await tx.relatedPerson.updateMany({ where: { id, rowVersion: version }, data: { ...Object.fromEntries(changed), rowVersion: { increment: 1 } } })).count,
      );
      const row = await tx.relatedPerson.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'RELATED_PERSON_UPDATED',
        resourceType: 'related_person',
        resourceId: id,
        patientId,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      return toView(row);
    });
  }
}
