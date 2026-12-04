import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { businessRule } from '../errors/app.exception';

/**
 * Password hashing with Node's built-in scrypt (no extra dependency).
 * Stored format: scrypt$N$r$p$<salt base64>$<hash base64>
 */
const N = 16384;
const R = 8;
const P = 1;
const KEY_LEN = 64;

function derive(
  password: string,
  salt: Buffer,
  n: number,
  r: number,
  p: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      KEY_LEN,
      { N: n, r, p, maxmem: 64 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const key = await derive(
    password,
    Buffer.from(saltB64, 'base64'),
    Number(n),
    Number(r),
    Number(p),
  );
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** A valid hash of a random password. Verified against when the username does not exist, so timing does not reveal valid usernames. */
export const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' +
  Buffer.alloc(KEY_LEN).toString('base64');

/**
 * Password rules (decided for this phase, see README "Decisions"):
 * 8 to 128 characters (checked by the DTO), at least one letter and one digit, not the username.
 */
export function assertPasswordPolicy(password: string, username: string): void {
  const problems: string[] = [];
  if (!/[A-Za-z]/.test(password)) problems.push('must contain a letter');
  if (!/\d/.test(password)) problems.push('must contain a digit');
  if (password.toLowerCase().includes(username.toLowerCase()))
    problems.push('must not contain the username');
  if (problems.length) {
    throw businessRule('WEAK_PASSWORD', `The password ${problems.join(', ')}`, {
      problems,
    });
  }
}
