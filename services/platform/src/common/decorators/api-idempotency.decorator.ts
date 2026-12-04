import { applyDecorators, ParseUUIDPipe } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';

/** Documents the required Idempotency-Key header on a creating POST. */
export const ApiIdempotencyKey = () =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description:
        'Unique value per new request (for example a UUID). Repeating the same key returns the first response without doing the work twice.',
      example: '7f1d7f2e-8a4b-4c1e-9b7a-3f2e1d0c9b8a',
    }),
  );

/** Validates a UUID path parameter (400 VALIDATION_FAILED otherwise). */
export const UuidParam = () => new ParseUUIDPipe({ version: undefined });
