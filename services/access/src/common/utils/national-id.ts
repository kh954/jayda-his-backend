import { parseDateOnly } from './date-only';

/** What a valid national id tells us. */
export interface NationalIdInfo {
  /** YYYY-MM-DD */
  birthDate: string;
  sex: 'MALE' | 'FEMALE';
}

/**
 * Reads a 14-digit Egyptian national id: C YYMMDD GG SSSS X
 *   C  = century digit (2 -> 1900s, 3 -> 2000s)
 *   YYMMDD = birth date
 *   GG = governorate of birth (not used here)
 *   SSSS = serial; its LAST digit (the 13th of the id) is odd for male, even for female
 *   X  = check digit (not verified: we do not know a documented algorithm)
 * Returns null when the id cannot be a real person's: wrong length, unknown century digit,
 * impossible calendar date, or a birth date in the future.
 */
export function parseNationalId(id: string, today: Date = new Date()): NationalIdInfo | null {
  if (!/^\d{14}$/.test(id)) return null;

  const century = id[0] === '2' ? 1900 : id[0] === '3' ? 2000 : null;
  if (century === null) return null;

  const year = century + Number(id.slice(1, 3));
  const birth = parseDateOnly(`${year}-${id.slice(3, 5)}-${id.slice(5, 7)}`);
  if (!birth || birth.getTime() > today.getTime()) return null;

  const sex = Number(id[12]) % 2 === 1 ? 'MALE' : 'FEMALE';
  return { birthDate: birth.toISOString().slice(0, 10), sex };
}
