// Shared helpers for unit tests (Jest). Not part of the build.
import type { ConfigService } from '@nestjs/config';
import { AppException } from '../../src/common/errors/app.exception';
import type { IdempotencyService } from '../../src/common/idempotency/idempotency.service';
import type { Actor } from '../../src/common/utils/actor';
import type { PrismaService } from '../../src/prisma/prisma.service';

type AnyFn = (...args: any[]) => any;
/** Every method of a model delegate is also a jest.Mock (so `.mockResolvedValue` type-checks). */
type MockedDelegate<D> = {
  [M in keyof D]: D[M] extends AnyFn ? D[M] & jest.Mock : D[M];
};

/** Any model and method exists and is a jest.fn (returns undefined until you mock it). $transaction runs the callback with the same mock. */
export type PrismaMock = PrismaService & {
  [K in keyof PrismaService]: PrismaService[K] extends AnyFn
    ? PrismaService[K] & jest.Mock
    : MockedDelegate<PrismaService[K]>;
};

export function createPrismaMock(): PrismaMock {
  const models = new Map<string, Record<string, jest.Mock>>();
  const root: Record<string, unknown> = {};
  const proxy = new Proxy(root, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (!models.has(prop)) {
        models.set(
          prop,
          new Proxy({} as Record<string, jest.Mock>, {
            get(m, method: string) {
              if (!(method in m)) m[method] = jest.fn();
              return m[method];
            },
          }),
        );
      }
      return models.get(prop);
    },
  }) as unknown as PrismaMock;
  root.$transaction = jest.fn(async (arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: unknown) => unknown)(proxy)
      : Promise.all(arg as unknown[]),
  );
  root.$executeRaw = jest.fn(async () => 1);
  root.$queryRaw = jest.fn(async () => [{ ok: 1 }]);
  return proxy;
}

/** Runs the work directly with the prisma mock as the transaction (no key storage). */
export function idempotencyMock(prisma: PrismaMock): IdempotencyService {
  return {
    execute: jest.fn(
      async (opts: { key?: string }, work: (tx: unknown) => unknown) => {
        if (!opts.key)
          throw new AppException(
            400,
            'VALIDATION_FAILED',
            'The Idempotency-Key header is required',
          );
        return work(prisma);
      },
    ),
  } as unknown as IdempotencyService;
}

export function configMock(
  values: Record<string, unknown> = {},
): ConfigService<any, true> {
  const defaults: Record<string, unknown> = {
    ACCESS_TOKEN_TTL_MINUTES: 60,
    REFRESH_TOKEN_TTL_DAYS: 7,
    LOGIN_MAX_FAILED_ATTEMPTS: 5,
    LOGIN_LOCK_WINDOW_MINUTES: 15,
    BREAK_GLASS_MAX_MINUTES: 240,
    FILE_STORAGE_DIR: './storage-test',
    FILE_MAX_MB: 1,
    NOTIFICATION_MAX_ATTEMPTS: 3,
    JWT_SECRET: 'a-test-secret-that-is-long-enough',
  };
  return {
    get: (k: string) => (k in values ? values[k] : defaults[k]),
  } as unknown as ConfigService<any, true>;
}

export const ADMIN_ACTOR: Actor = {
  userId: '9eb42ccf-428f-4de0-847d-0095bc557299',
  staffId: 'c23a7cf2-e172-462c-8556-f6261980e72b',
  roles: ['PLATFORM_ADMIN'],
  permissions: [],
  ip: '127.0.0.1',
};

export const KEY = 'idem-key-1';

/** Asserts the promise rejects with an AppException of this family (and reason). */
export async function expectAppError(
  promise: Promise<unknown>,
  code: string,
  reason?: string,
): Promise<AppException> {
  let caught: unknown;
  try {
    await promise;
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(AppException);
  const e = caught as AppException;
  expect(e.code).toBe(code);
  if (reason) expect(e.reason).toBe(reason);
  return e;
}

export const now = () => new Date();
export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
