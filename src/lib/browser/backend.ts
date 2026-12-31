import type {
  Execution,
  FormFieldDef,
  FormFieldType,
  RunOptions,
  Workflow,
  WorkflowInput,
  WorkflowNode,
} from '../../../shared/types';
import { newId } from '../../../shared/catalog';
import { blankWorkflow, getTemplate, instantiateTemplate } from '../../../shared/templates';
import { runWorkflow } from '../../../server/engine';
import {
  BrowserInputError,
  BrowserStore,
  memoryStorage,
  type StorageLike,
} from './store';

export const BROWSER_EDITION_VERSION = '1.6.0';
const STORAGE_KEY = 'terressamation.browser.v1';

export class BrowserRequestError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = 'BrowserRequestError';
    this.status = status;
    this.code = code;
  }
}

const SERVER_ONLY_CONNECTIONS =
  'Saved connections need the self-hosted server. The browser edition runs on Demo AI and needs no keys.';
const SERVER_ONLY_API_KEYS =
  'REST API keys need the self-hosted server. The browser edition has no public API.';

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

function assertNodes(value: unknown): asserts value is Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new BrowserInputError('nodes must be an array.');
  if (value.length > 300) throw new BrowserInputError('A workflow can have at most 300 nodes.');
  for (const node of value) {
    if (!isRecord(node) || typeof node.type !== 'string' || !node.type.trim()) {
      throw new BrowserInputError('Every node needs a type.');
    }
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
    if (typeof raw.settings.timezone === 'string' && raw.settings.timezone.trim()) {
      settings.timezone = raw.settings.timezone.trim();
    }
    if ('errorWorkflowId' in raw.settings) {
      if (typeof raw.settings.errorWorkflowId !== 'string') {
        throw new BrowserInputError('settings.errorWorkflowId must be a workflow id.');
      }
      settings.errorWorkflowId = raw.settings.errorWorkflowId.trim().slice(0, 80);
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
      credentials: {},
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
            credentials: {},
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

  async request(method: string, rawPath: string, rawBody: unknown = undefined): Promise<unknown> {
    const upper = method.toUpperCase();
    const url = new URL(rawPath, 'https://browser.terressamation.local');
    const pathname = url.pathname;
    const query = url.searchParams;
    const body: Record<string, unknown> = isRecord(rawBody) ? rawBody : {};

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
      return await this.route(upper, pathname, query, body);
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
    if (area === 'variables') return this.variableRoutes(method, rest, body);
    if (area === 'credentials') {
      if (rest.length === 0 && method === 'GET') return { credentials: [] };
      if (rest.length === 0 && method === 'POST') throw new BrowserRequestError(SERVER_ONLY_CONNECTIONS, 400);
      if (rest.length === 1 && method === 'DELETE') throw new BrowserRequestError('Connection not found.', 404);
      if (rest.length === 2 && rest[1] === 'test' && method === 'POST') {
        throw new BrowserRequestError(SERVER_ONLY_CONNECTIONS, 400);
      }
      throw new BrowserRequestError('Not found.', 404);
    }
    if (area === 'api-keys') {
      if (rest.length === 0 && method === 'GET') return { keys: [] };
      if (rest.length === 0 && method === 'POST') throw new BrowserRequestError(SERVER_ONLY_API_KEYS, 400);
      if (rest.length === 1 && method === 'DELETE') throw new BrowserRequestError('API key not found.', 404);
      throw new BrowserRequestError('Not found.', 404);
    }
    if (area === 'forms' && rest.length === 1) return this.formRoutes(method, rest[0], query, body);
    if (area === 'chat' && rest.length === 1) return this.chatRoutes(method, rest[0], body);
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
      if (method === 'POST') return { workflow: createWorkflowFromBody(this.store, body) };
    }
    const [id, action] = rest;

    if (rest.length === 1) {
      if (method === 'GET') {
        const workflow = this.store.getWorkflow(id);
        if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);
        return { workflow };
      }
      if (method === 'PUT') {
        if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
        const patch = validatePatch(this.store, body);
        const workflow = this.store.saveWorkflow(id, patch);
        return { workflow };
      }
      if (method === 'DELETE') {
        if (!this.store.deleteWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
        return { ok: true };
      }
    }

    if (rest.length === 2 && action === 'duplicate' && method === 'POST') {
      const workflow = this.store.duplicateWorkflow(id);
      if (!workflow) throw new BrowserRequestError('Workflow not found.', 404);
      return { workflow };
    }

    if (rest.length === 2 && action === 'versions' && method === 'GET') {
      if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
      return { versions: this.store.listVersions(id) };
    }

    if (rest.length === 4 && action === 'versions' && rest[3] === 'restore' && method === 'POST') {
      if (!this.store.getWorkflow(id)) throw new BrowserRequestError('Workflow not found.', 404);
      const workflow = this.store.restoreVersion(id, rest[2]);
      if (!workflow) throw new BrowserRequestError('Version not found.', 404);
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

  private variableRoutes(method: string, rest: string[], body: Record<string, unknown>): unknown {
    if (rest.length === 0) {
      if (method === 'GET') return { variables: this.store.listVariables() };
      if (method === 'POST') return { variable: this.store.saveVariable(body) };
    }
    if (rest.length === 1) {
      if (method === 'PUT') {
        const variable = this.store.updateVariable(rest[0], body);
        if (!variable) throw new BrowserRequestError('Variable not found.', 404);
        return { variable };
      }
      if (method === 'DELETE') {
        if (!this.store.deleteVariable(rest[0])) throw new BrowserRequestError('Variable not found.', 404);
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
      return { form: { ...formSchemaFor(found.node), workflowName: found.workflow.name } };
    }
    if (method === 'POST') {
      if (!found) {
        throw new BrowserRequestError(
          'This form is not open. Check the link or ask the owner to publish the workflow.',
          404,
        );
      }
      const schema = formSchemaFor(found.node);
      const submission = validateSubmission(schema.fields, body);
      const execution = await this.runWithStore(found.workflow, {
        mode: 'form',
        startNodeId: found.node.id,
        triggerData: {
          body: submission,
          query: Object.fromEntries(query.entries()),
          headers: {},
          method: 'POST',
        },
      });
      if (execution.status === 'error') {
        throw new BrowserRequestError(execution.error ?? 'The form could not be processed.', 500);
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
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) throw new BrowserInputError('Write a message first.');
      if (message.length > 4000) throw new BrowserInputError('Messages must be 4,000 characters or fewer.');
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
        throw new BrowserRequestError(execution.error ?? 'The chat workflow failed.', 500);
      }
      return { ok: true, reply: replyFromExecution(execution), sessionId, executionId: execution.id };
    }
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

export async function browserRequest(method: string, path: string, body?: unknown): Promise<unknown> {
  return getBrowserBackend().request(method, path, body);
}
