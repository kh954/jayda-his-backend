import { AppException } from '../errors/app.exception';
import {
  assertPasswordPolicy,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from './password';
import { ensureUpdated, ensureVersion, parseSort } from './query';

describe('password helpers', () => {
  it('hashes with a random salt and verifies', async () => {
    const a = await hashPassword('Secret2026x');
    const b = await hashPassword('Secret2026x');
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$')).toBe(true);
    await expect(verifyPassword('Secret2026x', a)).resolves.toBe(true);
    await expect(verifyPassword('secret2026x', a)).resolves.toBe(false);
  });

  it('never accepts anything against the dummy hash or a malformed hash', async () => {
    await expect(verifyPassword('', DUMMY_PASSWORD_HASH)).resolves.toBe(false);
    await expect(verifyPassword('x', 'not-a-hash')).resolves.toBe(false);
  });

  it.each([
    ['onlyletters', 'user', 'must contain a digit'],
    ['12345678', 'user', 'must contain a letter'],
    ['Ahmed2026xx', 'ahmed', 'must not contain the username'],
  ])('refuses %s (%s)', (password, username, problem) => {
    try {
      assertPasswordPolicy(password, username);
      fail('should throw');
    } catch (e) {
      expect((e as AppException).reason).toBe('WEAK_PASSWORD');
      expect((e as AppException).message).toContain(problem);
    }
  });

  it('accepts a good password', () => {
    expect(() => assertPasswordPolicy('Welcome2026', 'dr.sara')).not.toThrow();
  });
});

describe('query helpers', () => {
  const allowed = { name: 'fullNameAr', createdAt: 'createdAt' };

  it('parses sort with direction and falls back when empty', () => {
    expect(parseSort('name,-createdAt', allowed, [{ id: 'asc' }])).toEqual([
      { fullNameAr: 'asc' },
      { createdAt: 'desc' },
    ]);
    expect(parseSort(undefined, allowed, [{ id: 'asc' }])).toEqual([
      { id: 'asc' },
    ]);
    expect(parseSort(' , ', allowed, [{ id: 'asc' }])).toEqual([{ id: 'asc' }]);
  });

  it('refuses unknown sort fields with 400', () => {
    expect(() => parseSort('passwordHash', allowed, [])).toThrow(AppException);
    try {
      parseSort('-passwordHash', allowed, []);
    } catch (e) {
      expect((e as AppException).code).toBe('VALIDATION_FAILED');
    }
  });

  it('ensureVersion / ensureUpdated give 409 VERSION_STALE', () => {
    expect(() => ensureVersion({ rowVersion: 2 }, 2)).not.toThrow();
    for (const fn of [
      () => ensureVersion({ rowVersion: 3 }, 2),
      () => ensureUpdated(0),
    ]) {
      try {
        fn();
        fail('should throw');
      } catch (e) {
        expect((e as AppException).reason).toBe('VERSION_STALE');
        expect((e as AppException).getStatus()).toBe(409);
      }
    }
  });
});
