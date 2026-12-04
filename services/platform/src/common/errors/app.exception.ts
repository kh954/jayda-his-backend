import { HttpException } from '@nestjs/common';

/** The stable error families. The list lives in docs/error-codes.md. */
export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'BUSINESS_RULE'
  | 'INTERNAL';

/**
 * Throw this (or one of the helpers below) from your services.
 * The global exception filter turns it into the one error body every service returns.
 */
export class AppException extends HttpException {
  constructor(
    status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly reason?: string,
    public readonly details?: unknown,
  ) {
    super({ code, reason, message, details }, status);
  }
}

export const unauthenticated = (message = 'Authentication is required') =>
  new AppException(401, 'UNAUTHENTICATED', message);

export const forbidden = (
  message = 'You do not have permission to do this',
  details?: unknown,
) => new AppException(403, 'FORBIDDEN', message, undefined, details);

export const validationFailed = (message: string, details?: unknown) =>
  new AppException(400, 'VALIDATION_FAILED', message, undefined, details);

export const notFound = (resource: string, id?: string) =>
  new AppException(
    404,
    'NOT_FOUND',
    id ? `${resource} ${id} was not found` : `${resource} was not found`,
  );

/** reason examples: VERSION_STALE, IDEMPOTENCY_MISMATCH, DUPLICATE */
export const conflict = (reason: string, message: string, details?: unknown) =>
  new AppException(409, 'CONFLICT', message, reason, details);

/** reason examples: INVALID_STATE, INSUFFICIENT_STOCK, BATCH_EXPIRED */
export const businessRule = (
  reason: string,
  message: string,
  details?: unknown,
) => new AppException(422, 'BUSINESS_RULE', message, reason, details);
