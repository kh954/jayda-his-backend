import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { conflict, validationFailed } from '../errors/app.exception';
import type { Tx } from '../events/transaction-helpers';

export interface IdempotencyOptions {
  /** Value of the Idempotency-Key header */
  key: string | undefined;
  userId: string;
  /** Name of the operation, e.g. "POST /goods-receipts" */
  operation: string;
  /** The request body (hashed to detect a reused key with different content) */
  request: unknown;
  ttlHours?: number;
}

/**
 * Makes a creating POST safe to repeat.
 * Runs `work` inside ONE database transaction. If the same key + user + operation was already
 * completed, returns the stored response and does NOT run `work` again.
 * The response must be JSON-safe (use decimal strings for money and quantities).
 * Two simultaneous requests with the same key: the second fails with 409 DUPLICATE; the client retries and gets the stored response.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async execute<T>(
    opts: IdempotencyOptions,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    if (!opts.key)
      throw validationFailed('The Idempotency-Key header is required');
    const requestHash = createHash('sha256')
      .update(JSON.stringify(opts.request ?? null))
      .digest('hex');

    return this.prisma.$transaction(async (tx: Tx) => {
      const existing = await tx.idempotencyKey.findUnique({
        where: {
          key_userId_operation: {
            key: opts.key as string,
            userId: opts.userId,
            operation: opts.operation,
          },
        },
      });
      if (existing && existing.expiresAt > new Date()) {
        if (existing.requestHash !== requestHash) {
          throw conflict(
            'IDEMPOTENCY_MISMATCH',
            'This Idempotency-Key was already used with a different request',
          );
        }
        return existing.response as T;
      }
      if (existing) {
        await tx.idempotencyKey.delete({ where: { id: existing.id } }); // expired key: housekeeping, not business data
      }
      const result = await work(tx);
      await tx.idempotencyKey.create({
        data: {
          key: opts.key as string,
          userId: opts.userId,
          operation: opts.operation,
          requestHash,
          response: result as Prisma.InputJsonValue,
          expiresAt: new Date(Date.now() + (opts.ttlHours ?? 24) * 3600_000),
        },
      });
      return result;
    });
  }
}
