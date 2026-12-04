import { validationFailed } from '../errors/app.exception';

/**
 * Hospital-time helpers. Clinic schedules are written in local wall-clock time (HOSPITAL_TIMEZONE,
 * default Africa/Cairo, which has daylight saving time); instants are stored in UTC.
 * Only the built-in Intl API is used (no extra dependency).
 */

export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const formatters = new Map<string, Intl.DateTimeFormat>();
function parts(instant: Date, tz: string): Record<string, number> {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatters.set(tz, f);
  }
  const out: Record<string, number> = {};
  for (const p of f.formatToParts(instant)) {
    if (p.type === 'weekday')
      out.weekday =
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.value) + 1;
    else if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return out;
}

/** Offset of the zone from UTC at that instant, in minutes (Cairo: +120 in winter, +180 in summer). */
export function offsetMinutes(instant: Date, tz: string): number {
  const p = parts(instant, tz);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  return Math.round(
    (asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000,
  );
}

/**
 * Local date + local time in the zone → the UTC instant.
 * In the spring-forward gap the time moves forward; in the autumn overlap the earlier instant is used.
 */
export function localToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let off = offsetMinutes(new Date(guess), tz);
  let result = guess - off * 60_000;
  const off2 = offsetMinutes(new Date(result), tz);
  if (off2 !== off) {
    off = off2;
    result = guess - off * 60_000;
  }
  return new Date(result);
}

/** The local calendar date (YYYY-MM-DD) of an instant. */
export function localDate(instant: Date, tz: string): string {
  const p = parts(instant, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** The local wall-clock time (HH:mm) of an instant. */
export function localTime(instant: Date, tz: string): string {
  const p = parts(instant, tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** ISO weekday of a calendar date: 1 = Monday ... 7 = Sunday. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return js === 0 ? 7 : js;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Every date from..to inclusive. */
export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** A @db.Date column value ↔ 'YYYY-MM-DD'. */
export function dateToDb(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}
export function dbToDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** A @db.Time column value ↔ 'HH:mm'. */
export function timeToDb(time: string): Date {
  return new Date(`1970-01-01T${time}:00.000Z`);
}
export function dbToTime(value: Date): string {
  return value.toISOString().slice(11, 16);
}

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}
export function timeOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Days between two calendar dates (to − from). */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (dateToDb(to).getTime() - dateToDb(from).getTime()) / 86_400_000,
  );
}

/** 400 when from > to, or the range is longer than maxDays. */
export function assertRange(from: string, to: string, maxDays: number): void {
  if (from > to) throw validationFailed('"from" must not be after "to"');
  if (daysBetween(from, to) > maxDays)
    throw validationFailed(`The range may cover at most ${maxDays + 1} days`);
}
