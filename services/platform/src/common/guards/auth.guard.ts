import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { EnvVars } from '../../config/env.validation';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY } from '../decorators/auth.decorators';
import { forbidden, unauthenticated } from '../errors/app.exception';
import type { AuthUser } from './auth.types';

/**
 * Global guard: every route needs a valid token unless marked @Public().
 * This phase verifies tokens signed with the shared development secret.
 * Later only this class changes (to verify the platform service's signature).
 * Authentication is NEVER disabled in a deployed environment.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets))
      return true;

    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const header = req.header('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw unauthenticated();

    let payload: Partial<AuthUser>;
    try {
      payload = await this.jwt.verifyAsync<Partial<AuthUser>>(token, {
        secret: this.config.get('JWT_SECRET', { infer: true }),
        algorithms: ['HS256'],
      });
    } catch {
      throw unauthenticated('The token is invalid or expired');
    }
    if (!payload.sub) throw unauthenticated('The token has no subject');

    const user: AuthUser = {
      sub: payload.sub,
      staffId: payload.staffId ?? null,
      roles: payload.roles ?? [],
      permissions: payload.permissions ?? [],
    };
    req.user = user;

    const required =
      this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, targets) ??
      [];
    const missing = required.filter((code) => !user.permissions.includes(code));
    if (missing.length > 0) throw forbidden('Missing permission', { missing });
    return true;
  }
}
