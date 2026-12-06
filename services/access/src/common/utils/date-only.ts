/**
 * Helpers for "date only" values such as a birth date: the text form is always YYYY-MM-DD and the
 * database column is DATE (no time, no time zone). We build every Date at 00:00 UTC so the day
 * never shifts when the server runs in a different time zone.
 */

/** "2026-12-05" -> Date at 00:00 UTC, or null if the text is not a real calendar date. */
export function parseDateOnly(text: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  // 2026-02-31 would silently roll over to March, so check the parts came back unchanged.
  const real = d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return real ? d : null;
}

/** Date -> "YYYY-MM-DD" (UTC). */
export function formatDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Whole years between a birth date and today (UTC days). */
export function ageInYears(birth: Date, today: Date = new Date()): number {
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const hadBirthday =
    today.getUTCMonth() > birth.getUTCMonth() ||
    (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() >= birth.getUTCDate());
  if (!hadBirthday) age -= 1;
  return age;
}
