import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { validationFailed } from '../../common/errors/app.exception';
import {
  DATE_REGEX,
  localDate,
  localTime,
  localToUtc,
} from '../../common/utils/clock';
import type { EnvVars } from '../../config/env.validation';

/** Hospital local time (HOSPITAL_TIMEZONE). Injected so tests can fix "now". */
@Injectable()
export class HospitalClock {
  readonly tz: string;

  constructor(config: ConfigService<EnvVars, true>) {
    this.tz = config.get('HOSPITAL_TIMEZONE', { infer: true });
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: this.tz });
    } catch {
      throw new Error(
        `HOSPITAL_TIMEZONE "${this.tz}" is not a valid IANA time zone`,
      );
    }
  }

  now(): Date {
    return new Date();
  }

  /** Today's local date, YYYY-MM-DD. */
  today(): string {
    return localDate(this.now(), this.tz);
  }

  dateOf(instant: Date): string {
    return localDate(instant, this.tz);
  }

  timeOf(instant: Date): string {
    return localTime(instant, this.tz);
  }

  toUtc(date: string, time: string): Date {
    return localToUtc(date, time, this.tz);
  }

  /** [start of the local day, start of the next local day) as UTC instants. */
  dayBounds(date: string): { gte: Date; lt: Date } {
    const [y, m, d] = date.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    return { gte: this.toUtc(date, '00:00'), lt: this.toUtc(next, '00:00') };
  }
}

/** A real calendar date in YYYY-MM-DD (rejects 2026-02-30). */
export function assertDate(value: string, field: string): void {
  const ok =
    DATE_REGEX.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!ok) throw validationFailed(`${field} must be a real date in YYYY-MM-DD`);
}
