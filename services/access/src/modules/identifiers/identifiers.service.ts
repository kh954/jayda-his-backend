import { Injectable } from '@nestjs/common';
import { businessRule, conflict, notFound } from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { requireLivePatient } from '../../common/utils/patients';
import { ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import type { PatientIdentifier } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateIdentifierDto, IdentifierResponseDto, UpdateIdentifierDto } from './dto/identifiers.dto';

function toView(r: PatientIdentifier): IdentifierResponseDto {
  return {
    id: r.id,
    patientId: r.patientId,
    system: r.system,
    value: r.value,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    version: r.rowVersion,
  };
}

@Injectable()
export class IdentifiersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  create(patientId: string, dto: CreateIdentifierDto, actor: Actor, key: string | undefined): Promise<IdentifierResponseDto> {
    return this.idempotency.execute(
      { key, userId: actor.userId, operation: `POST /patients/${patientId}/identifiers`, request: dto },
      async (tx) => {
        await requireLivePatient(tx, patientId);
        const same = await tx.patientIdentifier.findUnique({
          where: { system_value: { system: dto.system, value: dto.value } },
          select: { id: true },
        });
        if (same) {
          throw conflict('DUPLICATE', 'This identifier already exists in that system', { field: 'value', system: dto.system });
        }
        const row = await tx.patientIdentifier.create({ data: { patientId, system: dto.system, value: dto.value } });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'PATIENT_IDENTIFIER_ADDED',
          resourceType: 'patient_identifier',
          resourceId: row.id,
          patientId,
          outcome: 'SUCCESS',
          detail: { system: dto.system },
        });
        return toView(row);
      },
    );
  }

  async list(patientId: string): Promise<IdentifierResponseDto[]> {
    const patient = await this.prisma.patient.findUnique({ where: { id: patientId }, select: { id: true } });
    if (!patient) throw notFound('Patient', patientId);
    const rows = await this.prisma.patientIdentifier.findMany({ where: { patientId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map(toView);
  }

  update(patientId: string, id: string, dto: UpdateIdentifierDto, actor: Actor): Promise<IdentifierResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.patientIdentifier.findFirst({ where: { id, patientId } });
      if (!cur) throw notFound('Patient identifier', id);
      ensureVersion(cur, dto.version);
      if (dto.value === cur.value) throw businessRule('NOTHING_TO_UPDATE', 'The value is the same as the stored one');
      const clash = await tx.patientIdentifier.findUnique({
        where: { system_value: { system: cur.system, value: dto.value } },
        select: { id: true },
      });
      if (clash) throw conflict('DUPLICATE', 'This identifier already exists in that system', { field: 'value', system: cur.system });
      ensureUpdated(
        (await tx.patientIdentifier.updateMany({ where: { id, rowVersion: dto.version }, data: { value: dto.value, rowVersion: { increment: 1 } } })).count,
      );
      const row = await tx.patientIdentifier.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'PATIENT_IDENTIFIER_UPDATED',
        resourceType: 'patient_identifier',
        resourceId: id,
        patientId,
        outcome: 'SUCCESS',
        detail: { system: cur.system },
      });
      return toView(row);
    });
  }
}
