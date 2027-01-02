import type {
  ApiKeyScope,
  Execution,
  FormFieldDef,
  FormFieldType,
  RunOptions,
  Workflow,
  WorkflowInput,
  WorkflowNode,
} from '../../../shared/types';
import { NODE_TYPES, newId } from '../../../shared/catalog';
import { parseWorkflowLocaleSetting } from '../../../shared/locale';
import { assertValidEmbeddedCustomDefs } from '../../../shared/custom-nodes';
import { TEMPLATES, blankWorkflow, getTemplate, instantiateTemplate } from '../../../shared/templates';
import { runWorkflow } from '../../../server/engine';
import { completeChat } from '../../../server/ai';
import { OutboundError, assertOutboundUrl, fetchOutboundText, redactUrl } from '../../../server/outbound';
import {
  MAX_MODELS_RESPONSE_BYTES,
  MODEL_DISCOVERY_TIMEOUT_MS,
  buildModelsUrl,
  discoveryProviderLabel,
  normalizeAiModelsRequest,
  parseModelList,
  type AiModelsRequest,
  type AiModelsResponse,
} from '../../../shared/ai-models';
import {
  DEFAULT_HMAC_HEADER,
  normalizeHmacHeaderName,
  verifyBasicAuth,
  verifyHmacSignature,
} from '../../../shared/webhook-auth';
import {
  PUBLIC_LIMIT_ERRORS,
  evaluatePublicLimit,
  publicLimitKey,
} from '../../../shared/public-limits';
import {
  newWebhookLogId,
  parseWebhookLogFilters,
  sanitizeWebhookBody,
  sanitizeWebhookHeaders,
  sanitizeWebhookQuery,
  webhookOutcomeForStatus,
  type WebhookOutcome,
} from '../../../shared/webhook-log';
import {
  parseAuditLogFilters,
  type AuditActor,
  type AuditLogInput,
} from '../../../shared/audit-log';
import {
  BrowserInputError,
  BrowserStore,
  memoryStorage,
  type StorageLike,
} from './store';

export const BROWSER_EDITION_VERSION = '1.10.0';
const STORAGE_KEY = 'terressamation.browser.v1';

export class BrowserRequestError extends Error {
  status: number;
  code?: string;
  /** Set for failed public triggers so the caller can find the run without seeing its error text. */
  executionId?: string;
  constructor(message: string, status = 400, code?: string, executionId?: string) {
    super(message);
    this.name = 'BrowserRequestError';
    this.status = status;
    this.code = code;
    this.executionId = executionId;
  }
}

/** Wrap global fetch so browsers keep `this` bound to the global object. */
const browserFetch: typeof fetch = (input, init) => fetch(input, init);

function normalizeHeaderMap(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers || typeof headers !== 'object') return out;
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string') out[key.toLowerCase()] = value;
  }
  return out;
}

function safeEqualText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const SENSITIVE_TRIGGER_NAME_EXACT = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-terressamation-key',
  'x-webhook-token',
  'x-terressamation-signature',
]);
const SENSITIVE_TRIGGER_NAME_PATTERN = /(auth|token|secret|api[-_]?key|cookie|session|password|passwd|passphrase|credential)/i;
const SENSITIVE_TRIGGER_SEGMENTS = new Set([
  'key',
  'keys',
  'apikey',
  'sig',
  'signature',
  'pwd',
  'passwd',
  'passphrase',
  'credential',
  'credentials',
  'creds',
  'code',
  'otp',
  'pin',
]);

/** True for header/query names that commonly carry secrets, such as key, signature, pwd, or an auth code. */
function isSensitiveTriggerName(rawName: string): boolean {
  const lower = rawName.toLowerCase();
  if (SENSITIVE_TRIGGER_NAME_EXACT.has(lower) || SENSITIVE_TRIGGER_NAME_PATTERN.test(lower)) return true;
  const spaced = rawName.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const segments = spaced.split(/[^a-z0-9]+/).filter(Boolean);
  const last = segments[segments.length - 1] ?? '';
  if (SENSITIVE_TRIGGER_SEGMENTS.has(last)) return true;
  return /(?:^|[-_])(?:access|secret|private|public|client|app|api|master|signing|encryption|license|webhook|auth)key$/.test(
    spaced,
  );
}

/** Keep query values for trigger nodes, but mask values whose names look like secrets. */
function redactTriggerQuery(query: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of query.entries()) {
    out[key] = isSensitiveTriggerName(key) ? '[redacted]' : value;
  }
  return out;
}

const FORM_FIELD_TYPES: FormFieldType[] = ['text', 'email', 'textarea', 'number', 'select', 'checkbox'];
const DEFAULT_FORM_FIELDS: FormFieldDef[] = [
  { name: 'name', label: 'Name', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'message', label: 'How can we help?', type: 'textarea', required: true },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanPath(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
}

function clampLimit(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(200, Math.max(1, Math.trunc(num)));
}

/** Map a local /api/v1 path (after /api/v1) to the scope it needs. */
function requiredV1Scope(method: string, pathname: string): ApiKeyScope {
  const upper = method.toUpperCase();
  if (upper === 'GET' || upper === 'HEAD') return 'read';
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (upper === 'POST' && (/^\/workflows\/[^/]+\/run$/.test(clean) || /^\/executions\/[^/]+\/retry$/.test(clean))) {
    return 'run';
  }
  return 'write';
}

function assertNodes(value: unknown): asserts value is Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new BrowserInputError('nodes must be an array.');
  if (value.length > 300) throw new BrowserInputError('A workflow can have at most 300 nodes.');
  for (const node of value) {
    if (!isRecord(node) || typeof node.type !== 'string' || !node.type.trim()) {
      throw new BrowserInputError('Every node needs a type.');
    }
  }
  try {
    assertValidEmbeddedCustomDefs(value);
  } catch (err) {
    throw new BrowserInputError(err instanceof Error ? err.message : 'Embedded custom API node is not valid.');
  }
}

function assertEdges(value: unknown): asserts value is Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new BrowserInputError('edges must be an array.');
  if (value.length > 600) throw new BrowserInputError('A workflow can have at most 600 connections.');
  for (const edge of value) {
    if (!isRecord(edge) || typeof edge.source !== 'string' || typeof edge.target !== 'string') {
      throw new BrowserInputError('Every edge needs a source and a target.');
    }
  }
}

function validatePatch(store: BrowserStore, raw: Record<string, unknown>): Partial<WorkflowInput> {
  const patch: Partial<WorkflowInput> = {};
  if ('name' in raw) {
    if (typeof raw.name !== 'string') throw new BrowserInputError('Workflow name must be text.');
    if (!raw.name.trim()) throw new BrowserInputError('Workflow name cannot be empty.');
    patch.name = raw.name.trim().slice(0, 120);
  }
  if ('description' in raw) {
    if (typeof raw.description !== 'string') throw new BrowserInputError('Description must be text.');
    patch.description = raw.description.slice(0, 600);
  }
  if ('nodes' in raw) {
    assertNodes(raw.nodes);
    patch.nodes = raw.nodes as unknown as WorkflowInput['nodes'];
  }
  if ('edges' in raw) {
    assertEdges(raw.edges);
    patch.edges = raw.edges as unknown as WorkflowInput['edges'];
  }
  if ('active' in raw) {
    if (typeof raw.active !== 'boolean') throw new BrowserInputError('active must be true or false.');
    patch.active = raw.active;
  }
  if ('tags' in raw) {
    if (!Array.isArray(raw.tags) || raw.tags.some((tag) => typeof tag !== 'string')) {
      throw new BrowserInputError('tags must be an array of text labels.');
    }
    patch.tags = raw.tags
      .slice(0, 12)
      .map((tag) => (tag as string).trim().slice(0, 40))
      .filter(Boolean);
  }
  if ('settings' in raw) {
    if (!isRecord(raw.settings)) throw new BrowserInputError('settings must be an object.');
    const settings: WorkflowInput['settings'] = {};
    if ('errorMode' in raw.settings) {
      if (raw.settings.errorMode !== 'stop' && raw.settings.errorMode !== 'continue') {
        throw new BrowserInputError('settings.errorMode must be "stop" or "continue".');
      }
      settings.errorMode = raw.settings.errorMode;
    }
    if ('timezone' in raw.settings) {
      if (raw.settings.timezone === null) {
        settings.timezone = '';
      } else if (typeof raw.settings.timezone === 'string') {
        settings.timezone = raw.settings.timezone.trim().slice(0, 64);
      } else {
        throw new BrowserInputError('settings.timezone must be an IANA timezone name or blank.');
      }
    }
    if ('locale' in raw.settings) {
      const parsed = parseWorkflowLocaleSetting(raw.settings.locale);
      if (!parsed.ok) throw new BrowserInputError(parsed.error);
      settings.locale = parsed.value;
    }
    if ('errorWorkflowId' in raw.settings) {
      if (typeof raw.settings.errorWorkflowId !== 'string') {
        throw new BrowserInputError('settings.errorWorkflowId must be a workflow id.');
      }
      settings.errorWorkflowId = raw.settings.errorWorkflowId.trim().slice(0, 80);
    }
    if ('timeoutMs' in raw.settings) {
      const value = raw.settings.timeoutMs;
      if (value === null || value === '' || value === 0) {
        settings.timeoutMs = 0;
      } else if (
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 1000 &&
        value <= 600000
      ) {
        settings.timeoutMs = value;
      } else {
        throw new BrowserInputError(
          'settings.timeoutMs must be a whole number of milliseconds between 1,000 and 600,000, or 0 to clear.',
        );
      }
    }
    patch.settings = settings;
  }
  if ('folderId' in raw) {
    const folderId = store.resolveFolderId(raw.folderId);
    if (folderId !== undefined) patch.folderId = folderId;
  }
  return patch;
}

function createWorkflowFromBody(store: BrowserStore, body: Record<string, unknown>): Workflow {
  if (typeof body.templateId === 'string' && body.templateId.trim()) {
    const template = getTemplate(body.templateId.trim());
    if (!template) throw new BrowserInputError(`Unknown template: ${body.templateId}`);
    const workflow = instantiateTemplate(template, newId('wf'));
    if (typeof body.name === 'string' && body.name.trim()) workflow.name = body.name.trim().slice(0, 120);
    if (typeof body.description === 'string') workflow.description = body.description.slice(0, 600);
    const folderId = store.resolveFolderId(body.folderId);
    if (folderId) workflow.folderId = folderId;
    return store.createWorkflow(workflow);
  }
  if (isRecord(body.workflow)) {
    const raw = body.workflow;
    if ('nodes' in raw) assertNodes(raw.nodes);
    if ('edges' in raw) assertEdges(raw.edges);
    const name =
      (typeof body.name === 'string' && body.name.trim()) ||
      (typeof raw.name === 'string' && raw.name.trim()) ||
      'Imported workflow';
    const description =
      typeof body.description === 'string'
        ? body.description
        : typeof raw.description === 'string'
          ? raw.description
          : '';
    const folderId = 'folderId' in body ? store.resolveFolderId(body.folderId) : store.resolveFolderId(raw.folderId);
    return store.createWorkflow({
      ...(raw as Partial<Workflow>),
      id: newId('wf'),
      name,
      description,
      active: false,
      nodes: Array.isArray(raw.nodes) ? (raw.nodes as WorkflowNode[]) : [],
      edges: Array.isArray(raw.edges) ? (raw.edges as Workflow['edges']) : [],
      tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
      settings: isRecord(raw.settings) ? raw.settings : {},
      folderId: folderId ?? null,
    });
  }
  const workflow = blankWorkflow(newId('wf'));
  if (typeof body.name === 'string' && body.name.trim()) workflow.name = body.name.trim().slice(0, 120);
  if (typeof body.description === 'string') workflow.description = body.description.slice(0, 600);
  const folderId = store.resolveFolderId(body.folderId);
  if (folderId) workflow.folderId = folderId;
  return store.createWorkflow(workflow);
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function parseFormFields(raw: unknown): FormFieldDef[] {
  let source: unknown = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      source = [];
    }
  }
  if (!Array.isArray(source)) return [];
  const fields: FormFieldDef[] = [];
  const used = new Set<string>();
  for (const entry of source.slice(0, 25)) {
    if (!isRecord(entry)) continue;
    const name = String(entry.name ?? '')
      .trim()
      .replace(/[^A-Za-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
    if (!name || used.has(name)) continue;
    used.add(name);
    const type = FORM_FIELD_TYPES.includes(entry.type as FormFieldType) ? (entry.type as FormFieldType) : 'text';
    const label = String(entry.label ?? name).trim().slice(0, 100) || name;
    const field: FormFieldDef = { name, label, type };
    if (entry.required === true) field.required = true;
    if (typeof entry.placeholder === 'string' && entry.placeholder.trim()) {
      field.placeholder = entry.placeholder.trim().slice(0, 120);
    }
    if (type === 'select') {
      const options = Array.isArray(entry.options)
        ? entry.options.map((option) => String(option).trim()).filter(Boolean).slice(0, 20)
        : typeof entry.options === 'string'
          ? entry.options.split(',').map((option) => option.trim()).filter(Boolean).slice(0, 20)
          : [];
      if (options.length === 0) options.push('Option 1', 'Option 2');
      field.options = options;
    }
    fields.push(field);
  }
  return fields;
}

function formSchemaFor(node: WorkflowNode) {
  const fields = parseFormFields(node.config.fields);
  return {
    path: cleanPath(node.config.path),
    title: String(node.config.title ?? 'Form').slice(0, 120) || 'Form',
    description: String(node.config.description ?? '').slice(0, 600),
    fields: fields.length > 0 ? fields : DEFAULT_FORM_FIELDS,
    submitLabel: String(node.config.submitLabel ?? 'Send').slice(0, 40) || 'Send',
    successMessage: String(node.config.successMessage ?? 'Thanks — your reply is in.').slice(0, 300),
  };
}

function validateSubmission(fields: FormFieldDef[], raw: Record<string, unknown>): Record<string, unknown> {
  const submission: Record<string, unknown> = {};
  for (const field of fields) {
    const value = Object.prototype.hasOwnProperty.call(raw, field.name) ? raw[field.name] : undefined;
    const type = field.type ?? 'text';
    if (type === 'checkbox') {
      const checked = value === true || value === 'true' || value === 'on' || value === 1 || value === '1' || value === 'yes';
      if (field.required && !checked) throw new BrowserInputError(`Please tick “${field.label}”.`);
      submission[field.name] = checked;
      continue;
    }
    const text = value === undefined || value === null ? '' : String(value).trim();
    if (!text) {
      if (field.required) throw new BrowserInputError(`Please fill in “${field.label}”.`);
      if (value !== undefined) submission[field.name] = '';
      continue;
    }
    if (text.length > 5000) throw new BrowserInputError(`“${field.label}” is too long (5,000 characters max).`);
    if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
      throw new BrowserInputError(`Please enter a valid email address in “${field.label}”.`);
    }
    if (type === 'number') {
      const num = Number(text);
      if (!Number.isFinite(num)) throw new BrowserInputError(`“${field.label}” must be a number.`);
      submission[field.name] = num;
      continue;
    }
    if (type === 'select' && field.options && !field.options.includes(text)) {
      throw new BrowserInputError(`Choose one of the options for “${field.label}”.`);
    }
    submission[field.name] = text;
  }
  return submission;
}

function replyFromExecution(execution: Execution): string {
  const responseBody = execution.response?.body;
  if (typeof responseBody === 'string' && responseBody.trim()) return responseBody.trim();
  if (isRecord(responseBody)) {
    for (const key of ['reply', 'text', 'answer', 'message', 'output']) {
      if (typeof responseBody[key] === 'string' && (responseBody[key] as string).trim()) {
        return (responseBody[key] as string).trim();
      }
    }
  }
  const first = execution.output[0]?.json ?? {};
  for (const key of ['reply', 'text', 'answer', 'message', 'output', 'summary', 'translation', 'post', 'brief', 'email']) {
    const value = first[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return 'The workflow finished without a text reply.';
}

function defaultStorage(): StorageLike {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = '__terressamation_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch {
    // Private mode or storage blocked: keep data in memory for this page.
  }
  return memoryStorage();
}

/**
 * In-browser replacement for the Express server routes the UI calls.
 * Everything runs in this tab: the workflow engine, Demo AI, and a local store.
 */
export class BrowserBackend {
  private store: BrowserStore;
  private seedPromise: Promise<void> | null = null;

  constructor(storage: StorageLike = defaultStorage()) {
    this.store = new BrowserStore(storage);
  }

  getStore(): BrowserStore {
    return this.store;
  }

  private audit(input: Omit<AuditLogInput, 'actor' | 'requestId'>, actor: AuditActor = 'local'): void {
    try {
      this.store.addAuditLog({ ...input, actor });
    } catch {
      // Audit logging must never break a request.
    }
  }

  private auditWorkflow(
    event: AuditLogInput['event'],
    workflow: Pick<Workflow, 'id' | 'name'>,
    detail: string,
    actor: AuditActor = 'local',
  ): void {
    this.audit(
      {
        event,
        outcome: 'success',
        targetType: 'workflow',
        targetId: workflow.id,
        targetName: workflow.name,
        detail,
      },
      actor,
    );
  }

  private auditWorkflowUpdate(
    before: Pick<Workflow, 'active' | 'id' | 'name'>,
    after: Pick<Workflow, 'active' | 'id' | 'name'>,
    patch: Partial<WorkflowInput>,
    actor: AuditActor = 'local',
  ): void {
    const changed = Object.keys(patch)
      .filter((key) => key !== 'active')
      .sort();
    if (changed.length > 0) {
      this.auditWorkflow(
        'workflow.updated',
        after,
        `Updated workflow (${changed.join(', ')}).`,
        actor,
      );
    }
    const published = patch.active === true && !before.active;
    const unpublished = patch.active === false && before.active;
    if (published) this.auditWorkflow('workflow.published', after, 'Published workflow.', actor);
    if (unpublished) this.auditWorkflow('workflow.unpublished', after, 'Unpublished workflow.', actor);
    if (changed.length === 0 && !published && !unpublished) {
      this.auditWorkflow('workflow.updated', after, 'Saved workflow.', actor);
    }
  }

  private async ensureSeeded(): Promise<void> {
    if (!this.seedPromise) this.seedPromise = this.seed();
    await this.seedPromise;
  }

  private async seed(): Promise<void> {
    if (this.store.isSeeded()) return;
    if (this.store.listWorkflows().length > 0) {
      this.store.markSeeded();
      return;
    }
    const leadTemplate = getTemplate('lead-qualifier');
    const supportTemplate = getTemplate('support-triage');
    const signalTemplate = getTemplate('daily-signal');
    if (!leadTemplate || !supportTemplate || !signalTemplate) {
      this.store.markSeeded();
      return;
    }
    const lead = instantiateTemplate(leadTemplate, newId('wf'));
    lead.name = 'AI Lead Qualifier';
    lead.active = false;
    const support = instantiateTemplate(supportTemplate, newId('wf'));
    support.name = 'Support Ticket Triage';
    support.active = true;
    const signal = instantiateTemplate(signalTemplate, newId('wf'));
    signal.name = 'Daily Signal';
    signal.active = false;

    const savedLead = this.store.createWorkflow(lead);
    const savedSupport = this.store.createWorkflow(support);
    this.store.createWorkflow(signal);

    try {
      await this.runWithStore(savedLead, { mode: 'manual' });
    } catch {
      // A failed seed run must never block the studio.
    }
    try {
      const triggerNode = savedSupport.nodes.find((node) => node.type === 'trigger.webhook');
      if (triggerNode) {
        const body = parseJsonObject(triggerNode.config.sampleBody);
        const method = String(triggerNode.config.method ?? 'POST').toUpperCase();
        await this.runWithStore(savedSupport, {
          mode: 'webhook',
          startNodeId: triggerNode.id,
          triggerData: {
            body,
            query: {},
            headers: { 'content-type': 'application/json' },
            method: method === 'ANY' ? 'POST' : method,
          },
        });
      }
    } catch {
      // Same as above.
    }
    this.store.markSeeded();
  }

  private async runWithStore(workflow: Workflow, options: RunOptions = {}): Promise<Execution> {
    const variables = options.variables ?? this.store.getVariableMap();
    const resolveWorkflow =
      options.resolveWorkflow ??
      ((key: string) => {
        const trimmed = key.trim();
        return (
          this.store.getWorkflow(trimmed) ??
          this.store
            .listWorkflows()
            .find((entry) => entry.name === trimmed || entry.name.toLowerCase() === trimmed.toLowerCase())
        );
      });

    const execution = await runWorkflow(workflow, {
      ...options,
      credentials: this.store.getCredentialSecrets(),
      variables,
      resolveWorkflow,
    });
    this.store.addExecution(execution);

    const errorWorkflowId = workflow.settings?.errorWorkflowId;
    if (
      execution.status === 'error' &&
      errorWorkflowId &&
      options.mode !== 'error' &&
      !options.skipErrorWorkflow &&
      errorWorkflowId !== workflow.id
    ) {
      const handler = this.store.getWorkflow(errorWorkflowId);
      if (handler) {
        const failedStep = execution.steps.find((step) => step.status === 'error');
        try {
          const handlerExecution = await runWorkflow(handler, {
            mode: 'error',
            credentials: this.store.getCredentialSecrets(),
            variables,
            resolveWorkflow,
            fetchImpl: options.fetchImpl,
            skipErrorWorkflow: true,
            triggerData: {
              error: execution.error ?? 'Workflow failed',
              workflowId: execution.workflowId,
              workflowName: execution.workflowName,
              executionId: execution.id,
              failedNode: failedStep?.nodeName ?? '',
              failedNodeType: failedStep?.nodeType ?? '',
              failedAt: failedStep?.finishedAt ?? execution.finishedAt,
            },
          });
          this.store.addExecution(handlerExecution);
        } catch {
          // An error handler must never hide the original failure.
        }
      }
    }
    return execution;
  }

  /** Run a schedule trigger locally (used by the browser scheduler while the site is open). */
  async runScheduled(workflowId: string, nodeId: string): Promise<Execution | null> {
    const workflow = this.store.getWorkflow(workflowId);
    if (!workflow) return null;
    const node = workflow.nodes.find((item) => item.id === nodeId && item.type === 'trigger.schedule' && !item.disabled);
    if (!node) return null;
    return this.runWithStore(workflow, { mode: 'schedule', startNodeId: nodeId });
  }

  private findActiveTrigger(
    type: string,
    publicPath: string,
  ): { workflow: Workflow; node: WorkflowNode } | undefined {
    for (const workflow of this.store.listWorkflows()) {
      if (!workflow.active) continue;
      for (const node of workflow.nodes) {
        if (node.type !== type || node.disabled) continue;
        if (cleanPath(node.config.path) === publicPath) return { workflow, node };
      }
    }
    return undefined;
  }

  async request(
    method: string,
    rawPath: string,
    rawBody: unknown = undefined,
    options?: { headers?: Record<string, string> },
  ): Promise<unknown> {
    const upper = method.toUpperCase();
    const url = new URL(rawPath, 'https://browser.terressamation.local');
    const pathname = url.pathname;
    const query = url.searchParams;
    const body: Record<string, unknown> = isRecord(rawBody) ? rawBody : {};
    const headers = normalizeHeaderMap(options?.headers);

    if (pathname === '/api/health') {
      return { ok: true, service: 'terressamation', version: BROWSER_EDITION_VERSION, time: new Date().toISOString() };
    }
    if (pathname === '/api/session') {
      return { locked: false, unlocked: true };
    }
    if (!pathname.startsWith('/api/')) throw new BrowserRequestError('Not found.', 404);
    if (rawBody !== undefined && rawBody !== null && !isRecord(rawBody)) {
      throw new BrowserRequestError('Request body must be a JSON object.', 400);
    }

    await this.ensureSeeded();

    try {
      const rawBodyText = rawBody !== undefined && rawBody !== null ? JSON.stringify(rawBody) : '';
      return await this.route(upper, pathname, query, body, headers, rawBodyText);
    } catch (err) {
      if (err instanceof BrowserRequestError) throw err;
      if (err instanceof BrowserInputError) throw new BrowserRequestError(err.message, 400);
      throw new BrowserRequestError(err instanceof Error ? err.message : String(err), 500);
    }
  }

  private async route(
    method: string,
    pathname: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
    headers: Record<string, string>,
    rawBodyText = '',
  ): Promise<unknown> {
    const segments = pathname
      .split('/')
      .filter(Boolean)
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      });
    // segments[0] is "api".
    const [, area, ...rest] = segments;

    if (area === 'workflows') return this.workflowRoutes(method, rest, body);
    if (area === 'folders') return this.folderRoutes(method, rest, body);
    if (area === 'custom-nodes') return this.customNodeRoutes(method, rest, body);
    if (area === 'executions') return this.executionRoutes(method, rest, query, body);
    if (area === 'retention') return this.retentionRoutes(method, rest, body);
    if (area === 'variables') return this.variableRoutes(method, rest, body);
    if (area === 'credentials') return this.credentialRoutes(method, rest, body);
    if (area === 'ai') return this.aiRoutes(method, rest, body);
    if (area === 'api-keys') return this.apiKeyRoutes(method, rest, body);
    if (area === 'audit-log') return this.auditLogRoutes(method, rest, query);
    if (area === 'webhook-log') return this.webhookLogRoutes(method, rest, query);
    if (area === 'v1') return this.v1Routes(method, rest, query, body, headers);
    if (area === 'webhooks') return this.webhookRoutes(method, rest.join('/'), query, body, headers, rawBodyText);
    if (area === 'forms' && rest.length === 1) return this.formRoutes(method, rest[0], query, body);
    if (area === 'chat' && rest.length === 1) return this.chatRoutes(method, rest[0], body);
    throw new BrowserRequestError('Not found.', 404);
  }

  private credentialRoutes(method: string, rest: string[], body: Record<string, unknown>): unknown {
    if (rest.length === 0) {
      if (method === 'GET') return { credentials: this.store.listCredentials() };
      if (method === 'POST') {
        const credential = this.store.addCredential(body);
        this.audit({
          event: 'connection.created',
          outcome: 'success',
          targetType: 'connection',
          targetId: credential.id,
          targetName: credential.name,
          detail: `Saved ${credential.type} connection.`,
        });
        return { credential };
      }
    }
    if (rest.length === 1 && method === 'DELETE') {
      const existing = this.store.listCredentials().find((item) => item.id === rest[0]);
      if (!this.store.deleteCredential(rest[0])) throw new BrowserRequestError('Connection not found.', 404);
      if (existing) {
        this.audit({
          event: 'connection.deleted',
          outcome: 'success',
          targetType: 'connection',
          targetId: existing.id,
          targetName: existing.name,
          detail: 'Deleted connection.',
        });
      }
      return { ok: true };
    }
    if (rest.length === 2 && rest[1] === 'test' && method === 'POST') return this.testCredential(rest[0], body);
    throw new BrowserRequestError('Not found.', 404);
  }

  private aiRoutes(method: string, rest: string[], body: Record<string, unknown>): Promise<unknown> {
    if (rest.length === 1 && rest[0] === 'models' && method === 'POST') return this.discoverModels(body);
    throw new BrowserRequestError('Not found.', 404);
  }

  private async discoverModels(body: Record<string, unknown>): Promise<AiModelsResponse> {
    let input: AiModelsRequest;
    try {
      input = normalizeAiModelsRequest(body);
    } catch (error) {
      throw new BrowserRequestError(error instanceof Error ? error.message : String(error), 400);
    }
    const provider = input.provider;
    const label = discoveryProviderLabel(provider);
    let baseInput: string | undefined;
    let apiKey: string | undefined;

    if (provider === 'ollama' || provider === 'openai') {
      if (input.credentialId) {
        const secret = this.store.getCredentialSecret(input.credentialId);
        if (!secret) {
          throw new BrowserRequestError(
            'Connection not found. Pick a saved connection in the node settings, or add one under Connections.',
            400,
          );
        }
        const expected = provider === 'ollama' ? 'ai-ollama' : 'ai-openai';
        if (secret.type !== expected) {
          throw new BrowserRequestError(
            `Connection "${secret.name}" is not ${provider === 'ollama' ? 'an Ollama' : 'an OpenAI-compatible'} connection.`,
            400,
          );
        }
        baseInput = secret.data.baseUrl;
        if (provider === 'openai') apiKey = secret.data.apiKey;
      }
      if (provider === 'openai' && !apiKey) {
        throw new BrowserRequestError(
          'This OpenAI-compatible provider needs an API key. Add one under Connections.',
          400,
        );
      }
    }

    let url: string;
    try {
      url = buildModelsUrl(provider, baseInput);
      assertOutboundUrl(url);
    } catch (error) {
      throw new BrowserRequestError(error instanceof Error ? error.message : String(error), 400);
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    let result;
    try {
      result = await fetchOutboundText(
        browserFetch,
        url,
        { method: 'GET', headers },
        {
          timeoutMs: MODEL_DISCOVERY_TIMEOUT_MS,
          timeoutMessage: `${label} model list timed out after 8s. Check the provider and try again.`,
          maxBytes: MAX_MODELS_RESPONSE_BYTES,
        },
      );
    } catch (error) {
      if (error instanceof OutboundError) {
        if (error.kind === 'timeout') throw new BrowserRequestError(error.message, 502);
        if (error.kind === 'network' && /^Blocked outbound request/.test(error.message)) {
          throw new BrowserRequestError(error.message, 400);
        }
        if (error.kind === 'too_large') {
          throw new BrowserRequestError('The provider returned a model list that is too large.', 502);
        }
        if (error.kind === 'redirect') {
          throw new BrowserRequestError('The provider redirected the model list request. Check the base URL.', 502);
        }
      }
      throw new BrowserRequestError(
        `Cannot reach ${label} from this browser at ${redactUrl(url)}. Check that the provider is running, the base URL is right, and CORS allows this site.`,
        502,
      );
    }

    if (!result.ok) {
      let message: string;
      if (result.status === 401 || result.status === 403) {
        message =
          provider === 'ollama'
            ? 'Ollama rejected the request. Check the connection.'
            : 'The provider rejected the API key. Check the connection under Connections.';
      } else if (result.status === 404) {
        message = `No model list was found at ${redactUrl(url)}. Check the base URL.`;
      } else if (result.status === 429) {
        message = 'The provider is rate-limiting requests. Wait a moment and try again.';
      } else {
        message = `The provider returned HTTP ${result.status} while listing models.`;
      }
      throw new BrowserRequestError(message, 502);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(result.text);
    } catch {
      throw new BrowserRequestError('The provider returned an unexpected response while listing models.', 502);
    }
    return { models: parseModelList(provider, payload), provider, source: provider };
  }

  private async testCredential(id: string, body: Record<string, unknown>): Promise<unknown> {
    const secret = this.store.getCredentialSecret(id);
    if (!secret) throw new BrowserRequestError('Connection not found.', 404);
    if (secret.type === 'http') {
      return { ok: true, message: 'Saved. Headers are attached when a workflow runs.' };
    }
    const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
    try {
      const result = await completeChat({
        provider: secret.type === 'ai-ollama' ? 'ollama' : 'openai',
        credential: secret.data,
        model,
        temperature: 0,
        messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
        fetchImpl: browserFetch,
      });
      const reply = result.text.trim().slice(0, 80) || 'ready';
      return { ok: true, message: `Connected. Model replied: ${reply}` };
    } catch (error) {
      return { ok: false, message: (error instanceof Error ? error.message : String(error)).slice(0, 300) };
    }
  }

  private apiKeyRoutes(method: string, rest: string[], body: Record<string, unknown>): unknown {
    if (rest.length === 0) {
      if (method === 'GET') return { keys: this.store.listApiKeys() };
      if (method === 'POST') {
        const created = this.store.createApiKey(body);
        const meta = created.meta;
        this.audit({
          event: 'apikey.created',
          outcome: 'success',
          targetType: 'apikey',
          targetId: meta.id,
          targetName: meta.name,
          detail: `Created API key with scopes: ${meta.scopes.join(', ')}; ${meta.expiresAt ? `expires ${meta.expiresAt}.` : 'never expires.'}`,
        });
        return created;
      }
    }
    if (rest.length === 1 && method === 'DELETE') {
      const existing = this.store.listApiKeys().find((item) => item.id === rest[0]);
      if (!this.store.deleteApiKey(rest[0])) throw new BrowserRequestError('API key not found.', 404);
      if (existing) {
        this.audit({
          event: 'apikey.revoked',
          outcome: 'success',
          targetType: 'apikey',
          targetId: existing.id,
          targetName: existing.name,
          detail: 'Revoked API key.',
        });
      }
      return { ok: true };
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  private folderRoutes(method: string, rest: string[], body: Record<string, unknown>): unknown {
    if (rest.length === 0) {
      if (method === 'GET') return { folders: this.store.listFolders() };
      if (method === 'POST') return { folder: this.store.createFolder(body) };
    }
    if (rest.length === 1) {
      if (method === 'PATCH' || method === 'PUT') {
        const folder = this.store.renameFolder(rest[0], body);
        if (!folder) throw new BrowserRequestError('Folder not found.', 404);
        return { folder };
      }
      if (method === 'DELETE') {
        if (!this.store.deleteFolder(rest[0])) throw new BrowserRequestError('Folder not found.', 404);
        return { ok: true };
      }
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  private customNodeRoutes(method: string, rest: string[], body: Record<string, unknown>): unknown {
    if (rest.length === 0) {
      if (method === 'GET') return { nodes: this.store.listCustomNodes() };
      if (method === 'POST') return { node: this.store.createCustomNode(body) };
    }
    if (rest.length === 1) {
      if (method === 'PUT' || method === 'PATCH') {
        const node = this.store.updateCustomNode(rest[0], body);
        if (!node) throw new BrowserRequestError('Custom node not found.', 404);
        return { node };
      }
      if (method === 'DELETE') {
        if (!this.store.deleteCustomNode(rest[0])) throw new BrowserRequestError('Custom node not found.', 404);
        return { ok: true };
      }
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  private async workflowRoutes(
    method: string,
    rest: string[],
    body: Record<string, unknown>,
  ): Promise<unknown> {
    if (rest.length === 0) {
      if (method === 'GET') return { workflows: this.store.listWorkflows() };
      if (method === 'POST') {
        const workflow = createWorkflowFromBody(this.store, body);
        this.auditWorkflow('workflow.created', workflow, 'Created workflow.');
        return { workflow };
      }
    }
    const [id, action] = rest;

    if (rest.length === 1) {
      if (method === 'GET') {
        const workflow = this.store.getWorkflow(id);
        if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);
        return { workflow };
      }
      if (method === 'PUT') {
        const existing = this.store.getWorkflow(id);
        if (!existing) throw new BrowserRequestError('Workflow not found.', 404);
        const patch = validatePatch(this.store, body);
        const workflow = this.store.saveWorkflow(id, patch);
        if (workflow) this.auditWorkflowUpdate(existing, workflow, patch);
        return { workflow };
      }
      if (method === 'DELETE') {
        const existing = this.store.getWorkflow(id);
        if (!this.store.deleteWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
        if (existing) this.auditWorkflow('workflow.deleted', existing, 'Deleted workflow.');
        return { ok: true };
      }
    }

    if (rest.length === 2 && action === 'duplicate' && method === 'POST') {
      const original = this.store.getWorkflow(id);
      const workflow = this.store.duplicateWorkflow(id);
      if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);
      this.auditWorkflow(
        'workflow.duplicated',
        workflow,
        original ? `Duplicated from "${original.name}".` : 'Duplicated workflow.',
      );
      return { workflow };
    }

    if (rest.length === 2 && action === 'versions' && method === 'GET') {
      if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
      return { versions: this.store.listVersions(id) };
    }

    if (rest.length === 3 && action === 'versions' && method === 'GET') {
      if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
      const version = this.store.getVersion(id, rest[2]);
      if (!version) throw new BrowserRequestError('Version not found.', 404);
      return { version };
    }

    if (rest.length === 4 && action === 'versions' && rest[3] === 'restore' && method === 'POST') {
      if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
      const workflow = this.store.restoreVersion(id, rest[2]);
      if (!workflow) throw new BrowserRequestError('Version not found.', 404);
      this.auditWorkflow('workflow.restored', workflow, `Restored version ${rest[2]}.`);
      return { workflow };
    }

    if (rest.length === 2 && action === 'run' && method === 'POST') {
      const workflow = this.store.getWorkflow(id);
      if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);
      if (body.triggerData !== undefined && !isRecord(body.triggerData)) {
        throw new BrowserInputError('triggerData must be a JSON object.');
      }
      const startNodeId =
        typeof body.startNodeId === 'string' && body.startNodeId.trim()
          ? body.startNodeId.trim()
          : typeof body.triggerNodeId === 'string' && body.triggerNodeId.trim()
            ? body.triggerNodeId.trim()
            : undefined;
      if (startNodeId && !workflow.nodes.some((node) => node.id === startNodeId)) {
        throw new BrowserInputError(`Start node "${startNodeId}" is not in this workflow.`);
      }
      const execution = await this.runWithStore(workflow, {
        mode: 'manual',
        triggerData: body.triggerData as Record<string, unknown> | undefined,
        startNodeId,
      });
      return { execution };
    }

    if (rest.length === 2 && action === 'executions') {
      if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
      if (method === 'GET') {
        return { executions: this.store.listExecutions({ workflowId: id, limit: 25 }) };
      }
      if (method === 'DELETE') {
        this.store.clearExecutions(id);
        return { ok: true };
      }
    }

    throw new BrowserRequestError('Not found.', 404);
  }

  private async executionRoutes(
    method: string,
    rest: string[],
    query: URLSearchParams,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    if (rest.length === 0 && method === 'GET') {
      const status = query.get('status') ?? undefined;
      const mode = query.get('mode') ?? undefined;
      const workflowId = query.get('workflowId') ?? undefined;
      const q = (query.get('q') ?? '').slice(0, 200) || undefined;
      return {
        executions: this.store.listExecutions({
          status: status === 'success' || status === 'error' ? status : undefined,
          mode,
          workflowId,
          q,
          limit: clampLimit(query.get('limit'), 50),
        }),
      };
    }
    if (rest.length === 1 && method === 'GET') {
      const execution = this.store.getExecution(rest[0]);
      if (!execution) throw new BrowserRequestError('Execution not found.', 404);
      return { execution };
    }
    if (rest.length === 2 && rest[1] === 'retry' && method === 'POST') {
      const original = this.store.getExecution(rest[0]);
      if (!original) throw new BrowserRequestError('Execution not found.', 404);
      const workflow = this.store.getWorkflow(original.workflowId);
      if (!workflow) throw new BrowserRequestError('The workflow for this run no longer exists.', 404);
      const startNodeId =
        original.triggerNodeId && workflow.nodes.some((node) => node.id === original.triggerNodeId)
          ? original.triggerNodeId
          : undefined;
      const execution = await this.runWithStore(workflow, {
        mode: original.mode === 'error' ? 'manual' : original.mode,
        triggerData: original.input,
        startNodeId,
      });
      execution.retriedFrom = original.id;
      this.store.addExecution(execution);
      return { execution };
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  private retentionRoutes(method: string, rest: string[], body: Record<string, unknown>): unknown {
    if (rest.length !== 0) throw new BrowserRequestError('Not found.', 404);
    if (method === 'GET') return { retention: this.store.getRetention() };
    if (method === 'PUT') {
      const result = this.store.saveRetention(body);
      this.audit({
        event: 'settings.updated',
        outcome: 'success',
        targetType: 'settings',
        targetName: 'Retention',
        detail: `Updated retention settings; removed ${result.removed} runs.`,
      });
      return result;
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  private variableRoutes(method: string, rest: string[], body: Record<string, unknown>): unknown {
    if (rest.length === 0) {
      if (method === 'GET') return { variables: this.store.listVariables() };
      if (method === 'POST') {
        const variable = this.store.saveVariable(body);
        this.audit({
          event: 'variable.created',
          outcome: 'success',
          targetType: 'variable',
          targetId: variable.id,
          targetName: variable.name,
          detail: 'Created variable.',
        });
        return { variable };
      }
    }
    if (rest.length === 1) {
      if (method === 'PUT') {
        const existing = this.store.listVariables().find((item) => item.id === rest[0]);
        const variable = this.store.updateVariable(rest[0], body);
        if (!variable) throw new BrowserRequestError('Variable not found.', 404);
        this.audit({
          event: 'variable.updated',
          outcome: 'success',
          targetType: 'variable',
          targetId: variable.id,
          targetName: variable.name,
          detail:
            existing && existing.name !== variable.name
              ? `Renamed variable from "${existing.name}".`
              : 'Updated variable.',
        });
        return { variable };
      }
      if (method === 'DELETE') {
        const existing = this.store.listVariables().find((item) => item.id === rest[0]);
        if (!this.store.deleteVariable(rest[0])) throw new BrowserRequestError('Variable not found.', 404);
        if (existing) {
          this.audit({
            event: 'variable.deleted',
            outcome: 'success',
            targetType: 'variable',
            targetId: existing.id,
            targetName: existing.name,
            detail: 'Deleted variable.',
          });
        }
        return { ok: true };
      }
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  private async formRoutes(
    method: string,
    rawPath: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    const found = this.findActiveTrigger('trigger.form', cleanPath(rawPath));
    if (method === 'GET') {
      if (!found) {
        throw new BrowserRequestError(
          'This form is not open. Check the link or ask the owner to publish the workflow.',
          404,
        );
      }
      const publicKey = publicLimitKey(found.workflow.id, found.node.id);
      const gate = evaluatePublicLimit({
        config: found.node.config,
        now: Date.now(),
        used: this.store.getPublicSubmissionCount(publicKey),
      });
      if (!gate.allowed) throw new BrowserRequestError(gate.error, gate.status);
      return { form: { ...formSchemaFor(found.node), workflowName: found.workflow.name } };
    }
    if (method === 'POST') {
      if (!found) {
        throw new BrowserRequestError(
          'This form is not open. Check the link or ask the owner to publish the workflow.',
          404,
        );
      }
      const publicKey = publicLimitKey(found.workflow.id, found.node.id);
      const gate = evaluatePublicLimit({
        config: found.node.config,
        now: Date.now(),
        used: this.store.getPublicSubmissionCount(publicKey),
      });
      if (!gate.allowed) throw new BrowserRequestError(gate.error, gate.status);
      const schema = formSchemaFor(found.node);
      const submission = validateSubmission(schema.fields, body);
      if (
        gate.maxSubmissions !== null &&
        !this.store.consumePublicSubmission(publicKey, gate.maxSubmissions)
      ) {
        throw new BrowserRequestError(PUBLIC_LIMIT_ERRORS.limitReached, 429);
      }
      const execution = await this.runWithStore(found.workflow, {
        mode: 'form',
        startNodeId: found.node.id,
        triggerData: {
          body: submission,
          query: redactTriggerQuery(query),
          headers: {},
          method: 'POST',
        },
      });
      if (execution.status === 'error') {
        // Keep the full error in the studio run record; public callers only see a generic message.
        throw new BrowserRequestError('The form could not be processed.', 500, undefined, execution.id);
      }
      if (execution.response) {
        const responseBody = execution.response.body;
        if (isRecord(responseBody)) {
          return { ok: true, executionId: execution.id, ...responseBody };
        }
        return {
          ok: true,
          executionId: execution.id,
          message: typeof responseBody === 'string' ? responseBody : '',
          data: responseBody,
        };
      }
      return { ok: true, executionId: execution.id, message: schema.successMessage };
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  private async chatRoutes(
    method: string,
    rawPath: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    const found = this.findActiveTrigger('trigger.chat', cleanPath(rawPath));
    if (method === 'GET') {
      if (!found) {
        throw new BrowserRequestError(
          'This chat is not open. Check the link or ask the owner to publish the workflow.',
          404,
        );
      }
      const publicKey = publicLimitKey(found.workflow.id, found.node.id);
      const gate = evaluatePublicLimit({
        config: found.node.config,
        now: Date.now(),
        used: this.store.getPublicSubmissionCount(publicKey),
      });
      if (!gate.allowed) throw new BrowserRequestError(gate.error, gate.status);
      const c = found.node.config;
      return {
        chat: {
          path: cleanPath(c.path),
          title: String(c.title ?? 'Chat').slice(0, 120) || 'Chat',
          greeting: String(c.greeting ?? '').slice(0, 600),
          placeholder: String(c.placeholder ?? 'Type a message…').slice(0, 120),
          workflowName: found.workflow.name,
        },
      };
    }
    if (method === 'POST') {
      if (!found) {
        throw new BrowserRequestError(
          'This chat is not open. Check the link or ask the owner to publish the workflow.',
          404,
        );
      }
      const publicKey = publicLimitKey(found.workflow.id, found.node.id);
      const gate = evaluatePublicLimit({
        config: found.node.config,
        now: Date.now(),
        used: this.store.getPublicSubmissionCount(publicKey),
      });
      if (!gate.allowed) throw new BrowserRequestError(gate.error, gate.status);
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) throw new BrowserInputError('Write a message first.');
      if (message.length > 4000) throw new BrowserInputError('Messages must be 4,000 characters or fewer.');
      if (
        gate.maxSubmissions !== null &&
        !this.store.consumePublicSubmission(publicKey, gate.maxSubmissions)
      ) {
        throw new BrowserRequestError(PUBLIC_LIMIT_ERRORS.limitReached, 429);
      }
      const sessionId =
        typeof body.sessionId === 'string' && body.sessionId.trim()
          ? body.sessionId.trim().slice(0, 80)
          : newId('chat');
      const history = Array.isArray(body.history)
        ? body.history
            .filter((entry): entry is Record<string, unknown> => isRecord(entry))
            .slice(-20)
            .map((entry) => ({
              role: entry.role === 'assistant' ? 'assistant' : 'user',
              content: String(entry.content ?? '').slice(0, 2000),
            }))
        : [];
      const execution = await this.runWithStore(found.workflow, {
        mode: 'chat',
        startNodeId: found.node.id,
        triggerData: { message, sessionId, history },
      });
      if (execution.status === 'error') {
        // Keep the full error in the studio run record; public callers only see a generic message.
        throw new BrowserRequestError('The chat workflow failed.', 500, undefined, execution.id);
      }
      return { ok: true, reply: replyFromExecution(execution), sessionId, executionId: execution.id };
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  /** Local webhook simulation. Nothing leaves this browser; external callers need the server edition. */
  private async webhookRoutes(
    method: string,
    rawPath: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
    headers: Record<string, string>,
    rawBodyText: string,
  ): Promise<unknown> {
    const upperMethod = method.toUpperCase();
    const id = cleanPath(rawPath);
    const safeQuery = sanitizeWebhookQuery(query);
    const safeBody = sanitizeWebhookBody(body);
    const sensitiveHeaders: string[] = [];
    let logged = false;
    let matched:
      | { workflowId: string; workflowName: string; nodeId: string; nodeName: string }
      | undefined;
    const logAttempt = (status: number, outcome: WebhookOutcome, executionId?: string) => {
      if (logged) return;
      logged = true;
      try {
        this.store.addWebhookLog({
          id: newWebhookLogId(),
          at: new Date().toISOString(),
          method: upperMethod,
          path: id,
          status,
          outcome,
          workflowId: matched?.workflowId,
          workflowName: matched?.workflowName,
          nodeId: matched?.nodeId,
          nodeName: matched?.nodeName,
          ...(executionId ? { executionId } : {}),
          headers: sanitizeWebhookHeaders(headers, sensitiveHeaders),
          ...(safeBody === undefined ? {} : { body: safeBody }),
          query: safeQuery,
        });
      } catch {
        // Logging must never change the webhook response.
      }
    };
    try {
      if (!id) throw new BrowserRequestError('Add a webhook path, for example /api/webhooks/my-flow.', 400);
      const candidates: {
        workflowId: string;
        workflowName: string;
        nodeId: string;
        nodeName: string;
        method: string;
      auth: string;
      authHeader: string;
      authToken: string;
      basicUsername: string;
      basicPassword: string;
      hmacSecret: string;
      hmacHeader: string;
      expiresAt: unknown;
      revoked: unknown;
      maxSubmissions: unknown;
    }[] = [];
    for (const workflow of this.store.listWorkflows()) {
      if (!workflow.active) continue;
      for (const node of workflow.nodes) {
        if (node.type !== 'trigger.webhook' || node.disabled) continue;
        if (cleanPath(node.config.path) !== id) continue;
        candidates.push({
          workflowId: workflow.id,
          workflowName: workflow.name,
          nodeId: node.id,
          nodeName: node.name,
          method: String(node.config.method ?? 'POST').toUpperCase(),
          auth: String(node.config.auth ?? 'none'),
          authHeader: String(node.config.authHeader ?? 'X-Webhook-Token'),
          authToken: String(node.config.authToken ?? ''),
          basicUsername: String(node.config.basicUsername ?? ''),
          basicPassword: String(node.config.basicPassword ?? ''),
          hmacSecret: String(node.config.hmacSecret ?? ''),
          hmacHeader: String(node.config.hmacHeader ?? DEFAULT_HMAC_HEADER),
          expiresAt: node.config.expiresAt,
          revoked: node.config.revoked,
          maxSubmissions: node.config.maxSubmissions,
        });
      }
    }
    if (candidates.length === 0) {
      throw new BrowserRequestError(
        `No active workflow is listening at /api/webhooks/${id}. Publish a workflow with a Webhook Trigger for this path.`,
        404,
      );
    }
    const match = candidates.find((candidate) => candidate.method === 'ANY' || candidate.method === method);
    const expiryCandidate = match ?? candidates[0];
    matched = {
      workflowId: expiryCandidate.workflowId,
      workflowName: expiryCandidate.workflowName,
      nodeId: expiryCandidate.nodeId,
      nodeName: expiryCandidate.nodeName,
    };
    // Redact the configured auth headers even when the request fails the method,
    // revocation, or expiry check, so secrets never reach the webhook log.
    const sensitiveSource = match ?? expiryCandidate;
    sensitiveHeaders.push(sensitiveSource.authHeader, normalizeHmacHeaderName(sensitiveSource.hmacHeader));
    const expiryGate = evaluatePublicLimit({
      config: { expiresAt: expiryCandidate.expiresAt, revoked: expiryCandidate.revoked },
      now: Date.now(),
      used: 0,
    });
    if (!expiryGate.allowed) {
      logAttempt(expiryGate.status, expiryGate.error === PUBLIC_LIMIT_ERRORS.revoked ? 'revoked' : 'expired');
      throw new BrowserRequestError(expiryGate.error, expiryGate.status);
    }
    if (!match) {
      throw new BrowserRequestError(
        `This webhook expects ${[...new Set(candidates.map((candidate) => candidate.method))].join(' or ')}, not ${method}.`,
        405,
      );
    }
    const headerName = (match.authHeader || 'X-Webhook-Token').toLowerCase();
    const hmacHeaderName = normalizeHmacHeaderName(match.hmacHeader).toLowerCase();
    if (match.auth === 'header') {
      const supplied = headers[headerName] ?? '';
      if (!match.authToken || !safeEqualText(supplied, match.authToken)) {
        throw new BrowserRequestError(
          match.authToken
            ? `Webhook auth failed. Send the shared secret in the ${match.authHeader || 'X-Webhook-Token'} header.`
            : 'This webhook requires a secret token, but none is configured in the workflow.',
          401,
        );
      }
    } else if (match.auth === 'basic') {
      if (!match.basicUsername || !match.basicPassword) {
        throw new BrowserRequestError(
          'This webhook requires Basic auth, but no username and password are configured in the workflow.',
          401,
        );
      }
      const verified = await verifyBasicAuth({
        username: match.basicUsername,
        password: match.basicPassword,
        headerValue: headers.authorization ?? '',
      });
      if (!verified.ok) throw new BrowserRequestError('Webhook authentication failed.', 401);
    } else if (match.auth === 'hmac') {
      if (!match.hmacSecret) {
        throw new BrowserRequestError(
          'This webhook requires an HMAC signature, but no secret is configured in the workflow.',
          401,
        );
      }
      // The local tester sends a JSON object; sign the same compact JSON the backend receives.
      const rawBody = rawBodyText;
      const verified = await verifyHmacSignature({
        secret: match.hmacSecret,
        rawBody,
        headerValue: headers[hmacHeaderName] ?? '',
      });
      if (!verified.ok) throw new BrowserRequestError('Webhook signature verification failed.', 401);
    }
    const publicKey = publicLimitKey(match.workflowId, match.nodeId);
    const limitGate = evaluatePublicLimit({
      config: { maxSubmissions: match.maxSubmissions },
      now: Date.now(),
      used: this.store.getPublicSubmissionCount(publicKey),
    });
    if (!limitGate.allowed) throw new BrowserRequestError(limitGate.error, limitGate.status);
    if (
      limitGate.maxSubmissions !== null &&
      !this.store.consumePublicSubmission(publicKey, limitGate.maxSubmissions)
    ) {
      throw new BrowserRequestError(PUBLIC_LIMIT_ERRORS.limitReached, 429);
    }
    const workflow = this.store.getWorkflow(match.workflowId);
    if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);

    const redactedNames = new Set([
      'authorization',
      'cookie',
      'x-api-key',
      'x-webhook-token',
      'x-terressamation-signature',
      headerName,
      hmacHeaderName,
    ]);
    const safeHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(headers)) {
      safeHeaders[key] = redactedNames.has(key) ? '[redacted]' : value;
    }

    const execution = await this.runWithStore(workflow, {
      mode: 'webhook',
      startNodeId: match.nodeId,
      triggerData: {
        body,
        query: redactTriggerQuery(query),
        headers: safeHeaders,
        method,
      },
    });
    if (execution.response) {
      logAttempt(
        execution.response.status,
        execution.status === 'success' ? 'accepted' : 'failed',
        execution.id,
      );
      return {
        ok: execution.status === 'success',
        status: execution.response.status,
        body: execution.response.body,
        executionId: execution.id,
      };
    }
    if (execution.status === 'error') {
      // Keep the full error in the studio run record; public callers only see a generic message.
      logAttempt(500, 'failed', execution.id);
      throw new BrowserRequestError('The webhook workflow failed.', 500, undefined, execution.id);
    }
    logAttempt(200, 'accepted', execution.id);
    return { ok: true, executionId: execution.id, message: 'Webhook accepted and workflow finished.' };
    } catch (err) {
      if (!logged) {
        const status = err instanceof BrowserRequestError ? err.status : 500;
        const executionId = err instanceof BrowserRequestError ? err.executionId : undefined;
        logAttempt(status, webhookOutcomeForStatus(status), executionId);
      }
      throw err;
    }
  }

  /** Studio webhook request log: list, clear, and one-click replay. */
  private auditLogRoutes(method: string, rest: string[], query: URLSearchParams): unknown {
    if (rest.length !== 0 || method !== 'GET') throw new BrowserRequestError('Not found.', 404);
    const parsed = parseAuditLogFilters({
      event: query.get('event') ?? undefined,
      outcome: query.get('outcome') ?? undefined,
      limit: query.get('limit') ?? undefined,
    });
    if ('error' in parsed) throw new BrowserRequestError(parsed.error, 400);
    return { entries: this.store.listAuditLog(parsed.filters) };
  }

  private async webhookLogRoutes(
    method: string,
    rest: string[],
    query: URLSearchParams,
  ): Promise<unknown> {
    if (rest.length === 0) {
      if (method === 'GET') {
        const parsed = parseWebhookLogFilters({
          path: query.get('path') ?? undefined,
          outcome: query.get('outcome') ?? undefined,
          limit: query.get('limit') ?? undefined,
        });
        if ('error' in parsed) throw new BrowserRequestError(parsed.error, 400);
        return { entries: this.store.listWebhookLog(parsed.filters) };
      }
      if (method === 'DELETE') {
        this.store.clearWebhookLog();
        return { ok: true };
      }
    }
    if (rest.length === 2 && rest[1] === 'replay' && method === 'POST') {
      const original = this.store.getWebhookLog(rest[0]);
      if (!original) throw new BrowserRequestError('Webhook log entry not found.', 404);
      const token = cleanPath(original.path);
      const verb = original.method.toUpperCase();
      const candidates: { workflow: Workflow; node: WorkflowNode; method: string }[] = [];
      for (const workflow of this.store.listWorkflows()) {
        if (!workflow.active) continue;
        for (const node of workflow.nodes) {
          if (node.type !== 'trigger.webhook' || node.disabled) continue;
          if (cleanPath(node.config.path) !== token) continue;
          candidates.push({ workflow, node, method: String(node.config.method ?? 'POST').toUpperCase() });
        }
      }
      if (!token || candidates.length === 0) {
        throw new BrowserRequestError(
          `No active workflow is listening at /api/webhooks/${token}. Publish a workflow with a Webhook Trigger for this path.`,
          404,
        );
      }
      const match = candidates.find((candidate) => candidate.method === 'ANY' || candidate.method === verb);
      if (!match) {
        throw new BrowserRequestError(
          `This webhook expects ${[...new Set(candidates.map((candidate) => candidate.method))].join(' or ')}, not ${verb}.`,
          405,
        );
      }
      const execution = await this.runWithStore(match.workflow, {
        mode: 'webhook',
        startNodeId: match.node.id,
        triggerData: {
          body: original.body ?? {},
          query: original.query ?? {},
          headers: original.headers,
          method: verb,
        },
      });
      const ok = execution.status === 'success';
      const entry = this.store.addWebhookLog({
        id: newWebhookLogId(),
        at: new Date().toISOString(),
        method: verb,
        path: token,
        status: ok ? 200 : 500,
        outcome: ok ? 'accepted' : 'failed',
        workflowId: match.workflow.id,
        workflowName: match.workflow.name,
        nodeId: match.node.id,
        nodeName: match.node.name,
        executionId: execution.id,
        headers: original.headers,
        ...(original.body !== undefined ? { body: original.body } : {}),
        ...(original.query !== undefined ? { query: original.query } : {}),
        replayedFrom: original.id,
      });
      return { entry, execution };
    }
    throw new BrowserRequestError('Not found.', 404);
  }

  /** Local REST API v1 for the browser demo. Keys and workflows stay in this browser. */
  private async v1Routes(
    method: string,
    rest: string[],
    query: URLSearchParams,
    body: Record<string, unknown>,
    headers: Record<string, string>,
  ): Promise<unknown> {
    const authorization = headers.authorization ?? '';
    const bearer = /^Bearer\s+/i.test(authorization) ? authorization.replace(/^Bearer\s+/i, '').trim() : '';
    const rawKey = bearer || headers['x-api-key'] || '';
    const auth = this.store.checkApiKey(rawKey);
    if (!auth.meta) {
      this.audit(
        {
          event: 'auth.failed',
          outcome: 'failure',
          targetType: 'api',
          targetName: `${method} /api/v1/${rest.join('/')}`.slice(0, 100),
          detail: auth.expired ? 'API key has expired.' : 'Missing or invalid API key.',
        },
        'api_key',
      );
      if (auth.expired) throw new BrowserRequestError('This API key has expired.', 401);
      throw new BrowserRequestError('Missing or invalid API key. Create a key under Developers.', 401);
    }
    const keyMeta = auth.meta;
    const scope = requiredV1Scope(method, `/${rest.join('/')}`);
    if (!keyMeta.scopes.includes(scope)) {
      this.audit(
        {
          event: 'auth.failed',
          outcome: 'failure',
          targetType: 'api',
          targetName: `${method} /api/v1/${rest.join('/')}`.slice(0, 100),
          detail: `API key does not have the "${scope}" scope.`,
        },
        'api_key',
      );
      throw new BrowserRequestError(`This API key does not have the "${scope}" scope.`, 403);
    }

    if (rest.length === 0 && method === 'GET') {
      return {
        name: 'Terressamation API',
        version: 'v1',
        endpoints: [
          'GET /api/v1/workflows',
          'POST /api/v1/workflows',
          'GET /api/v1/workflows/:id',
          'PUT /api/v1/workflows/:id',
          'DELETE /api/v1/workflows/:id',
          'POST /api/v1/workflows/:id/activate',
          'POST /api/v1/workflows/:id/deactivate',
          'POST /api/v1/workflows/:id/run',
          'GET /api/v1/executions',
          'GET /api/v1/executions/:id',
          'POST /api/v1/executions/:id/retry',
          'GET /api/v1/templates',
          'GET /api/v1/nodes',
        ],
      };
    }

    const [area, id, action] = rest;
    if (area === 'workflows') {
      if (rest.length === 1) {
        if (method === 'GET') return { workflows: this.store.listWorkflows() };
        if (method === 'POST') {
          const workflow = createWorkflowFromBody(this.store, body);
          this.auditWorkflow('workflow.created', workflow, 'Created workflow via API.', 'api_key');
          return { workflow };
        }
      }
      if (rest.length === 2) {
        if (method === 'GET') {
          const workflow = this.store.getWorkflow(id);
          if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);
          return { workflow };
        }
        if (method === 'PUT') {
          const existing = this.store.getWorkflow(id);
          if (!existing) throw new BrowserRequestError('Workflow not found.', 404);
          const patch = validatePatch(this.store, body);
          const workflow = this.store.saveWorkflow(id, patch);
          if (workflow) this.auditWorkflowUpdate(existing, workflow, patch, 'api_key');
          return { workflow };
        }
        if (method === 'DELETE') {
          const existing = this.store.getWorkflow(id);
          if (!this.store.deleteWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
          if (existing) this.auditWorkflow('workflow.deleted', existing, 'Deleted workflow via API.', 'api_key');
          return { ok: true };
        }
      }
      if (rest.length === 3 && method === 'POST') {
        if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
        if (action === 'activate' || action === 'deactivate') {
          const existing = this.store.getWorkflow(id);
          const active = action === 'activate';
          const workflow = this.store.saveWorkflow(id, { active });
          if (existing && workflow) this.auditWorkflowUpdate(existing, workflow, { active }, 'api_key');
          return { workflow };
        }
        if (action === 'run') {
          const workflow = this.store.getWorkflow(id);
          if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);
          if (body.triggerData !== undefined && !isRecord(body.triggerData)) {
            throw new BrowserInputError('triggerData must be a JSON object.');
          }
          const execution = await this.runWithStore(workflow, {
            mode: 'manual',
            allowPinnedData: false,
            triggerData: body.triggerData as Record<string, unknown> | undefined,
          });
          return { execution };
        }
      }
    }

    if (area === 'executions') {
      if (rest.length === 1 && method === 'GET') {
        const status = query.get('status') ?? undefined;
        const mode = query.get('mode') ?? undefined;
        const workflowId = query.get('workflowId') ?? undefined;
        const q = (query.get('q') ?? '').slice(0, 200) || undefined;
        return {
          executions: this.store.listExecutions({
            status: status === 'success' || status === 'error' ? status : undefined,
            mode,
            workflowId,
            q,
            limit: clampLimit(query.get('limit'), 50),
          }),
        };
      }
      if (rest.length === 2 && method === 'GET') {
        const execution = this.store.getExecution(id);
        if (!execution) throw new BrowserRequestError('Execution not found.', 404);
        return { execution };
      }
      if (rest.length === 3 && action === 'retry' && method === 'POST') {
        const original = this.store.getExecution(id);
        if (!original) throw new BrowserRequestError('Execution not found.', 404);
        const workflow = this.store.getWorkflow(original.workflowId);
        if (!workflow) throw new BrowserRequestError('The workflow for this run no longer exists.', 404);
        const startNodeId =
          original.triggerNodeId && workflow.nodes.some((node) => node.id === original.triggerNodeId)
            ? original.triggerNodeId
            : undefined;
        const execution = await this.runWithStore(workflow, {
          mode: original.mode === 'error' ? 'manual' : original.mode,
          allowPinnedData: false,
          triggerData: original.input,
          startNodeId,
        });
        execution.retriedFrom = original.id;
        this.store.addExecution(execution);
        return { execution };
      }
    }

    if (area === 'templates' && rest.length === 1 && method === 'GET') return { templates: TEMPLATES };
    if (area === 'nodes' && rest.length === 1 && method === 'GET') return { nodes: NODE_TYPES };
    throw new BrowserRequestError('Not found.', 404);
  }
}

let defaultBackend: BrowserBackend | null = null;

export function getBrowserBackend(): BrowserBackend {
  if (!defaultBackend) defaultBackend = new BrowserBackend();
  return defaultBackend;
}

/** Clear the saved browser data so the next load starts fresh (used by the UI reset link / tests). */
export function resetBrowserBackend(storage?: StorageLike): void {
  try {
    (storage ?? defaultStorage()).removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
  defaultBackend = null;
}

export async function browserRequest(
  method: string,
  path: string,
  body?: unknown,
  options?: { headers?: Record<string, string> },
): Promise<unknown> {
  return getBrowserBackend().request(method, path, body, options);
}
