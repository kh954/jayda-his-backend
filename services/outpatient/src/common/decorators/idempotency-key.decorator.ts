import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** Reads the Idempotency-Key header. Pair it with @ApiHeader on the endpoint. */
export const IdempotencyKey = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): string | undefined => {
    return (
      ctx.switchToHttp().getRequest<Request>().header('idempotency-key') ??
      undefined
    );
  },
);
