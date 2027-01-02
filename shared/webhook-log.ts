/**
 * Webhook request log shared by the server and browser editions.
 *
 * Entries are sanitized before they are stored: sensitive header, query, and
 * body values never reach disk or localStorage. Replay runs and log entries
 * only ever see these redacted copies.
 */

export type WebhookOutcome =
  | 'accepted'
  | 'not_found'
  | 'method_not_allowed'
  | 'auth_failed'
  | 'expired'
  | 'revoked'
  | 'limit_reached'
  | 'invalid'
  | 'failed';

export const WEBHOOK_OUTCOMES: readonly WebhookOutcome[] = [
  'accepted',
  'not_found',
  'method_not_allowed',
  'auth_failed',
  'expired',
  'revoked',
  'limit_reached',
  'invalid',
  'failed',
];

export interface WebhookLogEntry {
  id: string;
  at: string;
  method: string;
  path: string;
  status: number;
  outcome: WebhookOutcome;
  workflowId?: string;
  workflowName?: string;
  nodeId?: string;
  nodeName?: string;
  executionId?: string;
  headers: Record<string, string>;
  body?: unknown;
  query?: Record<string, string>;
  replayedFrom?: string;
}

export interface WebhookLogFilters {
  path?: string;
  outcome?: WebhookOutcome;
  limit?: number;
}

export const WEBHOOK_LOG_LIMIT = 200;
export const WEBHOOK_LOG_DEFAULT_LIMIT = 100;
export const WEBHOOK_LOG_MAX_HEADERS = 20;
export const WEBHOOK_LOG_MAX_HEADER_LENGTH = 80;
export const WEBHOOK_LOG_MAX_HEADER_VALUE = 300;
export const WEBHOOK_LOG_MAX_QUERY = 20;
export const WEBHOOK_LOG_MAX_BODY_CHARS = 8000;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SENSITIVE_EXACT = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-webhook-token',
  'x-terressamation-key',
  'x-terressamation-signature',
  'password',
  'passwd',
  'passphrase',
  'secret',
  'token',
  'api_key',
  'apikey',
  'access_token',
  'refresh_token',
  'credential',
  'credentials',
  'signature',
  'sig',
]);
const SENSITIVE_PATTERN =
  /(authorization|cookie|(^|[-_])auth($|[-_])|password|passwd|passphrase|secret|token|api[-_]?key|credential|private[-_]?key|signature|session)/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncateText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, Math.max(0, max - 1))}…` : value;
}

function cleanOptionalString(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

export function isWebhookOutcome(value: unknown): value is WebhookOutcome {
  return typeof value === 'string' && (WEBHOOK_OUTCOMES as readonly string[]).includes(value);
}

export function cleanWebhookPath(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .slice(0, 200);
}

export function newWebhookLogId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return `whl_${c.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const random = Math.random().toString(36).slice(2, 10);
  return `whl_${Date.now().toString(36)}${random}`.slice(0, 28);
}

function isSensitiveName(rawName: string, extra?: Set<string>): boolean {
  const lower = rawName.trim().toLowerCase();
  if (!lower) return false;
  if (extra?.has(lower)) return true;
  if (SENSITIVE_EXACT.has(lower)) return true;
  return SENSITIVE_PATTERN.test(lower);
}

/** Keep redacted sensitive headers first, then other headers, up to the cap. */
export function sanitizeWebhookHeaders(
  raw: unknown,
  extraSensitive: string[] = [],
): Record<string, string> {
  if (!isRecord(raw)) return {};
  const extra = new Set(
    extraSensitive
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0 && name.length <= 120),
  );
  const sensitive: [string, string][] = [];
  const normal: [string, string][] = [];
  for (const [rawName, rawValue] of Object.entries(raw)) {
    const name = rawName.trim().slice(0, WEBHOOK_LOG_MAX_HEADER_LENGTH);
    if (!name || DANGEROUS_KEYS.has(name.toLowerCase()) || /[\r\n]/.test(name)) continue;
    let value: string;
    if (Array.isArray(rawValue)) {
      value = rawValue.map((part) => String(part ?? '')).join(', ');
    } else if (rawValue === undefined || rawValue === null) {
      value = '';
    } else if (typeof rawValue === 'object') {
      try {
        value = JSON.stringify(rawValue);
      } catch {
        value = String(rawValue);
      }
    } else {
      value = String(rawValue);
    }
    value = value.replace(/[\r\n]+/g, ' ');
    const out = isSensitiveName(name, extra)
      ? '[redacted]'
      : truncateText(value, WEBHOOK_LOG_MAX_HEADER_VALUE);
    const pair: [string, string] = [name, out];
    if (out === '[redacted]') sensitive.push(pair);
    else normal.push(pair);
  }
  const result: Record<string, string> = {};
  for (const [name, value] of [...sensitive, ...normal].slice(0, WEBHOOK_LOG_MAX_HEADERS)) {
    Object.defineProperty(result, name, { value, enumerable: true, writable: true, configurable: true });
  }
  return result;
}

export function sanitizeWebhookQuery(
  raw: URLSearchParams | Record<string, unknown> | undefined | null,
): Record<string, string> {
  if (!raw) return {};
  const entries: [string, unknown][] = [];
  if (raw instanceof URLSearchParams) {
    for (const [key, value] of raw.entries()) entries.push([key, value]);
  } else if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) entries.push([key, value]);
  } else {
    return {};
  }
  const sensitive: [string, string][] = [];
  const normal: [string, string][] = [];
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim().slice(0, WEBHOOK_LOG_MAX_HEADER_LENGTH);
    if (!key || DANGEROUS_KEYS.has(key.toLowerCase()) || /[\r\n]/.test(key)) continue;
    let value: string;
    if (Array.isArray(rawValue)) value = rawValue.map((part) => String(part ?? '')).join(', ');
    else if (rawValue === undefined || rawValue === null) value = '';
    else if (typeof rawValue === 'object') value = '';
    else value = String(rawValue);
    value = truncateText(value.replace(/[\r\n]+/g, ' '), WEBHOOK_LOG_MAX_HEADER_VALUE);
    const redacted = isSensitiveName(key);
    const pair: [string, string] = [key, redacted ? '[redacted]' : value];
    if (redacted) sensitive.push(pair);
    else normal.push(pair);
  }
  const result: Record<string, string> = {};
  for (const [key, value] of [...sensitive, ...normal].slice(0, WEBHOOK_LOG_MAX_QUERY)) {
    Object.defineProperty(result, key, { value, enumerable: true, writable: true, configurable: true });
  }
  return result;
}

function sanitizeBodyValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (depth > 8) return '[truncated]';
  if (value === undefined || value === null) return value;
  if (typeof value === 'string') return truncateText(value, 4000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'object') return String(value);
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (Array.isArray(value)) {
    const out = value.slice(0, 100).map((item) => sanitizeBodyValue(item, depth + 1, seen));
    if (value.length > 100) out.push(`[${value.length - 100} more items omitted]`);
    return out;
  }
  const out: Record<string, unknown> = {};
  for (const [rawKey, entryValue] of Object.entries(value as Record<string, unknown>).slice(0, 100)) {
    const key = rawKey.slice(0, 120);
    if (!key || DANGEROUS_KEYS.has(key.toLowerCase())) continue;
    if (isSensitiveName(key)) {
      Object.defineProperty(out, key, { value: '[redacted]', enumerable: true, writable: true, configurable: true });
      continue;
    }
    const sanitized = sanitizeBodyValue(entryValue, depth + 1, seen);
    if (sanitized !== undefined) {
      Object.defineProperty(out, key, { value: sanitized, enumerable: true, writable: true, configurable: true });
    }
  }
  return out;
}

export function sanitizeWebhookBody(value: unknown): unknown {
  if (value === undefined) return undefined;
  let sanitized: unknown;
  try {
    sanitized = sanitizeBodyValue(value, 0, new WeakSet<object>());
  } catch {
    return { _truncated: 'Request body could not be stored.' };
  }
  if (sanitized === undefined) return undefined;
  try {
    const json = JSON.stringify(sanitized);
    if (json === undefined) return undefined;
    if (json.length > WEBHOOK_LOG_MAX_BODY_CHARS) {
      return { _truncated: 'Request body was too large to keep.' };
    }
  } catch {
    return { _truncated: 'Request body could not be stored.' };
  }
  return sanitized;
}

export function normalizeWebhookLogEntry(raw: unknown): WebhookLogEntry | null {
  if (!isRecord(raw)) return null;
  const id = cleanOptionalString(raw.id, 80) ?? newWebhookLogId();
  const atRaw = typeof raw.at === 'string' ? raw.at : '';
  const atMs = Date.parse(atRaw);
  const at = Number.isFinite(atMs) ? new Date(atMs).toISOString() : new Date().toISOString();
  const method = (cleanOptionalString(raw.method, 10) ?? 'POST').toUpperCase();
  const path = cleanWebhookPath(raw.path);
  const statusRaw = typeof raw.status === 'number' && Number.isFinite(raw.status) ? Math.trunc(raw.status) : 500;
  const status = Math.min(599, Math.max(100, statusRaw));
  const outcome: WebhookOutcome = isWebhookOutcome(raw.outcome) ? raw.outcome : 'failed';
  const entry: WebhookLogEntry = {
    id,
    at,
    method,
    path,
    status,
    outcome,
    headers: sanitizeWebhookHeaders(raw.headers),
  };
  const workflowId = cleanOptionalString(raw.workflowId, 80);
  const workflowName = cleanOptionalString(raw.workflowName, 120);
  const nodeId = cleanOptionalString(raw.nodeId, 80);
  const nodeName = cleanOptionalString(raw.nodeName, 120);
  const executionId = cleanOptionalString(raw.executionId, 80);
  const replayedFrom = cleanOptionalString(raw.replayedFrom, 80);
  if (workflowId) entry.workflowId = workflowId;
  if (workflowName) entry.workflowName = workflowName;
  if (nodeId) entry.nodeId = nodeId;
  if (nodeName) entry.nodeName = nodeName;
  if (executionId) entry.executionId = executionId;
  if (replayedFrom) entry.replayedFrom = replayedFrom;
  if ('body' in raw && raw.body !== undefined) {
    const body = sanitizeWebhookBody(raw.body);
    if (body !== undefined) entry.body = body;
  }
  if (raw.query !== undefined && raw.query !== null) {
    entry.query = sanitizeWebhookQuery(isRecord(raw.query) ? raw.query : undefined);
  }
  return entry;
}

export function normalizeWebhookLog(raw: unknown): WebhookLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: WebhookLogEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const entry = normalizeWebhookLogEntry(item);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
    if (out.length >= WEBHOOK_LOG_LIMIT) break;
  }
  return out;
}

export function normalizeWebhookLogLimit(value: unknown, fallback = WEBHOOK_LOG_DEFAULT_LIMIT): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(WEBHOOK_LOG_LIMIT, Math.max(1, Math.trunc(num)));
}

export function parseWebhookLogFilters(input: {
  path?: unknown;
  outcome?: unknown;
  limit?: unknown;
}): { filters: WebhookLogFilters } | { error: string } {
  const outcomeRaw = typeof input.outcome === 'string' ? input.outcome.trim() : '';
  if (outcomeRaw && !isWebhookOutcome(outcomeRaw)) {
    return { error: 'Unknown webhook log outcome.' };
  }
  const path = typeof input.path === 'string' ? cleanWebhookPath(input.path) : '';
  const limit =
    input.limit === undefined || input.limit === null || input.limit === ''
      ? WEBHOOK_LOG_DEFAULT_LIMIT
      : normalizeWebhookLogLimit(input.limit);
  const filters: WebhookLogFilters = { limit };
  if (path) filters.path = path;
  if (outcomeRaw) filters.outcome = outcomeRaw as WebhookOutcome;
  return { filters };
}

export function filterWebhookLog(entries: WebhookLogEntry[], filters: WebhookLogFilters = {}): WebhookLogEntry[] {
  const path = filters.path ? cleanWebhookPath(filters.path) : '';
  const outcome = filters.outcome && isWebhookOutcome(filters.outcome) ? filters.outcome : undefined;
  const limit = normalizeWebhookLogLimit(filters.limit);
  return entries
    .filter((entry) => (!path || entry.path === path) && (!outcome || entry.outcome === outcome))
    .slice(0, limit);
}

/** Map an HTTP failure status back to a log outcome when a route throws. */
export function webhookOutcomeForStatus(status: number): WebhookOutcome {
  switch (status) {
    case 401:
      return 'auth_failed';
    case 404:
      return 'not_found';
    case 405:
      return 'method_not_allowed';
    case 410:
      return 'expired';
    case 429:
      return 'limit_reached';
    case 400:
      return 'invalid';
    default:
      return 'failed';
  }
}
