import { createHash } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client';

/** The Prisma client inside `prisma.$transaction(async (tx) => { ... })`. */
export type Tx = Prisma.TransactionClient;

export interface AuditInput {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string; // e.g. DISPENSE_ISSUED
  resourceType: string; // e.g. dispense_voucher
  resourceId?: string | null;
  patientId?: string | null;
  ip?: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
  /** Anything worth hashing. Never store patient data in the audit row itself. */
  detail?: unknown;
}

/**
 * Writes one audit row inside the caller's transaction, chained to the previous row by hash.
 * Call it from the same `$transaction` as the data change.
 */
export async function writeAudit(tx: Tx, input: AuditInput): Promise<void> {
  // platform change (to report to the template owner): serialise audit writers so two concurrent
  // transactions cannot both chain to the same previous row, and keep `at` strictly increasing so the
  // chain order is unambiguous when verifying. The lock is released at commit/rollback.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(7311001)`;
  const last = await tx.auditEvent.findFirst({
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    select: { hash: true, at: true },
  });
  const now = new Date();
  const at =
    last && last.at.getTime() >= now.getTime()
      ? new Date(last.at.getTime() + 1)
      : now;
  const detailHash =
    input.detail === undefined ? null : sha256(JSON.stringify(input.detail));
  const prevHash = last?.hash ?? null;
  const hash = sha256(
    JSON.stringify([
      prevHash,
      at.toISOString(),
      input.actorUserId ?? null,
      input.action,
      input.resourceType,
      input.resourceId ?? null,
      input.outcome,
      detailHash,
    ]),
  );
  await tx.auditEvent.create({
    data: {
      at,
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      patientId: input.patientId ?? null,
      ip: input.ip ?? null,
      outcome: input.outcome,
      detailHash,
      prevHash,
      hash,
    },
  });
}

export interface OutboxInput {
  aggregateType: string; // e.g. dispense_voucher
  aggregateId: string; // uuid
  eventType: string; // PascalCase past tense, from docs/event-catalogue.md, e.g. ItemDispensed
  payload: Prisma.InputJsonValue;
  schemaVersion?: number;
}

/** Writes an event row in the SAME transaction as the data change. Nothing publishes it in this phase. */
export async function writeOutbox(tx: Tx, input: OutboxInput): Promise<void> {
  await tx.outboxEvent.create({
    data: {
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      schemaVersion: input.schemaVersion ?? 1,
      payload: input.payload,
    },
  });
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
