import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, notFound } from '../../common/errors/app.exception';
import { writeAudit, writeOutbox } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toPatientView } from '../patients/patient-view';
import { MergeLogQueryDto, MergeLogResponseDto, MergePatientsDto, MergeResultDto } from './dto/patient-merge.dto';

@Injectable()
export class PatientMergeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /**
   * Merge a duplicate patient into the real one.
   * What moves: the duplicate's identifiers, related persons (and links that pointed at it) and visits go to the kept patient.
   * What stays: the duplicate row itself (status MERGED, `merged_into_id` set), its national id, and a full snapshot in the merge log.
   * Blocked while the duplicate has an OPEN visit or an ACTIVE couple: staff resolve those first (422 MERGE_BLOCKED).
   * Other services keep the duplicate's id; they learn about the merge from the PatientMerged event.
   */
  merge(dto: MergePatientsDto, actor: Actor, key: string | undefined): Promise<MergeResultDto> {
    if (dto.keptId === dto.mergedId) throw businessRule('SAME_PATIENT', 'A patient cannot be merged into itself');
    return this.idempotency.execute({ key, userId: actor.userId, operation: 'POST /patients/merge', request: dto }, async (tx) => {
      const kept = await tx.patient.findUnique({ where: { id: dto.keptId } });
      if (!kept) throw notFound('Patient', dto.keptId);
      const dup = await tx.patient.findUnique({ where: { id: dto.mergedId }, include: { identifiers: true, relatedPersons: true } });
      if (!dup) throw notFound('Patient', dto.mergedId);
      for (const p of [kept, dup]) {
        if (p.status === 'MERGED') throw businessRule('INVALID_STATE', 'A patient that was already merged cannot take part in another merge', { patientId: p.id, mergedIntoId: p.mergedIntoId });
      }
      ensureVersion(dup, dto.mergedVersion);

      const [openVisits, activeCouples] = await Promise.all([
        tx.visit.findMany({ where: { patientId: dup.id, status: 'OPEN' }, select: { id: true } }),
        tx.couple.findMany({ where: { status: 'ACTIVE', OR: [{ femalePatientId: dup.id }, { malePatientId: dup.id }] }, select: { id: true } }),
      ]);
      if (openVisits.length || activeCouples.length) {
        throw businessRule('MERGE_BLOCKED', 'Close the open visits and end the active couples of the duplicate first', {
          openVisitIds: openVisits.map((v) => v.id),
          activeCoupleIds: activeCouples.map((c) => c.id),
        });
      }

      // 1. Snapshot first, while the duplicate is still untouched.
      const snapshot = JSON.parse(JSON.stringify({ patient: toPatientView(dup), identifiers: dup.identifiers, relatedPersons: dup.relatedPersons })) as Prisma.InputJsonObject;

      // 2. Move what belongs to the person.
      const identifiers = (await tx.patientIdentifier.updateMany({ where: { patientId: dup.id }, data: { patientId: kept.id, rowVersion: { increment: 1 } } })).count;
      const relatedPersons = (await tx.relatedPerson.updateMany({ where: { patientId: dup.id }, data: { patientId: kept.id, rowVersion: { increment: 1 } } })).count;
      await tx.relatedPerson.updateMany({ where: { linkedPatientId: dup.id }, data: { linkedPatientId: kept.id } });
      // A moved person must not end up linked to its own owner.
      await tx.relatedPerson.updateMany({ where: { patientId: kept.id, linkedPatientId: kept.id }, data: { linkedPatientId: null } });
      const visits = (await tx.visit.updateMany({ where: { patientId: dup.id }, data: { patientId: kept.id, rowVersion: { increment: 1 } } })).count;

      // 3. Mark the duplicate. Guarded by version, so a concurrent edit of the duplicate makes this fail with 409.
      ensureUpdated(
        (await tx.patient.updateMany({ where: { id: dup.id, rowVersion: dto.mergedVersion }, data: { status: 'MERGED', mergedIntoId: kept.id, rowVersion: { increment: 1 } } })).count,
      );

      // 4. Log, audit, event.
      const log = await tx.patientMergeLog.create({ data: { keptId: kept.id, mergedId: dup.id, mergedBy: actor.userId, snapshot } });
      await writeAudit(tx, {
        ...auditActor(actor), action: 'PATIENT_MERGED', resourceType: 'patient', resourceId: kept.id, patientId: kept.id, outcome: 'SUCCESS',
        detail: { mergedId: dup.id, identifiers, relatedPersons, visits },
      });
      await writeOutbox(tx, {
        aggregateType: 'patient', aggregateId: kept.id, eventType: 'PatientMerged',
        payload: { keptId: kept.id, mergedId: dup.id, keptMrn: kept.mrn, mergedMrn: dup.mrn, occurredAt: log.at.toISOString() },
      });
      const keptNow = await tx.patient.findUniqueOrThrow({ where: { id: kept.id } });
      return { id: log.id, keptId: kept.id, mergedId: dup.id, at: iso(log.at), moved: { identifiers, relatedPersons, visits }, kept: toPatientView(keptNow) };
    });
  }

  async list(q: MergeLogQueryDto): Promise<PageDto<MergeLogResponseDto>> {
    const where: Prisma.PatientMergeLogWhereInput = {};
    if (q.keptId) where.keptId = q.keptId;
    if (q.mergedId) where.mergedId = q.mergedId;
    const [rows, total] = await Promise.all([
      this.prisma.patientMergeLog.findMany({ where, orderBy: [{ at: 'desc' }, { id: 'asc' }], ...skipTake(q) }),
      this.prisma.patientMergeLog.count({ where }),
    ]);
    return toPage(
      rows.map((r) => ({ id: r.id, keptId: r.keptId, mergedId: r.mergedId, mergedBy: r.mergedBy, at: iso(r.at), snapshot: r.snapshot as Record<string, unknown> })),
      total,
      q,
    );
  }
}
