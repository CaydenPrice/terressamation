/** Shared rules for public form, chat, and webhook link expiry, revocation, and submission caps. */

export const PUBLIC_LIMIT_ERRORS = {
  expired: 'This link has expired.',
  revoked: 'This link has been revoked.',
  limitReached: 'This link has reached its submission limit.',
  unavailable: 'This link is not available.',
} as const;

export const MAX_SUBMISSION_LIMIT = 1_000_000;
const MAX_COUNTER_KEYS = 5_000;
const MAX_COUNTER_KEY_LENGTH = 240;
const MAX_COUNTER_VALUE = 1_000_000_000;

export interface ParsedLinkExpiry {
  /** Epoch milliseconds, or null when the link has no expiry. */
  at: number | null;
  /** True when a non-empty value was supplied but it is not a valid date and time. */
  invalid: boolean;
}

export type PublicLimitDecision =
  | { allowed: true; maxSubmissions: number | null }
  | { allowed: false; status: 410 | 429; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDateParts(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1970 || year > 9999) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
const ZONED_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Parse a link expiry value. Blank means no expiry. Values without a timezone
 * use local time. A date-only value expires at the end of that local day.
 * Malformed or calendar-invalid values return invalid: true.
 */
export function parseLinkExpiry(value: unknown): ParsedLinkExpiry {
  if (value === undefined || value === null) return { at: null, invalid: false };
  if (typeof value !== 'string') return { at: null, invalid: true };
  const text = value.trim();
  if (!text) return { at: null, invalid: false };

  const dateOnly = DATE_ONLY_RE.exec(text);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!validDateParts(year, month, day)) return { at: null, invalid: true };
    const local = new Date(year, month - 1, day, 23, 59, 59, 999);
    if (
      local.getFullYear() !== year ||
      local.getMonth() !== month - 1 ||
      local.getDate() !== day
    ) {
      return { at: null, invalid: true };
    }
    return { at: local.getTime(), invalid: false };
  }

  const localMatch = LOCAL_DATETIME_RE.exec(text);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4]);
    const minute = Number(localMatch[5]);
    const second = Number(localMatch[6] ?? '0');
    if (!validDateParts(year, month, day)) return { at: null, invalid: true };
    if (hour > 23 || minute > 59 || second > 59) return { at: null, invalid: true };
    const local = new Date(year, month - 1, day, hour, minute, second, 0);
    if (
      local.getFullYear() !== year ||
      local.getMonth() !== month - 1 ||
      local.getDate() !== day ||
      local.getHours() !== hour ||
      local.getMinutes() !== minute ||
      local.getSeconds() !== second
    ) {
      return { at: null, invalid: true };
    }
    return { at: local.getTime(), invalid: false };
  }

  const zonedMatch = ZONED_DATETIME_RE.exec(text);
  if (zonedMatch) {
    const year = Number(zonedMatch[1]);
    const month = Number(zonedMatch[2]);
    const day = Number(zonedMatch[3]);
    const hour = Number(zonedMatch[4]);
    const minute = Number(zonedMatch[5]);
    const second = Number(zonedMatch[6] ?? '0');
    const msText = zonedMatch[7] ?? '';
    const millisecond = Number(msText.padEnd(3, '0') || '0');
    const zone = zonedMatch[8];
    if (!validDateParts(year, month, day)) return { at: null, invalid: true };
    if (hour > 23 || minute > 59 || second > 59) return { at: null, invalid: true };
    if (/^[+-]/.test(zone)) {
      const sign = zone[0] === '-' ? -1 : 1;
      const digits = zone.slice(1).replace(':', '');
      const offsetHours = Number(digits.slice(0, 2));
      const offsetMinutes = Number(digits.slice(2, 4));
      if (offsetHours > 23 || offsetMinutes > 59) return { at: null, invalid: true };
      const utc = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
      const offsetMs = sign * (offsetHours * 60 + offsetMinutes) * 60_000;
      return { at: utc - offsetMs, invalid: false };
    }
    const utc = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
    return { at: utc, invalid: false };
  }

  return { at: null, invalid: true };
}

/** Normalize a submission cap. Blank, zero, negative, or non-numeric values mean no limit. */
export function normalizeSubmissionLimit(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return null;
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(numeric)) return null;
  const whole = Math.floor(numeric);
  if (whole <= 0) return null;
  return Math.min(MAX_SUBMISSION_LIMIT, whole);
}

/** Stable counter key for one trigger node in one workflow. */
export function publicLimitKey(workflowId: string, nodeId: string): string {
  return `${workflowId}:${nodeId}`;
}

/** Clean a persisted counter map so corrupt or hostile records cannot bloat state. */
export function normalizePublicCounters(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {};
  const counters: Record<string, number> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= MAX_COUNTER_KEYS) break;
    if (!key || key.length > MAX_COUNTER_KEY_LENGTH) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    if (!Number.isInteger(value) || value <= 0 || value > MAX_COUNTER_VALUE) continue;
    counters[key] = value;
    count += 1;
  }
  return counters;
}

/**
 * Check expiry and submission cap without changing counters.
 * `used` is the number of accepted submissions recorded so far for the trigger.
 */
export function evaluatePublicLimit(input: {
  config?: Record<string, unknown> | null;
  now?: number;
  used?: number;
}): PublicLimitDecision {
  const config = isRecord(input.config) ? input.config : {};
  const now = input.now ?? Date.now();
  const used = Math.max(0, Math.trunc(input.used ?? 0));
  if (config.revoked === true) {
    return { allowed: false, status: 410, error: PUBLIC_LIMIT_ERRORS.revoked };
  }
  const expiry = parseLinkExpiry(config.expiresAt);
  if (expiry.invalid) {
    return { allowed: false, status: 410, error: PUBLIC_LIMIT_ERRORS.unavailable };
  }
  if (expiry.at !== null && now > expiry.at) {
    return { allowed: false, status: 410, error: PUBLIC_LIMIT_ERRORS.expired };
  }
  const maxSubmissions = normalizeSubmissionLimit(config.maxSubmissions);
  if (maxSubmissions !== null && used >= maxSubmissions) {
    return { allowed: false, status: 429, error: PUBLIC_LIMIT_ERRORS.limitReached };
  }
  return { allowed: true, maxSubmissions };
}

/** Make a new random path for a webhook, form, or chat trigger. */
export function rotatePublicPath(triggerType: string): string {
  const prefix = triggerType === 'trigger.form' ? 'form' : triggerType === 'trigger.chat' ? 'chat' : 'hook';
  const bytes = new Uint8Array(12);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  return `${prefix}-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}
