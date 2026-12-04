import { businessRule } from '../../common/errors/app.exception';
import { DocumentLocale, PaperSize } from '../../generated/prisma/client';

/**
 * Minimal, safe template engine for printable documents.
 * Placeholders look like {{ patient.name }}. Every value is HTML-escaped, so data can never inject markup.
 * No loops or conditions on purpose: callers prepare the values (the platform does not read other services).
 */
export const PLACEHOLDER =
  /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)*)\s*\}\}/g;

export function placeholdersOf(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]))].sort();
}

/** Template bodies are trusted admin input, but scripts and event handlers would run when the page is printed: refuse them. */
export function assertSafeTemplate(body: string): void {
  const problems: string[] = [];
  if (/<\s*script\b/i.test(body))
    problems.push('<script> tags are not allowed');
  if (/\son[a-z]+\s*=/i.test(body))
    problems.push('inline event handlers (onclick=...) are not allowed');
  if (/javascript\s*:/i.test(body))
    problems.push('javascript: links are not allowed');
  if (/<\s*(iframe|object|embed)\b/i.test(body))
    problems.push('iframe, object and embed are not allowed');
  const opens = (body.match(/\{\{/g) ?? []).length;
  if (opens !== [...body.matchAll(PLACEHOLDER)].length)
    problems.push(
      'a {{ placeholder }} is malformed (use letters, digits, _ and dots)',
    );
  if (problems.length)
    throw businessRule(
      'UNSAFE_TEMPLATE',
      'The template body is not acceptable',
      { problems },
    );
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function lookup(data: Record<string, unknown>, path: string): unknown {
  let cur: unknown = data;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur))
      return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Fills the placeholders. Missing values or values that are not text, numbers or booleans give 422. */
export function fill(body: string, data: Record<string, unknown>): string {
  const missing: string[] = [];
  const invalid: string[] = [];
  for (const name of placeholdersOf(body)) {
    const v = lookup(data, name);
    if (v === undefined || v === null) missing.push(name);
    else if (!['string', 'number', 'boolean'].includes(typeof v))
      invalid.push(name);
  }
  if (missing.length)
    throw businessRule(
      'MISSING_TEMPLATE_DATA',
      'Some template values are missing',
      { missing },
    );
  if (invalid.length)
    throw businessRule(
      'INVALID_TEMPLATE_DATA',
      'Template values must be text, numbers or booleans',
      { invalid },
    );
  return body.replace(PLACEHOLDER, (_m, name: string) =>
    escapeHtml(String(lookup(data, name))),
  );
}

const PAGE_CSS: Record<PaperSize, string> = {
  A4: 'size: A4; margin: 15mm;',
  A5: 'size: A5; margin: 10mm;',
  A6: 'size: A6; margin: 6mm;',
  LABEL: 'size: 50mm 25mm; margin: 1mm;',
};

/** Wraps the filled body in a print-ready HTML page (right-to-left for Arabic). */
export function wrapPage(
  inner: string,
  opts: { title: string; locale: DocumentLocale; paperSize: PaperSize },
): string {
  const ar = opts.locale === DocumentLocale.AR;
  return [
    '<!DOCTYPE html>',
    `<html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(opts.title)}</title>`,
    `<style>@page { ${PAGE_CSS[opts.paperSize]} } body { font-family: "Noto Naskh Arabic", "Amiri", "Segoe UI", Arial, sans-serif; } table { border-collapse: collapse; }</style>`,
    '</head>',
    `<body>${inner}</body>`,
    '</html>',
  ].join('\n');
}
