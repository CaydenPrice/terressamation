/**
 * Local security audit log shared by the server and browser editions.
 *
 * Entries record who did what and when, and never include secret values,
 * tokens, passwords, headers, or request bodies. Callers pass only short safe
 * labels and summaries; the helpers still clamp sizes and mask secret-looking
 * text as a second line of defense.
 */

export const AUDIT_LOG_LIMIT = 1000;
export const AUDIT_LOG_DEFAULT_LIMIT = 100;

export const AUDIT_EVENT_DEFINITIONS = [
  { event: 'auth.failed', label: 'Access denied' },
  { event: 'workflow.created', label: 'Workflow created' },
  { event: 'workflow.updated', label: 'Workflow updated' },
  { event: 'workflow.published', label: 'Workflow published' },
  { event: 'workflow.unpublished', label: 'Workflow unpublished' },
  { event: 'workflow.deleted', label: 'Workflow deleted' },
  { event: 'workflow.duplicated', label: 'Workflow duplicated' },
  { event: 'workflow.restored', label: 'Workflow version restored' },
  { event: 'apikey.created', label: 'API key created' },
  { event: 'apikey.revoked', label: 'API key revoked' },
  { event: 'connection.created', label: 'Connection created' },
  { event: 'connection.deleted', label: 'Connection deleted' },
  { event: 'variable.created', label: 'Variable created' },
  { event: 'variable.updated', label: 'Variable updated' },
  { event: 'variable.deleted', label: 'Variable deleted' },
  { event: 'settings.updated', label: 'Settings updated' },
] as const;

export type AuditEvent = (typeof AUDIT_EVENT_DEFINITIONS)[number]['event'];
export type AuditOutcome = 'success' | 'failure';
export type AuditActor = 'studio' | 'api_key' | 'public' | 'local';

export const AUDIT_EVENTS: readonly AuditEvent[] = AUDIT_EVENT_DEFINITIONS.map((item) => item.event);
export const AUDIT_OUTCOMES: readonly AuditOutcome[] = ['success', 'failure'];
export const AUDIT_ACTORS: readonly AuditActor[] = ['studio', 'api_key', 'public', 'local'];

const EVENT_LABELS: Record<string, string> = Object.fromEntries(
  AUDIT_EVENT_DEFINITIONS.map((item) => [item.event, item.label]),
);

const ACTOR_LABELS: Record<AuditActor, string> = {
  studio: 'Studio',
  api_key: 'API key',
  public: 'Public',
  local: 'This browser',
};

export interface AuditLogEntry {
  id: string;
  at: string;
  event: AuditEvent;
  outcome: AuditOutcome;
  actor: AuditActor;
  targetType?: string;
  targetId?: string;
  targetName?: string;
  detail?: string;
  requestId?: string;
}

export interface AuditLogInput {
  event: AuditEvent | string;
  outcome: AuditOutcome;
  actor: AuditActor;
  targetType?: string;
  targetId?: string;
  targetName?: string;
  detail?: string;
  requestId?: string;
}

export interface AuditLogFilters {
  event?: AuditEvent;
  outcome?: AuditOutcome;
  limit?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAuditEvent(value: unknown): value is AuditEvent {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EVENT_LABELS, value);
}

function isAuditOutcome(value: unknown): value is AuditOutcome {
  return value === 'success' || value === 'failure';
}

function isAuditActor(value: unknown): value is AuditActor {
  return typeof value === 'string' && (AUDIT_ACTORS as readonly string[]).includes(value);
}

export function newAuditLogId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return `aud_${c.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const random = Math.random().toString(36).slice(2, 10);
  return `aud_${Date.now().toString(36)}${random}`.slice(0, 28);
}

/** Mask secret-looking text and strip control characters from audit labels. */
export function sanitizeAuditText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(trm_[A-Za-z0-9_-]{4,})/g, '[redacted]')
    .replace(/\b(Bearer\s+)[^\s]+/gi, '$1[redacted]')
    .replace(/\b(sk-[A-Za-z0-9_-]{6,})/g, '[redacted]')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLength ? `${cleaned.slice(0, Math.max(1, maxLength - 1))}…` : cleaned;
}

function cleanOptional(raw: unknown, maxLength: number): string | undefined {
  return sanitizeAuditText(raw, maxLength);
}

export function auditEventLabel(event: string): string {
  return EVENT_LABELS[event] ?? event;
}

export function auditActorLabel(actor: AuditActor): string {
  return ACTOR_LABELS[actor] ?? actor;
}

export function auditOutcomeLabel(outcome: AuditOutcome): string {
  return outcome === 'success' ? 'Success' : 'Failure';
}

/**
 * Normalize a persisted or incoming audit entry. Invalid core fields return
 * null so corrupt rows are skipped instead of being shown as trusted events.
 */
export function normalizeAuditLogEntry(raw: unknown): AuditLogEntry | null {
  if (!isRecord(raw)) return null;
  if (!isAuditEvent(raw.event)) return null;
  if (!isAuditOutcome(raw.outcome)) return null;
  if (!isAuditActor(raw.actor)) return null;
  const id = cleanOptional(raw.id, 80);
  if (!id) return null;
  const atRaw = typeof raw.at === 'string' ? raw.at : '';
  const atMs = Date.parse(atRaw);
  const at = Number.isFinite(atMs) ? new Date(atMs).toISOString() : new Date().toISOString();
  const entry: AuditLogEntry = {
    id,
    at,
    event: raw.event,
    outcome: raw.outcome,
    actor: raw.actor,
  };
  const targetType = cleanOptional(raw.targetType, 40);
  const targetId = cleanOptional(raw.targetId, 100);
  const targetName = cleanOptional(raw.targetName, 120);
  const detail = cleanOptional(raw.detail, 240);
  const requestIdRaw = typeof raw.requestId === 'string' ? raw.requestId.trim() : '';
  const requestId = /^[A-Za-z0-9._-]{8,64}$/.test(requestIdRaw) ? requestIdRaw : '';
  if (targetType) entry.targetType = targetType;
  if (targetId) entry.targetId = targetId;
  if (targetName) entry.targetName = targetName;
  if (detail) entry.detail = detail;
  if (requestId) entry.requestId = requestId;
  return entry;
}

export function normalizeAuditLog(raw: unknown): AuditLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AuditLogEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const entry = normalizeAuditLogEntry(item);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
    if (out.length >= AUDIT_LOG_LIMIT) break;
  }
  return out;
}

export function normalizeAuditLogLimit(value: unknown, fallback = AUDIT_LOG_DEFAULT_LIMIT): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(AUDIT_LOG_LIMIT, Math.max(1, Math.trunc(num)));
}

export function parseAuditLogFilters(input: {
  event?: unknown;
  outcome?: unknown;
  limit?: unknown;
}): { filters: AuditLogFilters } | { error: string } {
  const eventRaw = typeof input.event === 'string' ? input.event.trim() : '';
  if (eventRaw && !isAuditEvent(eventRaw)) {
    return { error: 'Unknown audit event.' };
  }
  const outcomeRaw = typeof input.outcome === 'string' ? input.outcome.trim() : '';
  if (outcomeRaw && !isAuditOutcome(outcomeRaw)) {
    return { error: 'Unknown audit outcome.' };
  }
  const limit =
    input.limit === undefined || input.limit === null || input.limit === ''
      ? AUDIT_LOG_DEFAULT_LIMIT
      : normalizeAuditLogLimit(input.limit);
  const filters: AuditLogFilters = { limit };
  if (eventRaw) filters.event = eventRaw as AuditEvent;
  if (outcomeRaw) filters.outcome = outcomeRaw as AuditOutcome;
  return { filters };
}

export function filterAuditLog(entries: AuditLogEntry[], filters: AuditLogFilters = {}): AuditLogEntry[] {
  const event = filters.event && isAuditEvent(filters.event) ? filters.event : undefined;
  const outcome = filters.outcome && isAuditOutcome(filters.outcome) ? filters.outcome : undefined;
  const limit = normalizeAuditLogLimit(filters.limit);
  return entries
    .filter((entry) => (!event || entry.event === event) && (!outcome || entry.outcome === outcome))
    .slice(0, limit);
}
