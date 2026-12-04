import { Transform } from 'class-transformer';

/** Query strings arrive as text: turns "true"/"false" (or 1/0) into booleans, leaves anything else for the validator to reject. */
export function ToBoolean() {
  return Transform(({ value }) => {
    if (value === 'true' || value === '1' || value === true) return true;
    if (value === 'false' || value === '0' || value === false) return false;
    return value;
  });
}

/** Trims strings; empty strings become undefined so optional fields stay optional. */
export function Trim() {
  return Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const t = value.trim();
    return t === '' ? undefined : t;
  });
}

/** Egyptian / international phone number, digits with an optional leading +. */
export const PHONE_REGEX = /^\+?[0-9]{7,15}$/;
