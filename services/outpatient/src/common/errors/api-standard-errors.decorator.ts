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
  return applyDecorators(
    ...all.map((status) =>
      ApiResponse({
        status,
        description: text[status] ?? 'Error',
        type: ErrorResponseDto,
      }),
    ),
  );
}
