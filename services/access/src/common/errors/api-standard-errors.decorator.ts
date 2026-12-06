import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ErrorResponseDto } from './error-response.dto';

/** Documents the standard error responses on an endpoint. Pass the codes that can really happen. */
export function ApiStandardErrors(...statuses: number[]) {
  const all = statuses.length ? statuses : [400, 401, 403, 404, 409, 422, 500];
  const text: Record<number, string> = {
    400: 'VALIDATION_FAILED: the request does not match the expected shape',
    401: 'UNAUTHENTICATED: missing, invalid or expired token',
    403: 'FORBIDDEN: the token lacks the required permission',
    404: 'NOT_FOUND: the record does not exist',
    409: 'CONFLICT: stale version, duplicate value or idempotency key reused with another request',
    422: 'BUSINESS_RULE: a domain rule refused the action (see reason)',
    500: 'INTERNAL: unexpected error',
  };
  // One realistic example per status, so Swagger does not show the same stock example everywhere.
  const example = (statusCode: number, code: string, message: string, reason?: string, details?: unknown) => ({
    statusCode,
    code,
    ...(reason ? { reason } : {}),
    message,
    ...(details !== undefined ? { details } : {}),
    correlationId: '33864d84-1c73-4961-a465-94c980e25f2d',
  });
  const examples: Record<number, unknown> = {
    400: example(400, 'VALIDATION_FAILED', 'Validation failed', undefined, ['fullNameAr must be longer than or equal to 1 characters']),
    401: example(401, 'UNAUTHENTICATED', 'Authentication is required'),
    403: example(403, 'FORBIDDEN', 'Missing permission', undefined, { missing: ['access.patient.write'] }),
    404: example(404, 'NOT_FOUND', 'Patient 01a245df-5e7e-77a9-a41e-ebd5fd01e880 was not found'),
    409: example(409, 'CONFLICT', 'The record was changed by someone else. Reload it and try again', 'VERSION_STALE', { currentVersion: 2 }),
    422: example(422, 'BUSINESS_RULE', 'The patient cannot leave yet', 'DEPARTURE_BLOCKED', { blockers: ['FINANCIAL_CLEARANCE'] }),
    500: example(500, 'INTERNAL', 'An unexpected error occurred'),
  };
  return applyDecorators(
    ...all.map((status) =>
      ApiResponse({ status, description: text[status] ?? 'Error', type: ErrorResponseDto, example: examples[status] }),
    ),
  );
}
