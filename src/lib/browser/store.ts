import type {
  ApiKeyCreated,
  ApiKeyMeta,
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
  WorkflowVersionSummary,
} from '../../../shared/types';
import { getNodeType, newId } from '../../../shared/catalog';
import { normalizeCustomNodeInput } from '../../../shared/custom-nodes';
import { createHash } from './crypto';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class BrowserInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrowserInputError';
  }
}

export interface ExecutionFilter {
  workflowId?: string;
  status?: string;
  mode?: string;
  q?: string;
  limit?: number;
}

interface StoredVersion {
  id: string;
  workflowId: string;
  savedAt: string;
  label: string;
  workflow: Workflow;
}

interface StoredCredential {
  meta: CredentialMeta;
  /** Kept only in this browser's local storage and never returned by listCredentials. */
  data: CredentialData;
}

interface StoredApiKey {
  meta: ApiKeyMeta;
  /** SHA-256 hex of the secret. The raw key is shown once and never stored. */
  hash: string;
}

interface BrowserState {
  version: 1;
  seeded: boolean;
  workflows: Workflow[];
  executions: Execution[];
  versions: StoredVersion[];
  variables: Variable[];
  folders: WorkflowFolder[];
  customNodes: CustomNodeDef[];
  credentials: StoredCredential[];
  apiKeys: StoredApiKey[];
  scheduleRuns: Record<string, string>;
}

const STORAGE_KEY = 'terressamation.browser.v1';
const VERSION_LIMIT = 30;
const EXECUTION_LIMIT = 500;
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CREDENTIAL_TYPES: CredentialType[] = ['ai-openai', 'ai-ollama', 'http'];
const CREDENTIAL_LIMIT = 20;
const API_KEY_LIMIT = 20;

function emptyState(): BrowserState {
  return {
    version: 1,
    seeded: false,
    workflows: [],
    executions: [],
    versions: [],
    variables: [],
    folders: [],
    customNodes: [],
    credentials: [],
    apiKeys: [],
    scheduleRuns: {},
  };
}

function cleanCredentialData(type: CredentialType, raw: Record<string, unknown>): CredentialData {
  if (type === 'ai-openai') {
    const data: CredentialData = {};
    if (typeof raw.apiKey === 'string' && raw.apiKey.trim()) data.apiKey = raw.apiKey.trim();
    if (typeof raw.baseUrl === 'string' && raw.baseUrl.trim()) data.baseUrl = raw.baseUrl.trim().replace(/\/+$/, '');
    return data;
  }
  if (type === 'ai-ollama') {
    const data: CredentialData = {};
    if (typeof raw.baseUrl === 'string' && raw.baseUrl.trim()) data.baseUrl = raw.baseUrl.trim().replace(/\/+$/, '');
    return data;
  }
  const headers: Record<string, string> = {};
  if (isRecord(raw.headers)) {
    for (const [key, value] of Object.entries(raw.headers)) {
      if (typeof value === 'string') headers[key] = value;
    }
  }
  return { headers };
}

function cleanCredentialInput(input: unknown): { name: string; type: CredentialType; data: CredentialData } {
  if (!isRecord(input)) throw new BrowserInputError('Connection details are required.');
  const name = asString(input.name).trim();
  if (!name) throw new BrowserInputError('Connection name is required.');
  if (name.length > 80) throw new BrowserInputError('Connection name must be 80 characters or fewer.');
  const type = input.type as CredentialType;
  if (!CREDENTIAL_TYPES.includes(type)) {
    throw new BrowserInputError('Connection type must be ai-openai, ai-ollama, or http.');
  }
  const rawData = isRecord(input.data) ? input.data : {};
  if (type === 'ai-openai') {
    const apiKey = asString(rawData.apiKey).trim();
    if (!apiKey) throw new BrowserInputError('An API key is required for an OpenAI-compatible connection.');
    const baseUrl = asString(rawData.baseUrl).trim().replace(/\/+$/, '');
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new BrowserInputError('Base URL must start with http:// or https://.');
    }
    return { name, type, data: { apiKey, ...(baseUrl ? { baseUrl } : {}) } };
  }
  if (type === 'ai-ollama') {
    const baseUrl = asString(rawData.baseUrl).trim().replace(/\/+$/, '');
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new BrowserInputError('Base URL must start with http:// or https://.');
    }
    return { name, type, data: baseUrl ? { baseUrl } : {} };
  }
  if (!isRecord(rawData.headers)) {
    throw new BrowserInputError('Header auth needs a headers object with at least one header.');
  }
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawData.headers)) {
    const headerName = key.trim();
    if (!headerName) continue;
    if (typeof value !== 'string') throw new BrowserInputError(`Header "${headerName}" must be a text value.`);
    if (/[\r\n]/.test(headerName) || /[\r\n]/.test(value)) {
      throw new BrowserInputError('Header names and values cannot contain line breaks.');
    }
    headers[headerName] = value;
  }
  if (Object.keys(headers).length === 0) throw new BrowserInputError('Header auth needs at least one header.');
  return { name, type, data: { headers } };
}

function credentialHint(type: CredentialType, data: CredentialData): string {
  if (type === 'ai-openai') return `••••${(data.apiKey ?? '').slice(-4)}`;
  if (type === 'ai-ollama') return data.baseUrl || 'http://127.0.0.1:11434';
  const count = Object.keys(data.headers ?? {}).length;
  return `${count} header${count === 1 ? '' : 's'}`;
}

function randomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function normalizeSettings(raw: unknown): Workflow['settings'] {
  if (!isRecord(raw)) return { errorMode: 'stop' };
  const settings: Workflow['settings'] = {
    errorMode: raw.errorMode === 'continue' ? 'continue' : 'stop',
  };
  if (typeof raw.timezone === 'string' && raw.timezone.trim()) settings.timezone = raw.timezone.trim();
  if (typeof raw.errorWorkflowId === 'string' && raw.errorWorkflowId.trim()) {
    settings.errorWorkflowId = raw.errorWorkflowId.trim();
  }
  return settings;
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
  if (raw.onError === 'continue' || raw.onError === 'stop') settings.onError = raw.onError;
  return Object.keys(settings).length > 0 ? settings : undefined;
}

/** Same shape and safety rules as the server store's normalizeWorkflow. */
export function normalizeBrowserWorkflow(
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
    const node: WorkflowNode = {
      id: typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id.trim() : newId('node'),
      type: candidate.type.trim(),
      name:
        typeof candidate.name === 'string' && candidate.name.trim()
          ? candidate.name.trim()
          : (def?.label ?? `Step ${index + 1}`),
      position: {
        x: Number.isFinite(x) ? x : 120 + index * 48,
        y: Number.isFinite(y) ? y : 160,
      },
      config: { ...(def ? clone(def.defaults) : {}), ...rawConfig },
    };
    if (typeof candidate.notes === 'string' && candidate.notes.trim()) node.notes = candidate.notes;
    if (candidate.disabled === true) node.disabled = true;
    const settings = normalizeNodeSettings(candidate.settings);
    if (settings) node.settings = settings;
    if (isRecord(candidate.customDef)) {
      try {
        node.customDef = normalizeCustomNodeInput(candidate.customDef);
      } catch {
        // Keep loading the workflow even if an embedded custom node is malformed.
      }
    }
    nodes.push(node);
  });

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
      if (!sourceHandle || !sourceDef.outputs.some((p) => p.id === sourceHandle)) {
        sourceHandle = sourceDef.outputs[0].id;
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
          ? candidate.id.trim()
          : newId('edge'),
      source,
      sourceHandle,
      target,
      targetHandle,
    });
  }

  return {
    id: opts.id ?? (asString(raw.id) || newId('wf')),
    name: asString(raw.name).trim() || 'Untitled workflow',
    description: asString(raw.description),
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
    folderId: typeof raw.folderId === 'string' && raw.folderId.trim() ? raw.folderId.trim() : null,
    createdAt: asString(raw.createdAt) || now,
    updatedAt: asString(raw.updatedAt) || now,
  };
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

function summarizeExecution(execution: Execution): ExecutionSummary {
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

function cleanVariable(input: { name?: unknown; value?: unknown }, allowMissingValue = false): { name: string; value: string } {
  const name = asString(input.name).trim();
  if (!name) throw new BrowserInputError('Variable name is required.');
  if (!VARIABLE_NAME.test(name)) {
    throw new BrowserInputError('Variable names must start with a letter or underscore and use only letters, digits, and underscores.');
  }
  if (name.length > 48) throw new BrowserInputError('Variable names must be 48 characters or fewer.');
  if (input.value !== undefined && typeof input.value !== 'string') {
    throw new BrowserInputError('Variable value must be text.');
  }
  if (!allowMissingValue && input.value === undefined) throw new BrowserInputError('Variable value is required.');
  const value = asString(input.value);
  if (value.length > 4000) throw new BrowserInputError('Variable values must be 4,000 characters or fewer.');
  return { name, value };
}

/**
 * Browser-local store: workflows, runs, versions, variables, folders, custom
 * nodes, saved provider keys, API keys, and schedule state live only in this
 * browser's localStorage. No server and no cookies.
 */
export class BrowserStore {
  private storage: StorageLike;
  private state: BrowserState;

  constructor(storage: StorageLike) {
    this.storage = storage;
    this.state = this.load();
  }

  private load(): BrowserState {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return emptyState();
      const source = parsed as Partial<BrowserState>;
      const rawWorkflows: unknown[] = Array.isArray(source.workflows) ? source.workflows : [];
      const workflows = rawWorkflows.length
        ? rawWorkflows
            .filter((w): w is Partial<Workflow> => isRecord(w))
            .map((w) => normalizeBrowserWorkflow(w, { id: asString(w.id) || newId('wf') }))
        : [];
      const executions = Array.isArray(source.executions)
        ? source.executions
            .filter((e): e is Execution => isRecord(e) && typeof e.id === 'string')
            .map((e) => normalizeExecution(e))
        : [];
      const versions = Array.isArray(source.versions)
        ? source.versions
            .filter((v): v is StoredVersion => isRecord(v) && typeof v.id === 'string' && isRecord(v.workflow))
            .map((v) => ({
              id: v.id,
              workflowId: String(v.workflowId ?? v.workflow.id ?? ''),
              savedAt: String(v.savedAt ?? new Date().toISOString()),
              label: String(v.label ?? 'Saved version'),
              workflow: normalizeBrowserWorkflow(v.workflow, { id: asString(v.workflow.id) || newId('wf') }),
            }))
        : [];
      const variables = Array.isArray(source.variables)
        ? source.variables
            .filter((v): v is Variable => isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string')
            .map((v) => ({
              id: v.id,
              name: v.name,
              value: String(v.value ?? ''),
              createdAt: String(v.createdAt ?? new Date().toISOString()),
              updatedAt: String(v.updatedAt ?? new Date().toISOString()),
            }))
        : [];
      const rawFolders: unknown[] = Array.isArray(source.folders) ? (source.folders as unknown[]) : [];
      const folders: WorkflowFolder[] = rawFolders
        .filter((f): f is Record<string, unknown> => isRecord(f) && typeof f.id === 'string' && typeof f.name === 'string')
        .map((f) => ({
          id: String(f.id),
          name: String(f.name),
          createdAt: String(f.createdAt ?? new Date().toISOString()),
          updatedAt: String(f.updatedAt ?? new Date().toISOString()),
        }));
      const customNodes: CustomNodeDef[] = [];
      for (const entry of Array.isArray(source.customNodes) ? source.customNodes : []) {
        try {
          const cleaned = normalizeCustomNodeInput(entry);
          const rawEntry: Record<string, unknown> = isRecord(entry) ? entry : {};
          customNodes.push({
            ...cleaned,
            createdAt: asString(rawEntry.createdAt) || new Date().toISOString(),
            updatedAt: asString(rawEntry.updatedAt) || new Date().toISOString(),
          });
        } catch {
          // Skip broken custom node entries so one bad record cannot block loading.
        }
      }
      for (const workflow of workflows) {
        if (workflow.folderId && !folders.some((folder) => folder.id === workflow.folderId)) {
          workflow.folderId = null;
        }
      }
      const credentials: StoredCredential[] = [];
      for (const entry of Array.isArray(source.credentials) ? source.credentials : []) {
        if (!isRecord(entry) || !isRecord(entry.meta)) continue;
        const meta = entry.meta;
        const type = meta.type as CredentialType;
        if (typeof meta.id !== 'string' || typeof meta.name !== 'string' || !CREDENTIAL_TYPES.includes(type)) continue;
        const data = cleanCredentialData(type, isRecord(entry.data) ? entry.data : {});
        credentials.push({
          meta: {
            id: meta.id,
            name: meta.name,
            type,
            createdAt: asString(meta.createdAt) || new Date().toISOString(),
            hint: asString(meta.hint) || credentialHint(type, data),
          },
          data,
        });
      }
      const apiKeys: StoredApiKey[] = [];
      for (const entry of Array.isArray(source.apiKeys) ? source.apiKeys : []) {
        if (!isRecord(entry) || !isRecord(entry.meta)) continue;
        const meta = entry.meta;
        if (
          typeof meta.id !== 'string' ||
          typeof meta.name !== 'string' ||
          typeof entry.hash !== 'string' ||
          !/^[0-9a-f]{64}$/i.test(entry.hash)
        ) {
          continue;
        }
        apiKeys.push({
          meta: {
            id: meta.id,
            name: meta.name,
            prefix: asString(meta.prefix),
            createdAt: asString(meta.createdAt) || new Date().toISOString(),
            ...(typeof meta.lastUsedAt === 'string' && meta.lastUsedAt ? { lastUsedAt: meta.lastUsedAt } : {}),
          },
          hash: entry.hash.toLowerCase(),
        });
      }
      const scheduleRuns: Record<string, string> = {};
      if (isRecord(source.scheduleRuns)) {
        for (const [key, value] of Object.entries(source.scheduleRuns)) {
          if (typeof value === 'string' && value) scheduleRuns[key] = value;
        }
      }
      return {
        version: 1,
        seeded: source.seeded === true,
        workflows,
        executions,
        versions,
        variables,
        folders,
        customNodes,
        credentials: credentials.slice(0, CREDENTIAL_LIMIT),
        apiKeys: apiKeys.slice(0, API_KEY_LIMIT),
        scheduleRuns,
      };
    } catch {
      return emptyState();
    }
  }

  private persist(): void {
    const write = (state: BrowserState): boolean => {
      try {
        this.storage.setItem(STORAGE_KEY, JSON.stringify(state));
        return true;
      } catch {
        return false;
      }
    };
    if (write(this.state)) return;
    // Storage quota is full: keep the freshest runs and try again.
    for (const keep of [100, 20, 0]) {
      this.state.executions = this.state.executions.slice(0, keep);
      if (write(this.state)) return;
    }
    // Last resort: keep working in memory for this page. The UI still works.
  }

  /* ------------------------------ Seed state ----------------------------- */

  isSeeded(): boolean {
    return this.state.seeded;
  }

  markSeeded(): void {
    this.state.seeded = true;
    this.persist();
  }

  /* ------------------------------ Workflows ------------------------------ */

  listWorkflows(): Workflow[] {
    return clone(
      [...this.state.workflows].sort((a, b) =>
        a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
      ),
    );
  }

  getWorkflow(id: string): Workflow | undefined {
    const found = this.state.workflows.find((w) => w.id === id);
    return found ? clone(found) : undefined;
  }

  createWorkflow(input: Partial<Workflow> = {}): Workflow {
    const now = new Date().toISOString();
    const requestedId = asString(input.id).trim();
    const id = requestedId && !this.state.workflows.some((w) => w.id === requestedId) ? requestedId : newId('wf');
    const workflow = normalizeBrowserWorkflow({ ...input, createdAt: now, updatedAt: now }, { id, now });
    if (workflow.folderId && !this.state.folders.some((folder) => folder.id === workflow.folderId)) {
      workflow.folderId = null;
    }
    this.state.workflows.push(workflow);
    this.persist();
    return clone(workflow);
  }

  saveWorkflow(id: string, patch: Partial<WorkflowInput>): Workflow | undefined {
    const index = this.state.workflows.findIndex((w) => w.id === id);
    if (index < 0) return undefined;
    const existing = this.state.workflows[index];
    const nowMs = Math.max(Date.now(), Date.parse(existing.updatedAt) + 1 || 0);
    const now = new Date(nowMs).toISOString();
    const merged = normalizeBrowserWorkflow(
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
    if (merged.folderId && !this.state.folders.some((folder) => folder.id === merged.folderId)) {
      merged.folderId = null;
    }
    this.state.workflows[index] = merged;
    this.persist();
    return clone(merged);
  }

  /* ------------------------------- Folders ------------------------------- */

  /** Validate a workflow folderId from a request. Returns undefined when absent. */
  resolveFolderId(raw: unknown): string | null | undefined {
    if (raw === undefined) return undefined;
    if (raw === null || raw === '') return null;
    if (typeof raw !== 'string') throw new BrowserInputError('folderId must be a folder id or null.');
    const id = raw.trim();
    if (!id) return null;
    if (!this.state.folders.some((folder) => folder.id === id)) throw new BrowserInputError('Folder not found.');
    return id;
  }

  listFolders(): WorkflowFolder[] {
    return clone([...this.state.folders].sort((a, b) => a.name.localeCompare(b.name)));
  }

  getFolder(id: string): WorkflowFolder | undefined {
    const found = this.state.folders.find((folder) => folder.id === id);
    return found ? clone(found) : undefined;
  }

  private cleanFolderName(input: unknown): string {
    if (!isRecord(input)) throw new BrowserInputError('Folder name is required.');
    if (typeof input.name !== 'string') throw new BrowserInputError('Folder name must be text.');
    const name = input.name.trim();
    if (!name) throw new BrowserInputError('Folder name is required.');
    if (name.length > 60) throw new BrowserInputError('Folder name must be 60 characters or fewer.');
    if (/[\u0000-\u001f\u007f]/.test(name)) throw new BrowserInputError('Folder name cannot contain control characters.');
    return name;
  }

  createFolder(input: unknown): WorkflowFolder {
    const name = this.cleanFolderName(input);
    if (this.state.folders.length >= 100) throw new BrowserInputError('You can keep up to 100 folders. Remove one first.');
    if (this.state.folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
      throw new BrowserInputError(`A folder named "${name}" already exists.`);
    }
    const now = new Date().toISOString();
    const folder: WorkflowFolder = { id: newId('folder'), name, createdAt: now, updatedAt: now };
    this.state.folders.push(folder);
    this.persist();
    return clone(folder);
  }

  renameFolder(id: string, input: unknown): WorkflowFolder | undefined {
    const folder = this.state.folders.find((entry) => entry.id === id);
    if (!folder) return undefined;
    const name = this.cleanFolderName(input);
    if (this.state.folders.some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())) {
      throw new BrowserInputError(`A folder named "${name}" already exists.`);
    }
    folder.name = name;
    folder.updatedAt = new Date().toISOString();
    this.persist();
    return clone(folder);
  }

  deleteFolder(id: string): boolean {
    const before = this.state.folders.length;
    this.state.folders = this.state.folders.filter((folder) => folder.id !== id);
    if (this.state.folders.length === before) return false;
    let changed = false;
    for (const workflow of this.state.workflows) {
      if (workflow.folderId === id) {
        workflow.folderId = null;
        changed = true;
      }
    }
    void changed;
    this.persist();
    return true;
  }

  /* ----------------------------- Custom nodes ---------------------------- */

  listCustomNodes(): CustomNodeDef[] {
    return clone([...this.state.customNodes].sort((a, b) => a.name.localeCompare(b.name)));
  }

  getCustomNode(id: string): CustomNodeDef | undefined {
    const found = this.state.customNodes.find((node) => node.id === id);
    return found ? clone(found) : undefined;
  }

  createCustomNode(input: unknown): CustomNodeDef {
    let cleaned: Omit<CustomNodeDef, 'createdAt' | 'updatedAt'>;
    try {
      cleaned = normalizeCustomNodeInput(input);
    } catch (err) {
      throw new BrowserInputError(err instanceof Error ? err.message : String(err));
    }
    if (this.state.customNodes.some((node) => node.id === cleaned.id)) {
      throw new BrowserInputError(`A custom node with ID "${cleaned.id}" already exists.`);
    }
    if (this.state.customNodes.length >= 50) throw new BrowserInputError('You can keep up to 50 custom nodes. Remove one first.');
    const now = new Date().toISOString();
    const created: CustomNodeDef = { ...cleaned, createdAt: now, updatedAt: now };
    this.state.customNodes.push(created);
    this.persist();
    return clone(created);
  }

  updateCustomNode(id: string, input: unknown): CustomNodeDef | undefined {
    const index = this.state.customNodes.findIndex((node) => node.id === id);
    if (index < 0) return undefined;
    let cleaned: Omit<CustomNodeDef, 'createdAt' | 'updatedAt'>;
    try {
      cleaned = normalizeCustomNodeInput({ ...(isRecord(input) ? input : {}), id });
    } catch (err) {
      throw new BrowserInputError(err instanceof Error ? err.message : String(err));
    }
    const existing = this.state.customNodes[index];
    const updated: CustomNodeDef = {
      ...cleaned,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.state.customNodes[index] = updated;
    this.persist();
    return clone(updated);
  }

  saveCustomNode(input: unknown): CustomNodeDef {
    let cleaned: Omit<CustomNodeDef, 'createdAt' | 'updatedAt'>;
    try {
      cleaned = normalizeCustomNodeInput(input);
    } catch (err) {
      throw new BrowserInputError(err instanceof Error ? err.message : String(err));
    }
    if (this.state.customNodes.some((node) => node.id === cleaned.id)) {
      return this.updateCustomNode(cleaned.id, cleaned) as CustomNodeDef;
    }
    return this.createCustomNode(cleaned);
  }

  deleteCustomNode(id: string): boolean {
    const before = this.state.customNodes.length;
    this.state.customNodes = this.state.customNodes.filter((node) => node.id !== id);
    if (this.state.customNodes.length === before) return false;
    this.persist();
    return true;
  }

  private recordVersion(workflow: Workflow, label: string): void {
    const version: StoredVersion = {
      id: newId('ver'),
      workflowId: workflow.id,
      savedAt: new Date().toISOString(),
      label,
      workflow: clone(workflow),
    };
    const forWorkflow = [version, ...this.state.versions.filter((v) => v.workflowId === workflow.id)].slice(0, VERSION_LIMIT);
    this.state.versions = [...forWorkflow, ...this.state.versions.filter((v) => v.workflowId !== workflow.id)];
  }

  listVersions(workflowId: string): WorkflowVersionSummary[] {
    return this.state.versions
      .filter((v) => v.workflowId === workflowId)
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0))
      .map(versionSummary);
  }

  restoreVersion(workflowId: string, versionId: string): Workflow | undefined {
    const index = this.state.workflows.findIndex((w) => w.id === workflowId);
    const version = this.state.versions.find((v) => v.workflowId === workflowId && v.id === versionId);
    if (index < 0 || !version) return undefined;
    const existing = this.state.workflows[index];
    const nowMs = Math.max(Date.now(), Date.parse(existing.updatedAt) + 1 || 0);
    const now = new Date(nowMs).toISOString();
    this.recordVersion(existing, `Before restoring “${version.workflow.name.slice(0, 40)}”`);
    const restored = normalizeBrowserWorkflow(
      {
        ...clone(version.workflow),
        id: existing.id,
        active: existing.active,
        createdAt: existing.createdAt,
        updatedAt: now,
      },
      { id: existing.id, now },
    );
    this.state.workflows[index] = restored;
    this.persist();
    return clone(restored);
  }

  deleteWorkflow(id: string): boolean {
    const before = this.state.workflows.length;
    this.state.workflows = this.state.workflows.filter((w) => w.id !== id);
    if (this.state.workflows.length === before) return false;
    this.state.versions = this.state.versions.filter((v) => v.workflowId !== id);
    this.state.executions = this.state.executions.filter((e) => e.workflowId !== id);
    for (const key of Object.keys(this.state.scheduleRuns)) {
      if (key.startsWith(`${id}:`)) delete this.state.scheduleRuns[key];
    }
    this.persist();
    return true;
  }

  duplicateWorkflow(id: string): Workflow | undefined {
    const original = this.state.workflows.find((w) => w.id === id);
    if (!original) return undefined;
    const now = new Date().toISOString();
    const idMap = new Map<string, string>();
    for (const node of original.nodes) idMap.set(node.id, newId('node'));
    const nodes = original.nodes.map((node) => ({
      ...clone(node),
      id: idMap.get(node.id)!,
    }));
    const edges = original.edges.map((edge) => ({
      ...edge,
      id: newId('edge'),
      source: idMap.get(edge.source) ?? edge.source,
      target: idMap.get(edge.target) ?? edge.target,
    }));
    const duplicate: Workflow = {
      ...clone(original),
      id: newId('wf'),
      name: `${original.name} copy`,
      nodes,
      edges,
      active: false,
      createdAt: now,
      updatedAt: now,
    };
    this.state.workflows.push(duplicate);
    this.persist();
    return clone(duplicate);
  }

  /* ------------------------------ Executions ----------------------------- */

  addExecution(execution: Execution): Execution {
    const normalized = normalizeExecution(execution);
    this.state.executions = [normalized, ...this.state.executions.filter((e) => e.id !== normalized.id)].slice(
      0,
      EXECUTION_LIMIT,
    );
    this.persist();
    return clone(normalized);
  }

  getExecution(id: string): Execution | undefined {
    const found = this.state.executions.find((e) => e.id === id);
    return found ? clone(found) : undefined;
  }

  listExecutions(filter: ExecutionFilter = {}): ExecutionSummary[] {
    const limitRaw = Number(filter.limit ?? 50);
    const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.trunc(limitRaw))) : 50;
    const q = (filter.q ?? '').trim().toLowerCase();
    return this.state.executions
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
    this.state.executions = workflowId ? this.state.executions.filter((e) => e.workflowId !== workflowId) : [];
    this.persist();
  }

  /* ------------------------------ Variables ------------------------------ */

  listVariables(): Variable[] {
    return clone([...this.state.variables].sort((a, b) => a.name.localeCompare(b.name)));
  }

  getVariableMap(): Record<string, string> {
    return Object.fromEntries(this.state.variables.map((v) => [v.name, v.value]));
  }

  saveVariable(input: unknown): Variable {
    if (!isRecord(input)) throw new BrowserInputError('Variable details are required.');
    const { name, value } = cleanVariable(input);
    const now = new Date().toISOString();
    const existing = this.state.variables.find((v) => v.name === name);
    if (existing) {
      existing.value = value;
      existing.updatedAt = now;
      this.persist();
      return clone(existing);
    }
    const created: Variable = { id: newId('var'), name, value, createdAt: now, updatedAt: now };
    this.state.variables.push(created);
    this.persist();
    return clone(created);
  }

  updateVariable(id: string, input: unknown): Variable | undefined {
    const existing = this.state.variables.find((v) => v.id === id);
    if (!existing) return undefined;
    if (!isRecord(input)) throw new BrowserInputError('Variable details are required.');
    const { name, value } = cleanVariable(input);
    if (name !== existing.name && this.state.variables.some((v) => v.name === name && v.id !== id)) {
      throw new BrowserInputError(`A variable named "${name}" already exists.`);
    }
    existing.name = name;
    existing.value = value;
    existing.updatedAt = new Date().toISOString();
    this.persist();
    return clone(existing);
  }

  deleteVariable(id: string): boolean {
    const before = this.state.variables.length;
    this.state.variables = this.state.variables.filter((v) => v.id !== id);
    if (this.state.variables.length === before) return false;
    this.persist();
    return true;
  }

  /* ---------------------------- Connections ------------------------------ */

  listCredentials(): CredentialMeta[] {
    return clone(
      [...this.state.credentials]
        .sort((a, b) => (a.meta.createdAt < b.meta.createdAt ? 1 : a.meta.createdAt > b.meta.createdAt ? -1 : 0))
        .map((entry) => entry.meta),
    );
  }

  addCredential(input: unknown): CredentialMeta {
    if (this.state.credentials.length >= CREDENTIAL_LIMIT) {
      throw new BrowserInputError(`You can keep up to ${CREDENTIAL_LIMIT} connections. Remove one first.`);
    }
    const { name, type, data } = cleanCredentialInput(input);
    const meta: CredentialMeta = {
      id: newId('cred'),
      name,
      type,
      createdAt: new Date().toISOString(),
      hint: credentialHint(type, data),
    };
    this.state.credentials.push({ meta, data });
    this.persist();
    return clone(meta);
  }

  deleteCredential(id: string): boolean {
    const before = this.state.credentials.length;
    this.state.credentials = this.state.credentials.filter((entry) => entry.meta.id !== id);
    if (this.state.credentials.length === before) return false;
    this.persist();
    return true;
  }

  getCredentialSecret(id: string): CredentialSecret | undefined {
    const found = this.state.credentials.find((entry) => entry.meta.id === id);
    if (!found) return undefined;
    return { id: found.meta.id, name: found.meta.name, type: found.meta.type, data: clone(found.data) };
  }

  getCredentialSecrets(): Record<string, CredentialSecret> {
    const result: Record<string, CredentialSecret> = {};
    for (const entry of this.state.credentials) {
      result[entry.meta.id] = {
        id: entry.meta.id,
        name: entry.meta.name,
        type: entry.meta.type,
        data: clone(entry.data),
      };
    }
    return result;
  }

  /* ------------------------------ API keys ------------------------------- */

  listApiKeys(): ApiKeyMeta[] {
    return clone(
      [...this.state.apiKeys]
        .sort((a, b) => (a.meta.createdAt < b.meta.createdAt ? 1 : a.meta.createdAt > b.meta.createdAt ? -1 : 0))
        .map((entry) => entry.meta),
    );
  }

  createApiKey(input: unknown): ApiKeyCreated {
    if (!isRecord(input)) throw new BrowserInputError('API key details are required.');
    const name = asString(input.name).trim();
    if (!name) throw new BrowserInputError('API key name is required.');
    if (name.length > 80) throw new BrowserInputError('API key name must be 80 characters or fewer.');
    if (this.state.apiKeys.length >= API_KEY_LIMIT) {
      throw new BrowserInputError(`You can keep up to ${API_KEY_LIMIT} API keys. Remove an old key first.`);
    }
    const secret = `trm_${base64url(randomBytes(24))}`;
    const meta: ApiKeyMeta = {
      id: newId('key'),
      name,
      prefix: secret.slice(0, 12),
      createdAt: new Date().toISOString(),
    };
    this.state.apiKeys.push({ meta, hash: createHash('sha256').update(secret).digest('hex') });
    this.persist();
    return { key: secret, meta: clone(meta) };
  }

  deleteApiKey(id: string): boolean {
    const before = this.state.apiKeys.length;
    this.state.apiKeys = this.state.apiKeys.filter((entry) => entry.meta.id !== id);
    if (this.state.apiKeys.length === before) return false;
    this.persist();
    return true;
  }

  verifyApiKey(raw: string): ApiKeyMeta | undefined {
    const value = raw.trim();
    if (!value.startsWith('trm_')) return undefined;
    const digest = createHash('sha256').update(value).digest('hex');
    const found = this.state.apiKeys.find((entry) => {
      if (entry.hash.length !== digest.length) return false;
      let diff = 0;
      for (let i = 0; i < digest.length; i += 1) diff |= entry.hash.charCodeAt(i) ^ digest.charCodeAt(i);
      return diff === 0;
    });
    if (!found) return undefined;
    const nowMs = Date.now();
    const lastMs = found.meta.lastUsedAt ? Date.parse(found.meta.lastUsedAt) : 0;
    if (!Number.isFinite(lastMs) || nowMs - lastMs > 60_000) {
      found.meta.lastUsedAt = new Date(nowMs).toISOString();
      this.persist();
    }
    return clone(found.meta);
  }

  /* ------------------------------ Schedules ------------------------------ */

  getScheduleState(): Record<string, string> {
    return { ...this.state.scheduleRuns };
  }

  setScheduleState(state: Record<string, string>): void {
    this.state.scheduleRuns = { ...state };
    this.persist();
  }
}
