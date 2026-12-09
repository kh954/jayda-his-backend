import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '../guards/auth.types';

/** Who is acting and from where. Passed from controllers to services for audit rows. */
export interface Actor {
  userId: string;
  staffId: string | null;
  roles: string[];
  permissions: string[];
  ip: string | null;
}

/** Injects the current user plus the client IP. Use on authenticated routes. */
export const CurrentActor = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): Actor => {
    const req = ctx.switchToHttp().getRequest<Request & { user: AuthUser }>();
    return {
      userId: req.user.sub,
      staffId: req.user.staffId,
      roles: req.user.roles,
      permissions: req.user.permissions,
      ip: req.ip ?? null,
    };
  },
);

/** Injects only the client IP (for public routes such as login). */
export const ClientIp = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): string | null => {
    return ctx.switchToHttp().getRequest<Request>().ip ?? null;
  },
);

/** The audit fields that come from the actor. */
export function auditActor(a: Actor) {
  return {
    actorUserId: a.userId,
    actorRole: a.roles.join(',') || null,
    ip: a.ip,
  };
}
