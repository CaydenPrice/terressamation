import fs from 'node:fs';
import path from 'node:path';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { API_KEY_SCOPES, DEFAULT_RETENTION, type ApiKeyCreated, type ApiKeyMeta, type ApiKeyScope } from '../shared/types';
import { normalizeLocaleTag } from '../shared/locale';
import type {
  RetentionSettings,
  CredentialData,
  CredentialMeta,
  CredentialSecret,
  CredentialType,
  CustomNodeDef,
  Execution,
  ExecutionSummary,
  NodeSettings,
  Variable,
  Workflow,
  WorkflowEdge,
  WorkflowFolder,
  WorkflowInput,
  WorkflowNode,
  WorkflowVersion,
  WorkflowVersionSummary,
} from '../shared/types';
import { getNodeOutputs, getNodeType, newId } from '../shared/catalog';
import { normalizeCustomNodeInput } from '../shared/custom-nodes';
import { normalizePinnedData } from '../shared/pin-data';
import { normalizePublicCounters, normalizeSubmissionLimit } from '../shared/public-limits';
import {
  WEBHOOK_LOG_LIMIT,
  filterWebhookLog,
  normalizeWebhookLog,
  normalizeWebhookLogEntry,
  type WebhookLogEntry,
  type WebhookLogFilters,
} from '../shared/webhook-log';
import {
  AUDIT_LOG_LIMIT,
  filterAuditLog,
  newAuditLogId,
  normalizeAuditLog,
  normalizeAuditLogEntry,
  type AuditLogEntry,
  type AuditLogFilters,
  type AuditLogInput,
} from '../shared/audit-log';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface StoredCredential {
  meta: CredentialMeta;
  iv: string;
  tag: string;
  content: string;
}

export interface ExecutionFilter {
  workflowId?: string;
  status?: string;
  mode?: string;
  q?: string;
  limit?: number;
}

const CREDENTIAL_TYPES: CredentialType[] = ['ai-openai', 'ai-ollama', 'http'];
const VERSION_LIMIT = 30;
const MAX_CREDENTIALS = 50;
const API_KEY_MAX_EXPIRY_DAYS = 3650;
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RETENTION_KEYS = new Set(['maxRuns', 'maxAgeDays']);
const DAY_MS = 86_400_000;

interface StoredVersion {
  id: string;
  workflowId: string;
  savedAt: string;
  label: string;
  workflow: Workflow;
}

interface StoredApiKey {
  meta: ApiKeyMeta;
  hash: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function normalizeApiKeyScopes(raw: unknown): ApiKeyScope[] {
  if (!Array.isArray(raw)) return [...API_KEY_SCOPES];
  const scopes = API_KEY_SCOPES.filter((scope) => raw.includes(scope));
  return scopes.length > 0 ? [...scopes] : [...API_KEY_SCOPES];
}

function normalizeApiKeyExpiry(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function isExpiredApiKey(meta: ApiKeyMeta, nowMs: number): boolean {
  if (!meta.expiresAt) return false;
  const ms = Date.parse(meta.expiresAt);
  return Number.isFinite(ms) && ms <= nowMs;
}

function cleanApiKeyMeta(meta: ApiKeyMeta): ApiKeyMeta {
  return {
    ...meta,
    scopes: normalizeApiKeyScopes(meta.scopes),
    expiresAt: normalizeApiKeyExpiry(meta.expiresAt),
  };
}

function parseApiKeyScopes(raw: unknown): ApiKeyScope[] {
  if (raw === undefined || raw === null) return [...API_KEY_SCOPES];
  if (!Array.isArray(raw)) throw new InputError('Scopes must be an array of "read", "run", or "write".');
  const scopes: ApiKeyScope[] = [];
  for (const value of raw) {
    if (typeof value !== 'string' || !API_KEY_SCOPES.includes(value as ApiKeyScope)) {
      throw new InputError('Scopes must be "read", "run", or "write".');
    }
    const scope = value as ApiKeyScope;
    if (!scopes.includes(scope)) scopes.push(scope);
  }
  if (scopes.length === 0) throw new InputError('Pick at least one scope: read, run, or write.');
  return API_KEY_SCOPES.filter((scope) => scopes.includes(scope));
}

function parseApiKeyExpiry(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (
    typeof raw !== 'number' ||
    !Number.isFinite(raw) ||
    !Number.isInteger(raw) ||
    raw < 1 ||
    raw > API_KEY_MAX_EXPIRY_DAYS
  ) {
    throw new InputError(
      `Expiry must be a whole number of days from 1 to ${API_KEY_MAX_EXPIRY_DAYS}, or null for no expiry.`,
    );
  }
  return new Date(Date.now() + raw * 86_400_000).toISOString();
}

function normalizeSettings(raw: unknown): Workflow['settings'] {
  if (!isRecord(raw)) return { errorMode: 'stop' };
  const settings: Workflow['settings'] = {
    errorMode: raw.errorMode === 'continue' ? 'continue' : 'stop',
  };
  if (typeof raw.timezone === 'string' && raw.timezone.trim()) settings.timezone = raw.timezone.trim().slice(0, 80);
  const locale = normalizeLocaleTag(raw.locale);
  if (locale) settings.locale = locale;
  if (typeof raw.errorWorkflowId === 'string' && raw.errorWorkflowId.trim()) {
    settings.errorWorkflowId = raw.errorWorkflowId.trim().slice(0, 80);
  }
  if (
    typeof raw.timeoutMs === 'number' &&
    Number.isFinite(raw.timeoutMs) &&
    raw.timeoutMs >= 1000 &&
    raw.timeoutMs <= 600000
  ) {
    settings.timeoutMs = Math.trunc(raw.timeoutMs);
  }
  return settings;
}

function normalizeTimestamp(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim() && !Number.isNaN(Date.parse(value))) return value.trim().slice(0, 40);
  return fallback;
}

function normalizeNodeSettings(raw: unknown): NodeSettings | undefined {
  if (!isRecord(raw)) return undefined;
  const settings: NodeSettings = {};
  if (raw.retryOnFail === true) {
    settings.retryOnFail = true;
    const tries = Math.trunc(Number(raw.maxTries ?? 2));
    const wait = Math.trunc(Number(raw.retryWaitMs ?? 500));
    settings.maxTries = Number.isFinite(tries) ? Math.min(10, Math.max(1, tries)) : 2;
    settings.retryWaitMs = Number.isFinite(wait) ? Math.min(60_000, Math.max(0, wait)) : 500;
  }
  if (raw.onError === 'continue' || raw.onError === 'stop' || raw.onError === 'errorOutput') settings.onError = raw.onError;
  return Object.keys(settings).length > 0 ? settings : undefined;
}

function contentFingerprint(workflow: Workflow): string {
  return JSON.stringify({
    name: workflow.name,
    description: workflow.description,
    nodes: workflow.nodes,
    edges: workflow.edges,
    tags: workflow.tags,
    settings: workflow.settings,
  });
}

function versionLabel(previous: Workflow, next: Pick<Workflow, 'name' | 'nodes' | 'edges'>): string {
  if (previous.name !== next.name) return `Renamed to “${next.name.slice(0, 48)}”`;
  if (previous.nodes.length !== next.nodes.length) {
    return `${previous.nodes.length} → ${next.nodes.length} node${next.nodes.length === 1 ? '' : 's'}`;
  }
  if (previous.edges.length !== next.edges.length) {
    return `${previous.edges.length} → ${next.edges.length} link${next.edges.length === 1 ? '' : 's'}`;
  }
  return 'Edited workflow';
}

function versionSummary(version: StoredVersion): WorkflowVersionSummary {
  return {
    id: version.id,
    workflowId: version.workflowId,
    savedAt: version.savedAt,
    name: version.workflow.name,
    nodeCount: version.workflow.nodes.length,
    edgeCount: version.workflow.edges.length,
    label: version.label,
  };
}

/** Normalize any workflow-like object into a safe, complete Workflow record. */
export function normalizeWorkflow(
  raw: Partial<Workflow>,
  opts: { id?: string; now?: string } = {},
): Workflow {
  const now = opts.now ?? new Date().toISOString();
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const nodes: WorkflowNode[] = [];
  rawNodes.forEach((candidate, index) => {
    if (!isRecord(candidate) || typeof candidate.type !== 'string' || !candidate.type.trim()) return;
    const def = getNodeType(candidate.type);
    const position: Record<string, unknown> = isRecord(candidate.position) ? candidate.position : {};
    const x = Number(position.x);
    const y = Number(position.y);
    const rawConfig = isRecord(candidate.config) ? candidate.config : {};
    const nodeName = (
      typeof candidate.name === 'string' && candidate.name.trim()
        ? candidate.name.trim()
        : def?.label ?? `Step ${index + 1}`
    ).slice(0, 120);
    const node: WorkflowNode = {
      id:
        typeof candidate.id === 'string' && candidate.id.trim()
          ? candidate.id.trim().slice(0, 80)
          : newId('node'),
      type: candidate.type.trim().slice(0, 80),
      name: nodeName,
      position: {
        x: Number.isFinite(x) ? x : 120 + index * 48,
        y: Number.isFinite(y) ? y : 160,
      },
      config: { ...(def ? structuredClone(def.defaults) : {}), ...rawConfig },
    };
    if (typeof candidate.notes === 'string' && candidate.notes.trim()) node.notes = candidate.notes.trim().slice(0, 2000);
    if (candidate.disabled === true) node.disabled = true;
    const settings = normalizeNodeSettings(candidate.settings);
    if (settings) node.settings = settings;
    const pinnedData = normalizePinnedData(candidate.pinnedData);
    if (pinnedData !== undefined) node.pinnedData = pinnedData;
    if (isRecord(candidate.customDef)) {
      try {
        node.customDef = normalizeCustomNodeInput(candidate.customDef);
      } catch {
        // Keep loading the workflow even if an embedded custom node is malformed.
      }
    }
    nodes.push(node);
  });

  // Keep ids unique inside a workflow so edges always have one meaning.
  const usedIds = new Set<string>();
  for (const node of nodes) {
    if (usedIds.has(node.id)) node.id = newId('node');
    usedIds.add(node.id);
  }
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
  const edges: WorkflowEdge[] = [];
  const seenEdges = new Set<string>();
  for (const candidate of rawEdges) {
    if (!isRecord(candidate)) continue;
    const source = asString(candidate.source);
    const target = asString(candidate.target);
    if (!source || !target || source === target) continue;
    const sourceNode = nodeById.get(source);
    const targetNode = nodeById.get(target);
    if (!sourceNode || !targetNode) continue;

    const sourceDef = getNodeType(sourceNode.type);
    const targetDef = getNodeType(targetNode.type);
    let sourceHandle =
      typeof candidate.sourceHandle === 'string' && candidate.sourceHandle ? candidate.sourceHandle : null;
    let targetHandle =
      typeof candidate.targetHandle === 'string' && candidate.targetHandle ? candidate.targetHandle : null;
    if (sourceDef && sourceDef.outputs.length > 0) {
      const allowedOutputs = getNodeOutputs(sourceNode, sourceDef);
      if (!sourceHandle || !allowedOutputs.some((p) => p.id === sourceHandle)) {
        // Drop an error-branch edge when its step no longer sends failures to an error output.
        if (sourceHandle === 'error') continue;
        sourceHandle = allowedOutputs[0]?.id ?? sourceDef.outputs[0].id;
      }
    }
    if (targetDef && targetDef.inputs.length > 0) {
      if (!targetHandle || !targetDef.inputs.some((p) => p.id === targetHandle)) {
        targetHandle = targetDef.inputs[0].id;
      }
    }
    const signature = `${source}|${sourceHandle ?? ''}|${target}|${targetHandle ?? ''}`;
    if (seenEdges.has(signature)) continue;
    seenEdges.add(signature);
    edges.push({
      id:
        typeof candidate.id === 'string' && candidate.id.trim()
          ? candidate.id.trim().slice(0, 80)
          : newId('edge'),
      source,
      sourceHandle,
      target,
      targetHandle,
    });
  }

  return {
    id: opts.id ?? (asString(raw.id).trim().slice(0, 80) || newId('wf')),
    name: asString(raw.name).trim().slice(0, 120) || 'Untitled workflow',
    description: asString(raw.description).slice(0, 600),
    nodes,
    edges,
    active: raw.active === true,
    tags: Array.isArray(raw.tags)
      ? raw.tags
          .filter((t): t is string => typeof t === 'string')
          .slice(0, 12)
          .map((t) => t.trim().slice(0, 40))
          .filter(Boolean)
      : [],
    settings: normalizeSettings(raw.settings),
    folderId: typeof raw.folderId === 'string' && raw.folderId.trim() ? raw.folderId.trim().slice(0, 80) : null,
    createdAt: normalizeTimestamp(raw.createdAt, now),
    updatedAt: normalizeTimestamp(raw.updatedAt, now),
  };
}

export function summarizeExecution(execution: Execution): ExecutionSummary {
  return {
    id: execution.id,
    workflowId: execution.workflowId,
    workflowName: execution.workflowName,
    mode: execution.mode,
    status: execution.status,
    startedAt: execution.startedAt,
    finishedAt: execution.finishedAt,
    durationMs: execution.durationMs,
    stepCount: execution.steps.length,
    error: execution.error,
  };
}

function normalizeExecution(raw: Execution): Execution {
  return {
    ...raw,
    steps: Array.isArray(raw.steps) ? raw.steps : [],
    output: Array.isArray(raw.output) ? raw.output : [],
  };
}

function normalizeRetention(raw: unknown): RetentionSettings {
  if (!isRecord(raw)) return { ...DEFAULT_RETENTION };
  const maxRuns =
    typeof raw.maxRuns === 'number' &&
    Number.isInteger(raw.maxRuns) &&
    raw.maxRuns >= 10 &&
    raw.maxRuns <= 5000
      ? raw.maxRuns
      : DEFAULT_RETENTION.maxRuns;
  const maxAgeDays =
    raw.maxAgeDays === null || raw.maxAgeDays === undefined
      ? null
      : typeof raw.maxAgeDays === 'number' &&
          Number.isInteger(raw.maxAgeDays) &&
          raw.maxAgeDays >= 1 &&
          raw.maxAgeDays <= 3650
        ? raw.maxAgeDays
        : null;
  return { maxRuns, maxAgeDays };
}

function pruneExecutionList(
  executions: Execution[],
  retention: RetentionSettings,
  nowMs: number,
): { executions: Execution[]; removed: number } {
  const cutoff = retention.maxAgeDays === null ? null : nowMs - retention.maxAgeDays * DAY_MS;
  const timeOf = (execution: Execution): number => {
    const parsed = Date.parse(execution.startedAt);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const kept = executions
    .filter((execution) => {
      if (cutoff === null) return true;
      const started = Date.parse(execution.startedAt);
      return !Number.isFinite(started) || started >= cutoff;
    })
    .sort((a, b) => timeOf(b) - timeOf(a))
    .slice(0, retention.maxRuns);
  return { executions: kept, removed: executions.length - kept.length };
}

function validateRetentionPatch(input: unknown, current: RetentionSettings): RetentionSettings {
  if (!isRecord(input)) throw new InputError('Retention settings must be a JSON object.');
  for (const key of Object.keys(input)) {
    if (!RETENTION_KEYS.has(key)) throw new InputError(`Unknown retention setting: "${key}".`);
  }
  const next: RetentionSettings = { ...current };
  if ('maxRuns' in input) {
    const value = input.maxRuns;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 10 || value > 5000) {
      throw new InputError('maxRuns must be a whole number between 10 and 5,000.');
    }
    next.maxRuns = value;
  }
  if ('maxAgeDays' in input) {
    const value = input.maxAgeDays;
    if (value === null) {
      next.maxAgeDays = null;
    } else if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 3650) {
      throw new InputError('maxAgeDays must be null or a whole number between 1 and 3,650.');
    } else {
      next.maxAgeDays = value;
    }
  }
  return next;
}

function normalizeCredentialInput(input: unknown): {
  name: string;
  type: CredentialType;
  data: CredentialData;
} {
  if (!isRecord(input)) throw new InputError('Connection details are required.');
  const name = asString(input.name).trim();
  if (!name) throw new InputError('Connection name is required.');
  if (name.length > 80) throw new InputError('Connection name must be 80 characters or fewer.');
  const type = input.type as CredentialType;
  if (!CREDENTIAL_TYPES.includes(type)) {
    throw new InputError('Connection type must be ai-openai, ai-ollama, or http.');
  }
  const rawData = isRecord(input.data) ? input.data : {};

  if (type === 'ai-openai') {
    const apiKey = asString(rawData.apiKey).trim();
    if (!apiKey) throw new InputError('An API key is required for an OpenAI-compatible connection.');
    const baseUrl = asString(rawData.baseUrl).trim().replace(/\/+$/, '');
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new InputError('Base URL must start with http:// or https://.');
    }
    return { name, type, data: { apiKey, ...(baseUrl ? { baseUrl } : {}) } };
  }

  if (type === 'ai-ollama') {
    const baseUrl = asString(rawData.baseUrl).trim().replace(/\/+$/, '');
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new InputError('Base URL must start with http:// or https://.');
    }
    return { name, type, data: baseUrl ? { baseUrl } : {} };
  }

  if (!isRecord(rawData.headers)) {
    throw new InputError('Header auth needs a headers object with at least one header.');
  }
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawData.headers)) {
    const headerName = key.trim();
    if (!headerName) continue;
    if (typeof value !== 'string') throw new InputError(`Header "${headerName}" must be a text value.`);
    if (/[\r\n]/.test(headerName) || /[\r\n]/.test(value)) {
      throw new InputError('Header names and values cannot contain line breaks.');
    }
    headers[headerName] = value;
  }
  if (Object.keys(headers).length === 0) {
    throw new InputError('Header auth needs at least one header.');
  }
  return { name, type, data: { headers } };
}

function credentialHint(type: CredentialType, data: CredentialData): string {
  if (type === 'ai-openai') {
    const key = data.apiKey ?? '';
    return `••••${key.slice(-4)}`;
  }
  if (type === 'ai-ollama') return data.baseUrl || 'http://127.0.0.1:11434';
  return `${Object.keys(data.headers ?? {}).length} header${Object.keys(data.headers ?? {}).length === 1 ? '' : 's'}`;
}

export class Store {
  readonly dataDir: string;
  private workflows: Workflow[] = [];
  private executions: Execution[] = [];
  private credentials: StoredCredential[] = [];
  private versions: StoredVersion[] = [];
  private variables: Variable[] = [];
  private apiKeys: StoredApiKey[] = [];
  private folders: WorkflowFolder[] = [];
  private customNodes: CustomNodeDef[] = [];
  private scheduleState: Record<string, string> = {};
  private publicCounters: Record<string, number> = {};
  private webhookLog: WebhookLogEntry[] = [];
  private auditLog: AuditLogEntry[] = [];
  private retention: RetentionSettings = { ...DEFAULT_RETENTION };
  private key: Buffer | null = null;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    this.tightenPermissions();
    this.load();
  }

  /** Best-effort: make the data folder private and tighten older data files to owner-only. */
  private tightenPermissions(): void {
    try {
      fs.chmodSync(this.dataDir, 0o700);
    } catch {
      // Some filesystems do not support chmod.
    }
    const files = [
      'workflows.json',
      'executions.json',
      'credentials.json',
      'versions.json',
      'variables.json',
      'api-keys.json',
      'folders.json',
      'custom-nodes.json',
      'schedules.json',
      'public-limits.json',
      'webhook-log.json',
      'retention.json',
      'audit-log.json',
      'access-key.txt',
      'secret.key',
    ];
    for (const name of files) {
      const target = this.file(name);
      try {
        if (fs.existsSync(target)) fs.chmodSync(target, 0o600);
      } catch {
        // Ignore read-only volumes and filesystems without chmod.
      }
    }
  }

  private file(name: string): string {
    return path.join(this.dataDir, name);
  }

  private readJson<T>(name: string, fallback: T): T {
    const target = this.file(name);
    if (!fs.existsSync(target)) return fallback;
    try {
      return JSON.parse(fs.readFileSync(target, 'utf8')) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(name: string, value: unknown): void {
    const target = this.file(name);
    const temp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, target);
  }

  private load(): void {
    const workflowDoc = this.readJson<{ workflows?: unknown[] }>('workflows.json', { workflows: [] });
    this.workflows = Array.isArray(workflowDoc.workflows)
      ? workflowDoc.workflows
          .filter((w): w is Partial<Workflow> => isRecord(w))
          .map((w) => normalizeWorkflow(w, { id: asString(w.id) || newId('wf') }))
      : [];

    const executionDoc = this.readJson<{ executions?: unknown[] }>('executions.json', { executions: [] });
    this.executions = Array.isArray(executionDoc.executions)
      ? executionDoc.executions
          .filter((e): e is Execution => isRecord(e) && typeof e.id === 'string')
          .map((e) => normalizeExecution(e as Execution))
      : [];

    const retentionDoc = this.readJson<{ retention?: unknown }>('retention.json', {});
    this.retention = normalizeRetention(retentionDoc.retention);
    const prunedOnLoad = pruneExecutionList(this.executions, this.retention, Date.now());
    this.executions = prunedOnLoad.executions;
    if (prunedOnLoad.removed > 0) this.persistExecutions();

    const credentialDoc = this.readJson<{ credentials?: unknown[] }>('credentials.json', { credentials: [] });
    this.credentials = Array.isArray(credentialDoc.credentials)
      ? credentialDoc.credentials
          .filter((c): c is StoredCredential => isRecord(c) && isRecord(c.meta) && typeof c.content === 'string')
          .map((c) => c as StoredCredential)
      : [];

    const versionDoc = this.readJson<{ versions?: unknown[] }>('versions.json', { versions: [] });
    this.versions = Array.isArray(versionDoc.versions)
      ? versionDoc.versions
          .filter((v): v is StoredVersion => isRecord(v) && typeof v.id === 'string' && isRecord(v.workflow))
          .map((v) => ({
            id: v.id,
            workflowId: String(v.workflowId ?? v.workflow.id ?? ''),
            savedAt: String(v.savedAt ?? new Date().toISOString()),
            label: String(v.label ?? 'Saved version'),
            workflow: normalizeWorkflow(v.workflow, { id: asString(v.workflow.id) || newId('wf') }),
          }))
      : [];

    const variableDoc = this.readJson<{ variables?: unknown[] }>('variables.json', { variables: [] });
    this.variables = Array.isArray(variableDoc.variables)
      ? variableDoc.variables
          .filter((v): v is Variable => isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string')
          .map((v) => ({
            id: v.id,
            name: v.name,
            value: String(v.value ?? ''),
            createdAt: String(v.createdAt ?? new Date().toISOString()),
            updatedAt: String(v.updatedAt ?? new Date().toISOString()),
          }))
      : [];

    const apiKeyDoc = this.readJson<{ keys?: unknown[] }>('api-keys.json', { keys: [] });
    this.apiKeys = Array.isArray(apiKeyDoc.keys)
      ? apiKeyDoc.keys
          .filter(
            (k): k is { meta: Record<string, unknown>; hash: string } =>
              isRecord(k) && isRecord(k.meta) && typeof k.hash === 'string' && typeof k.meta.id === 'string',
          )
          .map((k) => ({
            meta: {
              id: String(k.meta.id),
              name: asString(k.meta.name),
              prefix: asString(k.meta.prefix),
              createdAt: asString(k.meta.createdAt) || new Date().toISOString(),
              ...(typeof k.meta.lastUsedAt === 'string' && k.meta.lastUsedAt
                ? { lastUsedAt: k.meta.lastUsedAt }
                : {}),
              scopes: normalizeApiKeyScopes(k.meta.scopes),
              expiresAt: normalizeApiKeyExpiry(k.meta.expiresAt),
            },
            hash: k.hash,
          }))
      : [];

    const folderDoc = this.readJson<{ folders?: unknown[] }>('folders.json', { folders: [] });
    this.folders = Array.isArray(folderDoc.folders)
      ? folderDoc.folders
          .filter((f): f is WorkflowFolder => isRecord(f) && typeof f.id === 'string' && typeof f.name === 'string')
          .map((f) => ({
            id: f.id,
            name: f.name,
            createdAt: String(f.createdAt ?? new Date().toISOString()),
            updatedAt: String(f.updatedAt ?? new Date().toISOString()),
          }))
      : [];

    const customDoc = this.readJson<{ nodes?: unknown[] }>('custom-nodes.json', { nodes: [] });
    this.customNodes = [];
    for (const entry of Array.isArray(customDoc.nodes) ? customDoc.nodes : []) {
      try {
        const cleaned = normalizeCustomNodeInput(entry);
        const source = isRecord(entry) ? entry : {};
        this.customNodes.push({
          ...cleaned,
          createdAt: asString(source.createdAt) || new Date().toISOString(),
          updatedAt: asString(source.updatedAt) || new Date().toISOString(),
        });
      } catch {
        // Skip broken custom node entries so one bad record cannot block startup.
      }
    }

    for (const workflow of this.workflows) {
      if (workflow.folderId && !this.folders.some((folder) => folder.id === workflow.folderId)) {
        workflow.folderId = null;
      }
    }

    const scheduleDoc = this.readJson<{ runs?: unknown }>('schedules.json', { runs: {} });
    this.scheduleState = isRecord(scheduleDoc.runs)
      ? Object.fromEntries(
          Object.entries(scheduleDoc.runs).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
      : {};

    const publicLimitsDoc = this.readJson<{ counters?: unknown }>('public-limits.json', {});
    this.publicCounters = normalizePublicCounters(publicLimitsDoc.counters);

    const webhookLogDoc = this.readJson<{ entries?: unknown }>('webhook-log.json', {});
    this.webhookLog = normalizeWebhookLog(webhookLogDoc.entries);

    const auditLogDoc = this.readJson<{ entries?: unknown }>('audit-log.json', {});
    this.auditLog = normalizeAuditLog(auditLogDoc.entries);
  }

  private persistWorkflows(): void {
    this.writeJson('workflows.json', { workflows: this.workflows });
  }

  private persistExecutions(): void {
    this.writeJson('executions.json', { executions: this.executions });
  }

  private persistCredentials(): void {
    this.writeJson('credentials.json', { credentials: this.credentials });
  }

  private persistVersions(): void {
    this.writeJson('versions.json', { versions: this.versions });
  }

  private persistVariables(): void {
    this.writeJson('variables.json', { variables: this.variables });
  }

  private persistApiKeys(): void {
    this.writeJson('api-keys.json', { keys: this.apiKeys });
  }

  private persistFolders(): void {
    this.writeJson('folders.json', { folders: this.folders });
  }

  private persistCustomNodes(): void {
    this.writeJson('custom-nodes.json', { nodes: this.customNodes });
  }

  private persistRetention(): void {
    this.writeJson('retention.json', { retention: this.retention });
  }

  private persistPublicCounters(): void {
    this.writeJson('public-limits.json', { counters: this.publicCounters });
  }

  private persistWebhookLog(): void {
    this.writeJson('webhook-log.json', { entries: this.webhookLog });
  }

  private persistAuditLog(): void {
    this.writeJson('audit-log.json', { entries: this.auditLog });
  }

  /* ------------------------------ Workflows ------------------------------ */

  listWorkflows(): Workflow[] {
    return [...this.workflows].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  }

  getWorkflow(id: string): Workflow | undefined {
    return this.workflows.find((w) => w.id === id);
  }

  createWorkflow(input: Partial<Workflow> = {}): Workflow {
    const now = new Date().toISOString();
    const requestedId = asString(input.id).trim();
    const id = requestedId && !this.workflows.some((w) => w.id === requestedId) ? requestedId : newId('wf');
    const workflow = normalizeWorkflow(
      {
        ...input,
        createdAt: now,
        updatedAt: now,
      },
      { id, now },
    );
    if (workflow.folderId && !this.folders.some((folder) => folder.id === workflow.folderId)) {
      workflow.folderId = null;
    }
    this.workflows.push(workflow);
    this.persistWorkflows();
    return workflow;
  }

  saveWorkflow(id: string, patch: Partial<WorkflowInput>): Workflow | undefined {
    const index = this.workflows.findIndex((w) => w.id === id);
    if (index < 0) return undefined;
    const existing = this.workflows[index];
    const nowMs = Math.max(Date.now(), Date.parse(existing.updatedAt) + 1 || 0);
    const now = new Date(nowMs).toISOString();
    const merged = normalizeWorkflow(
      {
        ...existing,
        ...patch,
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: now,
        settings: patch.settings ? { ...existing.settings, ...patch.settings } : existing.settings,
      },
      { id: existing.id, now },
    );
    if (contentFingerprint(existing) !== contentFingerprint(merged)) {
      this.recordVersion(existing, versionLabel(existing, merged));
    }
    if (merged.folderId && !this.folders.some((folder) => folder.id === merged.folderId)) {
      merged.folderId = null;
    }
    this.workflows[index] = merged;
    this.persistWorkflows();
    return merged;
  }

  /* ------------------------------- Folders ------------------------------- */

  /** Validate a workflow folderId from a request. Returns undefined when absent. */
  resolveFolderId(raw: unknown): string | null | undefined {
    if (raw === undefined) return undefined;
    if (raw === null || raw === '') return null;
    if (typeof raw !== 'string') throw new InputError('folderId must be a folder id or null.');
    const id = raw.trim();
    if (!id) return null;
    if (!this.folders.some((folder) => folder.id === id)) throw new InputError('Folder not found.');
    return id;
  }

  listFolders(): WorkflowFolder[] {
    return [...this.folders]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((folder) => ({ ...folder }));
  }

  getFolder(id: string): WorkflowFolder | undefined {
    const found = this.folders.find((folder) => folder.id === id);
    return found ? { ...found } : undefined;
  }

  private cleanFolderName(input: unknown): string {
    if (!isRecord(input)) throw new InputError('Folder name is required.');
    if (typeof input.name !== 'string') throw new InputError('Folder name must be text.');
    const name = input.name.trim();
    if (!name) throw new InputError('Folder name is required.');
    if (name.length > 60) throw new InputError('Folder name must be 60 characters or fewer.');
    if (/[\u0000-\u001f\u007f]/.test(name)) throw new InputError('Folder name cannot contain control characters.');
    return name;
  }

  createFolder(input: unknown): WorkflowFolder {
    const name = this.cleanFolderName(input);
    if (this.folders.length >= 100) throw new InputError('You can keep up to 100 folders. Remove one first.');
    if (this.folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
      throw new InputError(`A folder named "${name}" already exists.`);
    }
    const now = new Date().toISOString();
    const folder: WorkflowFolder = { id: newId('folder'), name, createdAt: now, updatedAt: now };
    this.folders.push(folder);
    this.persistFolders();
    return { ...folder };
  }

  renameFolder(id: string, input: unknown): WorkflowFolder | undefined {
    const folder = this.folders.find((entry) => entry.id === id);
    if (!folder) return undefined;
    const name = this.cleanFolderName(input);
    if (this.folders.some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())) {
      throw new InputError(`A folder named "${name}" already exists.`);
    }
    folder.name = name;
    folder.updatedAt = new Date().toISOString();
    this.persistFolders();
    return { ...folder };
  }

  deleteFolder(id: string): boolean {
    const before = this.folders.length;
    this.folders = this.folders.filter((folder) => folder.id !== id);
    if (this.folders.length === before) return false;
    this.persistFolders();
    let changed = false;
    for (const workflow of this.workflows) {
      if (workflow.folderId === id) {
        workflow.folderId = null;
        changed = true;
      }
    }
    if (changed) this.persistWorkflows();
    return true;
  }

  /* ----------------------------- Custom nodes ---------------------------- */

  listCustomNodes(): CustomNodeDef[] {
    return this.customNodes.map((node) => structuredClone(node)).sort((a, b) => a.name.localeCompare(b.name));
  }

  getCustomNode(id: string): CustomNodeDef | undefined {
    const found = this.customNodes.find((node) => node.id === id);
    return found ? structuredClone(found) : undefined;
  }

  createCustomNode(input: unknown): CustomNodeDef {
    let cleaned: Omit<CustomNodeDef, 'createdAt' | 'updatedAt'>;
    try {
      cleaned = normalizeCustomNodeInput(input);
    } catch (err) {
      throw new InputError(err instanceof Error ? err.message : String(err));
    }
    if (this.customNodes.some((node) => node.id === cleaned.id)) {
      throw new InputError(`A custom node with ID "${cleaned.id}" already exists.`);
    }
    if (this.customNodes.length >= 50) throw new InputError('You can keep up to 50 custom nodes. Remove one first.');
    const now = new Date().toISOString();
    const created: CustomNodeDef = { ...cleaned, createdAt: now, updatedAt: now };
    this.customNodes.push(created);
    this.persistCustomNodes();
    return structuredClone(created);
  }

  updateCustomNode(id: string, input: unknown): CustomNodeDef | undefined {
    const index = this.customNodes.findIndex((node) => node.id === id);
    if (index < 0) return undefined;
    let cleaned: Omit<CustomNodeDef, 'createdAt' | 'updatedAt'>;
    try {
      cleaned = normalizeCustomNodeInput({ ...(isRecord(input) ? input : {}), id });
    } catch (err) {
      throw new InputError(err instanceof Error ? err.message : String(err));
    }
    const existing = this.customNodes[index];
    const updated: CustomNodeDef = {
      ...cleaned,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.customNodes[index] = updated;
    this.persistCustomNodes();
    return structuredClone(updated);
  }

  saveCustomNode(input: unknown): CustomNodeDef {
    let cleaned: Omit<CustomNodeDef, 'createdAt' | 'updatedAt'>;
    try {
      cleaned = normalizeCustomNodeInput(input);
    } catch (err) {
      throw new InputError(err instanceof Error ? err.message : String(err));
    }
    if (this.customNodes.some((node) => node.id === cleaned.id)) {
      return this.updateCustomNode(cleaned.id, cleaned) as CustomNodeDef;
    }
    return this.createCustomNode(cleaned);
  }

  deleteCustomNode(id: string): boolean {
    const before = this.customNodes.length;
    this.customNodes = this.customNodes.filter((node) => node.id !== id);
    if (this.customNodes.length === before) return false;
    this.persistCustomNodes();
    return true;
  }

  /* ------------------------------ Versions ------------------------------- */

  private recordVersion(workflow: Workflow, label: string): void {
    const version: StoredVersion = {
      id: newId('ver'),
      workflowId: workflow.id,
      savedAt: new Date().toISOString(),
      label,
      workflow: structuredClone(workflow),
    };
    const forWorkflow = [version, ...this.versions.filter((v) => v.workflowId === workflow.id)].slice(0, VERSION_LIMIT);
    this.versions = [...forWorkflow, ...this.versions.filter((v) => v.workflowId !== workflow.id)];
    this.persistVersions();
  }

  listVersions(workflowId: string): WorkflowVersionSummary[] {
    return this.versions
      .filter((v) => v.workflowId === workflowId)
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0))
      .map(versionSummary);
  }

  getVersion(workflowId: string, versionId: string): WorkflowVersion | undefined {
    const found = this.versions.find((v) => v.workflowId === workflowId && v.id === versionId);
    if (!found) return undefined;
    return { ...versionSummary(found), workflow: structuredClone(found.workflow) };
  }

  restoreVersion(workflowId: string, versionId: string): Workflow | undefined {
    const index = this.workflows.findIndex((w) => w.id === workflowId);
    const version = this.versions.find((v) => v.workflowId === workflowId && v.id === versionId);
    if (index < 0 || !version) return undefined;
    const existing = this.workflows[index];
    const nowMs = Math.max(Date.now(), Date.parse(existing.updatedAt) + 1 || 0);
    const now = new Date(nowMs).toISOString();
    this.recordVersion(existing, `Before restoring “${version.workflow.name.slice(0, 40)}”`);
    const restored = normalizeWorkflow(
      {
        ...structuredClone(version.workflow),
        id: existing.id,
        active: existing.active,
        createdAt: existing.createdAt,
        updatedAt: now,
      },
      { id: existing.id, now },
    );
    this.workflows[index] = restored;
    this.persistWorkflows();
    return restored;
  }

  deleteWorkflow(id: string): boolean {
    const before = this.workflows.length;
    this.workflows = this.workflows.filter((w) => w.id !== id);
    if (this.workflows.length === before) return false;
    this.persistWorkflows();
    const versionsBefore = this.versions.length;
    this.versions = this.versions.filter((v) => v.workflowId !== id);
    if (this.versions.length !== versionsBefore) this.persistVersions();
    this.clearExecutions(id);
    return true;
  }

  duplicateWorkflow(id: string): Workflow | undefined {
    const original = this.getWorkflow(id);
    if (!original) return undefined;
    const now = new Date().toISOString();
    const idMap = new Map<string, string>();
    for (const node of original.nodes) idMap.set(node.id, newId('node'));
    const nodes = original.nodes.map((node) => ({
      ...structuredClone(node),
      id: idMap.get(node.id)!,
    }));
    const edges = original.edges.map((edge) => ({
      ...edge,
      id: newId('edge'),
      source: idMap.get(edge.source) ?? edge.source,
      target: idMap.get(edge.target) ?? edge.target,
    }));
    const duplicate: Workflow = {
      ...structuredClone(original),
      id: newId('wf'),
      name: `${original.name} copy`,
      nodes,
      edges,
      active: false,
      createdAt: now,
      updatedAt: now,
    };
    this.workflows.push(duplicate);
    this.persistWorkflows();
    return duplicate;
  }

  /* ------------------------------ Executions ----------------------------- */

  addExecution(execution: Execution): Execution {
    const normalized = normalizeExecution(execution);
    this.executions = [normalized, ...this.executions.filter((e) => e.id !== normalized.id)];
    this.pruneExecutionsInMemory(Date.now());
    this.persistExecutions();
    return normalized;
  }

  getRetention(): RetentionSettings {
    return { ...this.retention };
  }

  /** Apply the current retention rules immediately and return how many runs were removed. */
  pruneExecutions(now = Date.now()): number {
    const removed = this.pruneExecutionsInMemory(now);
    if (removed > 0) this.persistExecutions();
    return removed;
  }

  saveRetention(input: unknown): { retention: RetentionSettings; removed: number } {
    this.retention = validateRetentionPatch(input, this.retention);
    this.persistRetention();
    const removed = this.pruneExecutionsInMemory(Date.now());
    if (removed > 0) this.persistExecutions();
    return { retention: this.getRetention(), removed };
  }

  private pruneExecutionsInMemory(nowMs: number): number {
    const result = pruneExecutionList(this.executions, this.retention, nowMs);
    this.executions = result.executions;
    return result.removed;
  }

  getExecution(id: string): Execution | undefined {
    return this.executions.find((e) => e.id === id);
  }

  listExecutions(filter: ExecutionFilter = {}): ExecutionSummary[] {
    const limitRaw = Number(filter.limit ?? 50);
    const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.trunc(limitRaw))) : 50;
    const q = (filter.q ?? '').trim().toLowerCase();
    return this.executions
      .filter((execution) => {
        if (filter.workflowId && execution.workflowId !== filter.workflowId) return false;
        if (filter.status && execution.status !== filter.status) return false;
        if (filter.mode && execution.mode !== filter.mode) return false;
        if (q) {
          const haystack = [
            execution.workflowName,
            execution.error ?? '',
            execution.id,
            execution.mode,
            execution.status,
            ...execution.steps.flatMap((step) => [step.nodeName, step.nodeType, step.error ?? '']),
            JSON.stringify(execution.steps.map((s) => ({ input: s.input, output: s.output }))),
            JSON.stringify(execution.output),
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))
      .slice(0, limit)
      .map(summarizeExecution);
  }

  clearExecutions(workflowId?: string): void {
    this.executions = workflowId ? this.executions.filter((e) => e.workflowId !== workflowId) : [];
    this.persistExecutions();
  }

  /* ------------------------------ Credentials ---------------------------- */

  private encryptionKey(): Buffer {
    if (this.key) return this.key;
    const envKey = process.env.TERRESSAMATION_ENCRYPTION_KEY?.trim();
    if (envKey) {
      this.key = createHash('sha256').update(envKey).digest();
      return this.key;
    }
    const keyFile = this.file('secret.key');
    if (fs.existsSync(keyFile)) {
      const raw = fs.readFileSync(keyFile, 'utf8').trim();
      this.key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : createHash('sha256').update(raw).digest();
      return this.key;
    }
    const key = randomBytes(32);
    fs.writeFileSync(keyFile, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(keyFile, 0o600);
    } catch {
      // Some filesystems do not support chmod; the key file is still private to the data directory.
    }
    this.key = key;
    return key;
  }

  private encrypt(data: CredentialData): { iv: string; tag: string; content: string } {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey(), iv);
    const content = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
    return {
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      content: content.toString('base64'),
    };
  }

  private decrypt(record: StoredCredential): CredentialData {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey(),
      Buffer.from(record.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(record.content, 'base64')), decipher.final()]);
    return JSON.parse(plain.toString('utf8')) as CredentialData;
  }

  listCredentials(): CredentialMeta[] {
    return [...this.credentials]
      .sort((a, b) => (a.meta.createdAt < b.meta.createdAt ? 1 : a.meta.createdAt > b.meta.createdAt ? -1 : 0))
      .map((c) => ({ ...c.meta }));
  }

  addCredential(input: unknown): CredentialMeta {
    if (this.credentials.length >= MAX_CREDENTIALS) {
      throw new InputError(`You can keep up to ${MAX_CREDENTIALS} saved connections. Remove one first.`);
    }
    const { name, type, data } = normalizeCredentialInput(input);
    const meta: CredentialMeta = {
      id: newId('cred'),
      name,
      type,
      createdAt: new Date().toISOString(),
      hint: credentialHint(type, data),
    };
    const encrypted = this.encrypt(data);
    this.credentials.push({ meta, ...encrypted });
    this.persistCredentials();
    return { ...meta };
  }

  deleteCredential(id: string): boolean {
    const before = this.credentials.length;
    this.credentials = this.credentials.filter((c) => c.meta.id !== id);
    if (this.credentials.length === before) return false;
    this.persistCredentials();
    return true;
  }

  getCredentialSecret(id: string): CredentialSecret | undefined {
    const record = this.credentials.find((c) => c.meta.id === id);
    if (!record) return undefined;
    try {
      return {
        id: record.meta.id,
        name: record.meta.name,
        type: record.meta.type,
        data: this.decrypt(record),
      };
    } catch {
      return undefined;
    }
  }

  getCredentialSecrets(): Record<string, CredentialSecret> {
    const result: Record<string, CredentialSecret> = {};
    for (const record of this.credentials) {
      const secret = this.getCredentialSecret(record.meta.id);
      if (secret) result[secret.id] = secret;
    }
    return result;
  }

  /* ------------------------------ Variables ------------------------------ */

  listVariables(): Variable[] {
    return [...this.variables]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((v) => ({ ...v }));
  }

  getVariableMap(): Record<string, string> {
    return Object.fromEntries(this.variables.map((v) => [v.name, v.value]));
  }

  private cleanVariable(input: { name?: unknown; value?: unknown }, allowMissingValue = false): { name: string; value: string } {
    const name = asString(input.name).trim();
    if (!name) throw new InputError('Variable name is required.');
    if (!VARIABLE_NAME.test(name)) {
      throw new InputError('Variable names must start with a letter or underscore and use only letters, digits, and underscores.');
    }
    if (name.length > 48) throw new InputError('Variable names must be 48 characters or fewer.');
    if (input.value !== undefined && typeof input.value !== 'string') {
      throw new InputError('Variable value must be text.');
    }
    if (!allowMissingValue && input.value === undefined) throw new InputError('Variable value is required.');
    const value = asString(input.value);
    if (value.length > 4000) throw new InputError('Variable values must be 4,000 characters or fewer.');
    return { name, value };
  }

  saveVariable(input: unknown): Variable {
    if (!isRecord(input)) throw new InputError('Variable details are required.');
    const { name, value } = this.cleanVariable(input);
    const now = new Date().toISOString();
    const existing = this.variables.find((v) => v.name === name);
    if (existing) {
      existing.value = value;
      existing.updatedAt = now;
      this.persistVariables();
      return { ...existing };
    }
    const created: Variable = { id: newId('var'), name, value, createdAt: now, updatedAt: now };
    this.variables.push(created);
    this.persistVariables();
    return { ...created };
  }

  updateVariable(id: string, input: unknown): Variable | undefined {
    const existing = this.variables.find((v) => v.id === id);
    if (!existing) return undefined;
    if (!isRecord(input)) throw new InputError('Variable details are required.');
    const { name, value } = this.cleanVariable(input);
    if (name !== existing.name && this.variables.some((v) => v.name === name && v.id !== id)) {
      throw new InputError(`A variable named "${name}" already exists.`);
    }
    existing.name = name;
    existing.value = value;
    existing.updatedAt = new Date().toISOString();
    this.persistVariables();
    return { ...existing };
  }

  deleteVariable(id: string): boolean {
    const before = this.variables.length;
    this.variables = this.variables.filter((v) => v.id !== id);
    if (this.variables.length === before) return false;
    this.persistVariables();
    return true;
  }

  /* ------------------------------ API keys ------------------------------- */

  listApiKeys(): ApiKeyMeta[] {
    return [...this.apiKeys]
      .sort((a, b) => (a.meta.createdAt < b.meta.createdAt ? 1 : a.meta.createdAt > b.meta.createdAt ? -1 : 0))
      .map((k) => ({ ...cleanApiKeyMeta(k.meta), scopes: [...normalizeApiKeyScopes(k.meta.scopes)] }));
  }

  createApiKey(input: unknown): ApiKeyCreated {
    if (!isRecord(input)) throw new InputError('API key details are required.');
    const name = asString(input.name).trim();
    if (!name) throw new InputError('API key name is required.');
    if (name.length > 60) throw new InputError('API key name must be 60 characters or fewer.');
    const scopes = parseApiKeyScopes(input.scopes);
    const expiresAt = parseApiKeyExpiry(input.expiresInDays);
    if (this.apiKeys.length >= 20) throw new InputError('You can keep up to 20 API keys. Remove an old key first.');
    const secret = `trm_${randomBytes(24).toString('base64url')}`;
    const meta: ApiKeyMeta = {
      id: newId('key'),
      name,
      prefix: secret.slice(0, 12),
      createdAt: new Date().toISOString(),
      scopes,
      expiresAt,
    };
    this.apiKeys.push({ meta, hash: createHash('sha256').update(secret).digest('hex') });
    this.persistApiKeys();
    return { key: secret, meta: { ...meta, scopes: [...meta.scopes] } };
  }

  deleteApiKey(id: string): boolean {
    const before = this.apiKeys.length;
    this.apiKeys = this.apiKeys.filter((k) => k.meta.id !== id);
    if (this.apiKeys.length === before) return false;
    this.persistApiKeys();
    return true;
  }

  /**
   * Check a raw key. Returns the metadata for a valid, unexpired key, marks the
   * key as expired when past expiresAt, and otherwise returns no metadata.
   */
  checkApiKey(raw: string): { meta?: ApiKeyMeta; expired: boolean } {
    const value = (raw ?? '').trim();
    if (!value.startsWith('trm_')) return { expired: false };
    const digest = createHash('sha256').update(value).digest();
    const found = this.apiKeys.find((k) => {
      const stored = Buffer.from(k.hash, 'hex');
      return stored.length === digest.length && timingSafeEqual(stored, digest);
    });
    if (!found) return { expired: false };
    const nowMs = Date.now();
    if (isExpiredApiKey(found.meta, nowMs)) return { expired: true };
    const lastMs = found.meta.lastUsedAt ? Date.parse(found.meta.lastUsedAt) : 0;
    if (!Number.isFinite(lastMs) || nowMs - lastMs > 60_000) {
      found.meta.lastUsedAt = new Date(nowMs).toISOString();
      this.persistApiKeys();
    }
    return {
      meta: { ...cleanApiKeyMeta(found.meta), scopes: [...normalizeApiKeyScopes(found.meta.scopes)] },
      expired: false,
    };
  }

  /** Return the key record for a valid, unexpired raw secret, and record its last use. */
  verifyApiKey(raw: string): ApiKeyMeta | undefined {
    return this.checkApiKey(raw).meta;
  }

  /* ------------------------------- Schedules ------------------------------ */

  getScheduleState(): Record<string, string> {
    return { ...this.scheduleState };
  }

  setScheduleState(state: Record<string, string>): void {
    this.scheduleState = { ...state };
    this.writeJson('schedules.json', { runs: this.scheduleState });
  }

  /* --------------------------- Public link limits ------------------------- */

  getPublicSubmissionCount(key: string): number {
    return this.publicCounters[key] ?? 0;
  }

  /**
   * Check and consume one accepted public submission. Returns false when the
   * cap is already reached. An unset cap accepts without growing a counter.
   */
  consumePublicSubmission(key: string, max: number | null): boolean {
    const limit = normalizeSubmissionLimit(max);
    if (limit === null) return true;
    const used = this.publicCounters[key] ?? 0;
    if (used >= limit) return false;
    this.publicCounters[key] = used + 1;
    this.persistPublicCounters();
    return true;
  }

  /* ------------------------------ Webhook log ----------------------------- */

  addWebhookLog(entry: WebhookLogEntry): WebhookLogEntry {
    const normalized = normalizeWebhookLogEntry(entry);
    if (!normalized) throw new Error('Invalid webhook log entry.');
    this.webhookLog = [
      normalized,
      ...this.webhookLog.filter((item) => item.id !== normalized.id),
    ].slice(0, WEBHOOK_LOG_LIMIT);
    this.persistWebhookLog();
    return JSON.parse(JSON.stringify(normalized)) as WebhookLogEntry;
  }

  listWebhookLog(filters: WebhookLogFilters = {}): WebhookLogEntry[] {
    return filterWebhookLog(this.webhookLog, filters).map(
      (entry) => JSON.parse(JSON.stringify(entry)) as WebhookLogEntry,
    );
  }

  getWebhookLog(id: string): WebhookLogEntry | undefined {
    const found = this.webhookLog.find((entry) => entry.id === id);
    return found ? (JSON.parse(JSON.stringify(found)) as WebhookLogEntry) : undefined;
  }

  clearWebhookLog(): void {
    this.webhookLog = [];
    this.persistWebhookLog();
  }

  /* ------------------------------ Audit log ------------------------------ */

  addAuditLog(input: AuditLogInput): AuditLogEntry {
    const normalized = normalizeAuditLogEntry({
      ...input,
      id: newAuditLogId(),
      at: new Date().toISOString(),
    });
    if (!normalized) throw new Error('Invalid audit log entry.');
    this.auditLog = [
      normalized,
      ...this.auditLog.filter((item) => item.id !== normalized.id),
    ].slice(0, AUDIT_LOG_LIMIT);
    this.persistAuditLog();
    return JSON.parse(JSON.stringify(normalized)) as AuditLogEntry;
  }

  listAuditLog(filters: AuditLogFilters = {}): AuditLogEntry[] {
    return filterAuditLog(this.auditLog, filters).map(
      (entry) => JSON.parse(JSON.stringify(entry)) as AuditLogEntry,
    );
  }
}
