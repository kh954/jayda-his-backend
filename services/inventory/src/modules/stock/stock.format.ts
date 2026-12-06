import { Prisma } from '../../generated/prisma/client';

/** Quantities go out as decimal strings with 3 places (numeric(14,3)). */
export function qtyStr(value: Prisma.Decimal | string | number): string {
  return new Prisma.Decimal(value).toFixed(3);
}

/** Money goes out as decimal strings with 4 places (numeric(14,4)). */
export function moneyStr(value: Prisma.Decimal | string | number): string {
  return new Prisma.Decimal(value).toFixed(4);
}

/** A date-only column (e.g. expiry_date) as YYYY-MM-DD, or null. */
export function dateOnly(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** Today at 00:00 UTC. A batch is expired when expiry_date < today. */
export function todayUtc(now = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Accepts "12", "12.5", "0.125" (max 11 integer digits, 3 decimals for qty / 4 for money). */
export const QTY_PATTERN = /^\d{1,11}(\.\d{1,3})?$/;
export const MONEY_PATTERN = /^\d{1,10}(\.\d{1,4})?$/;
