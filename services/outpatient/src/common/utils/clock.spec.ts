import { AppException } from '../errors/app.exception';
import {
  addDays,
  assertRange,
  daysBetween,
  eachDate,
  localDate,
  localTime,
  localToUtc,
  minutesOf,
  timeOf,
  weekdayOf,
} from './clock';

describe('clock utils (hospital local time)', () => {
  const tz = 'Africa/Cairo';

  it('converts Cairo winter local time (UTC+2) to UTC', () => {
    expect(localToUtc('2026-12-10', '09:00', tz).toISOString()).toBe(
      '2026-12-10T07:00:00.000Z',
    );
  });

  it('converts Cairo summer local time (UTC+3, daylight saving) to UTC', () => {
    expect(localToUtc('2026-07-10', '09:00', tz).toISOString()).toBe(
      '2026-07-10T06:00:00.000Z',
    );
  });

  it('gives the local date and time of an instant (crosses midnight)', () => {
    const i = new Date('2026-12-09T22:30:00Z');
    expect(localDate(i, tz)).toBe('2026-12-10');
    expect(localTime(i, tz)).toBe('00:30');
  });

  it('uses ISO weekdays (Monday 1 .. Sunday 7)', () => {
    expect(weekdayOf('2026-12-07')).toBe(1);
    expect(weekdayOf('2026-12-05')).toBe(6);
    expect(weekdayOf('2026-12-06')).toBe(7);
  });

  it('does date arithmetic across months and years', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(eachDate('2026-12-30', '2027-01-01')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30);
  });

  it('converts minutes to HH:mm and back', () => {
    expect(minutesOf('09:15')).toBe(555);
    expect(timeOf(555)).toBe('09:15');
  });

  it('assertRange refuses an inverted range and a range that is too long', () => {
    expect(() => assertRange('2026-12-10', '2026-12-09', 31)).toThrow(
      AppException,
    );
    expect(() => assertRange('2026-12-01', '2027-03-01', 31)).toThrow(
      AppException,
    );
    expect(() => assertRange('2026-12-01', '2026-12-31', 31)).not.toThrow();
  });
});
