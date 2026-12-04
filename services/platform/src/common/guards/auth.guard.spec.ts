import { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY } from '../decorators/auth.decorators';
import { AppException } from '../errors/app.exception';
import { AuthGuard } from './auth.guard';

const SECRET = 'a-test-secret-that-is-long-enough';
const jwt = new JwtService({ secret: SECRET });
const config = { get: () => SECRET } as unknown as ConfigService<any, true>;

function context(headers: Record<string, string>) {
  const req: any = { header: (n: string) => headers[n.toLowerCase()] };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => 'h',
    getClass: () => 'c',
  } as unknown as ExecutionContext;
  return { ctx, req };
}

function guardWith(meta: { isPublic?: boolean; permissions?: string[] }) {
  const reflector = {
    getAllAndOverride: (key: string) =>
      key === IS_PUBLIC_KEY
        ? meta.isPublic
        : key === PERMISSIONS_KEY
          ? meta.permissions
          : undefined,
  } as unknown as Reflector;
  return new AuthGuard(reflector, jwt, config);
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(AppException);
  await promise.catch((e: AppException) => expect(e.code).toBe(code));
}

describe('AuthGuard', () => {
  it('lets public routes through without a token', async () => {
    expect(
      await guardWith({ isPublic: true }).canActivate(context({}).ctx),
    ).toBe(true);
  });

  it('returns UNAUTHENTICATED when there is no token', async () => {
    await expectCode(
      guardWith({}).canActivate(context({}).ctx),
      'UNAUTHENTICATED',
    );
  });

  it('returns UNAUTHENTICATED for a token signed with another secret', async () => {
    const bad = await new JwtService({
      secret: 'some-other-secret-value-123',
    }).signAsync({ sub: 'u1' });
    await expectCode(
      guardWith({}).canActivate(
        context({ authorization: `Bearer ${bad}` }).ctx,
      ),
      'UNAUTHENTICATED',
    );
  });

  it('returns FORBIDDEN when a required permission is missing', async () => {
    const token = await jwt.signAsync({ sub: 'u1', permissions: ['a.read'] });
    await expectCode(
      guardWith({ permissions: ['a.write'] }).canActivate(
        context({ authorization: `Bearer ${token}` }).ctx,
      ),
      'FORBIDDEN',
    );
  });

  it('passes and attaches the user when the token has the permission', async () => {
    const token = await jwt.signAsync({
      sub: 'u1',
      staffId: 's1',
      roles: ['R'],
      permissions: ['a.write'],
    });
    const { ctx, req } = context({ authorization: `Bearer ${token}` });
    expect(await guardWith({ permissions: ['a.write'] }).canActivate(ctx)).toBe(
      true,
    );
    expect(req.user).toMatchObject({
      sub: 'u1',
      staffId: 's1',
      permissions: ['a.write'],
    });
  });
});
