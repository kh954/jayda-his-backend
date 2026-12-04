import { conflict, validationFailed } from '../errors/app.exception';

/**
 * Turns `?sort=name,-createdAt` into a Prisma orderBy list.
 * `allowed` maps the API field name (camelCase) to the Prisma field name. Unknown fields fail with 400.
 */
export function parseSort(
  sort: string | undefined,
  allowed: Record<string, string>,
  fallback: Record<string, 'asc' | 'desc'>[],
): Record<string, 'asc' | 'desc'>[] {
  if (!sort) return fallback;
  const out: Record<string, 'asc' | 'desc'>[] = [];
  for (const raw of sort
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const desc = raw.startsWith('-');
    const field = desc ? raw.slice(1) : raw;
    const column = allowed[field];
    if (!column) {
      throw validationFailed(`Cannot sort by "${field}"`, {
        allowed: Object.keys(allowed),
      });
    }
    out.push({ [column]: desc ? 'desc' : 'asc' });
  }
  return out.length ? out : fallback;
}

/** 409 VERSION_STALE when the client's version is not the stored one (optimistic concurrency). */
export function ensureVersion(
  row: { rowVersion: number },
  version: number,
): void {
  if (row.rowVersion !== version) {
    throw conflict(
      'VERSION_STALE',
      'The record was changed by someone else. Reload it and try again',
      {
        currentVersion: row.rowVersion,
      },
    );
  }
}

/** Result count of a guarded `updateMany({ where: { id, rowVersion } })`. 0 means another request won the race. */
export function ensureUpdated(count: number): void {
  if (count === 0) {
    throw conflict(
      'VERSION_STALE',
      'The record was changed by someone else. Reload it and try again',
    );
  }
}

export function iso(d: Date): string;
export function iso(d: Date | null | undefined): string | null;
export function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

/** Case-insensitive "contains" filter for free-text search. */
export function contains(q: string) {
  return { contains: q, mode: 'insensitive' as const };
}
