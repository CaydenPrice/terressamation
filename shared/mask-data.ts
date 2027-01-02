/**
 * Local masking helpers for the Mask Data node. Pure functions with no
 * network calls and no runtime dependencies.
 */

export const MASK_TEXT_LIMIT = 1024 * 1024;
export const MASK_KEEP_LAST_MAX = 64;

export type MaskPatternName = 'all' | 'emails' | 'phones' | 'cards';

const EMAIL_PATTERN =
  /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+/g;
const CARD_PATTERN = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
const PHONE_PATTERN =
  /(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-]?)\d{3,4}[\s.-]?\d{3,4}(?!\w)/g;

function replacePhones(text: string): string {
  return text.replace(PHONE_PATTERN, (match, offset: number, whole: string) => {
    const before = whole.slice(Math.max(0, offset - 2), offset);
    const after = whole.slice(offset + match.length, offset + match.length + 2);
    // Do not cut a phone-sized piece out of a longer number, such as a card number.
    if (/\d[\s.-]?$/.test(before) || /^[\s.-]?\d/.test(after)) return match;
    const digits = match.replace(/\D/g, '');
    return digits.length >= 8 && digits.length <= 12 ? '[phone]' : match;
  });
}

function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

export function normalizeMaskPatterns(patterns: string): MaskPatternName {
  const value = String(patterns ?? '').trim().toLowerCase();
  if (value === 'all' || value === 'emails' || value === 'phones' || value === 'cards') {
    return value;
  }
  throw new Error(`Unknown mask pattern "${patterns}". Use all, emails, phones, or cards.`);
}

/** Replace matching emails, phone numbers, or card numbers with clear tokens. */
export function maskText(text: string, patterns: string = 'all'): string {
  const source = String(text ?? '');
  if (source.length > MASK_TEXT_LIMIT) {
    throw new Error('Text is too large to mask (max 1 MB).');
  }
  const pattern = normalizeMaskPatterns(patterns);
  if (pattern === 'cards') return source.replace(CARD_PATTERN, '[card]');
  if (pattern === 'emails') return source.replace(EMAIL_PATTERN, '[email]');
  if (pattern === 'phones') return replacePhones(source);
  return replacePhones(source.replace(CARD_PATTERN, '[card]').replace(EMAIL_PATTERN, '[email]'));
}

function parseFieldList(fields: string): string[] {
  return String(fields ?? '')
    .split(/[,\n]+/)
    .map((name) => name.trim())
    .filter(Boolean);
}

function normalizeKeepLast(keepLast: number): number {
  if (typeof keepLast !== 'number' || !Number.isFinite(keepLast)) {
    throw new Error(`Keep last characters must be a number from 0 to ${MASK_KEEP_LAST_MAX}.`);
  }
  const value = Math.trunc(keepLast);
  if (value < 0 || value > MASK_KEEP_LAST_MAX) {
    throw new Error(`Keep last characters must be a number from 0 to ${MASK_KEEP_LAST_MAX}.`);
  }
  return value;
}

function maskScalar(value: unknown, keepLast: number): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'object') return undefined;
  const text = String(value);
  if (text.length <= keepLast) return value;
  const hidden = '*'.repeat(text.length - keepLast);
  return hidden + (keepLast > 0 ? text.slice(-keepLast) : '');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function maskPath(
  source: Record<string, unknown>,
  parts: string[],
  keepLast: number,
): Record<string, unknown> {
  const key = parts[0] ?? '';
  if (!key) return { ...source };
  const copy: Record<string, unknown> = { ...source };
  if (!Object.prototype.hasOwnProperty.call(source, key)) return copy;
  if (parts.length === 1) {
    const masked = maskScalar(source[key], keepLast);
    if (masked !== undefined) setOwn(copy, key, masked);
    return copy;
  }
  const child = source[key];
  if (isPlainRecord(child)) setOwn(copy, key, maskPath(child, parts.slice(1), keepLast));
  return copy;
}

/**
 * Return a new item with the chosen (comma- or newline-separated, dot-path)
 * fields masked. Missing fields, null, objects, and lists are left as they are.
 * The input object is never changed.
 */
export function maskItemFields(
  item: Record<string, unknown>,
  fields: string,
  keepLast: number = 4,
): Record<string, unknown> {
  const names = parseFieldList(fields);
  if (names.length === 0) {
    throw new Error('Add at least one field name to mask.');
  }
  const keep = normalizeKeepLast(keepLast);
  let output: Record<string, unknown> = { ...item };
  for (const name of names) {
    const parts = name.split('.').map((part) => part.trim());
    if (parts.some((part) => part === '')) continue;
    output = maskPath(output, parts, keep);
  }
  return output;
}
