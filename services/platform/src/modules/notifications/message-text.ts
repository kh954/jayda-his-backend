import { businessRule } from '../../common/errors/app.exception';
import { NotificationChannel } from '../../generated/prisma/client';
import { PLACEHOLDER, placeholdersOf } from '../documents/template-engine';

/**
 * Architecture plan B5: notifications are minimal. Messages sent outside the hospital (SMS, WhatsApp)
 * carry operational triggers only (time, clinic, room), never diagnoses, results, national IDs or full names.
 * Parameters whose name suggests such data are refused on external channels.
 */
const SENSITIVE_PARAM =
  /(diagnos|result|national|nid|icd|fullname|full_name|patientname|patient_name|mrn|disease|medication|drug)/i;

export function assertTemplateConsistent(
  channel: NotificationChannel,
  params: string[],
  bodies: (string | null | undefined)[],
): void {
  const used = new Set(
    bodies.filter((b): b is string => !!b).flatMap(placeholdersOf),
  );
  const undeclared = [...used].filter((p) => !params.includes(p));
  const unused = params.filter((p) => !used.has(p));
  const malformed = bodies
    .filter((b): b is string => !!b)
    .some(
      (b) =>
        (b.match(/\{\{/g) ?? []).length !== [...b.matchAll(PLACEHOLDER)].length,
    );
  if (undeclared.length || unused.length || malformed) {
    throw businessRule(
      'TEMPLATE_PARAMS_MISMATCH',
      'params must list exactly the {{ placeholders }} used in the bodies',
      { undeclared, unused, malformed },
    );
  }
  if (channel !== NotificationChannel.IN_APP) {
    const sensitive = params.filter((p) => SENSITIVE_PARAM.test(p));
    if (sensitive.length) {
      throw businessRule(
        'SENSITIVE_PARAM',
        'SMS and WhatsApp messages may not carry clinical or identifying data',
        { sensitive },
      );
    }
  }
}

/** Checks the values against the template's params and returns them as strings. */
export function normaliseParams(
  declared: string[],
  values: Record<string, unknown>,
): Record<string, string> {
  const missing = declared.filter(
    (p) => values[p] === undefined || values[p] === null || values[p] === '',
  );
  const unexpected = Object.keys(values).filter((k) => !declared.includes(k));
  const invalid = declared.filter(
    (p) =>
      values[p] !== undefined &&
      !(typeof values[p] === 'string' || typeof values[p] === 'number'),
  );
  const tooLong = declared.filter((p) => {
    const v = values[p];
    return (
      (typeof v === 'string' || typeof v === 'number') && String(v).length > 100
    );
  });
  if (missing.length || unexpected.length || invalid.length || tooLong.length) {
    throw businessRule(
      'INVALID_PARAMS',
      'The params do not match the template',
      { missing, unexpected, invalid, tooLong },
    );
  }
  return Object.fromEntries(declared.map((p) => [p, String(values[p])]));
}

/** Plain-text fill (messages are not HTML). */
export function renderMessage(
  body: string,
  params: Record<string, string>,
): string {
  return body.replace(PLACEHOLDER, (_m, name: string) => params[name] ?? '');
}
