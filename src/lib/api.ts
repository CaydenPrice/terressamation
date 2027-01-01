import type {
  ApiKeyCreated,
  ApiKeyMeta,
  ApiKeyScope,
  CredentialData,
  CredentialMeta,
  CredentialType,
  CustomNodeDef,
  Execution,
  ExecutionSummary,
  FormFieldDef,
  RetentionSettings,
  Variable,
  Workflow,
  WorkflowFolder,
  WorkflowInput,
  WorkflowVersion,
  WorkflowVersionSummary,
} from '../../shared/types';
import type { AiModelsResponse } from '../../shared/ai-models';
import type { WebhookLogEntry, WebhookLogFilters } from '../../shared/webhook-log';
import type { AuditLogEntry, AuditLogFilters } from '../../shared/audit-log';
import { BROWSER_EDITION } from './edition';

export class ApiError extends Error {
  status: number;
  /** Set when a failed public trigger still created a run the owner can open in the studio. */
  executionId?: string;
  constructor(message: string, status = 0, executionId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.executionId = executionId;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err ?? 'Something went wrong');
}

export interface SessionState {
  locked: boolean;
  unlocked: boolean;
}

const ACCESS_KEY_STORAGE = 'terressamation.accessKey';
const LOCK_EVENT = 'terressamation:access-key-required';
let memoryAccessKey = '';

export function getStoredAccessKey(): string {
  try {
    return window.sessionStorage.getItem(ACCESS_KEY_STORAGE) ?? memoryAccessKey;
  } catch {
    return memoryAccessKey;
  }
}

export function setStoredAccessKey(key: string): void {
  memoryAccessKey = key;
  try {
    if (key) window.sessionStorage.setItem(ACCESS_KEY_STORAGE, key);
    else window.sessionStorage.removeItem(ACCESS_KEY_STORAGE);
  } catch {
    // Storage can be blocked in private mode. The key stays in memory for this page.
  }
}

async function browserRequestLocal<T>(path: string, init: RequestInit): Promise<T> {
  const { browserRequest, BrowserRequestError } = await import('./browser/backend');
  let payload: unknown;
  if (typeof init.body === 'string') {
    try {
      payload = JSON.parse(init.body);
    } catch {
      payload = undefined;
    }
  }
  const headers = init.headers ? Object.fromEntries(new Headers(init.headers).entries()) : undefined;
  try {
    const data = await browserRequest(
      init.method ?? 'GET',
      path,
      payload,
      headers && Object.keys(headers).length > 0 ? { headers } : undefined,
    );
    return data as T;
  } catch (err) {
    if (err instanceof BrowserRequestError) {
      if (err.status === 401 && err.code === 'access_key_required' && path !== '/api/session') {
        window.dispatchEvent(new Event(LOCK_EVENT));
      }
      throw new ApiError(err.message, err.status, err.executionId);
    }
    throw new ApiError(err instanceof Error ? err.message : String(err ?? 'Something went wrong'), 500);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (BROWSER_EDITION) return browserRequestLocal<T>(path, init);
  const accessKey = getStoredAccessKey();
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        ...(accessKey ? { Authorization: `Bearer ${accessKey}` } : {}),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('Cannot reach the Terressamation server. Is it running?', 0);
  }
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${response.status})`;
    const code =
      data && typeof data === 'object' && typeof (data as { code?: unknown }).code === 'string'
        ? (data as { code: string }).code
        : undefined;
    if (response.status === 401 && code === 'access_key_required' && path !== '/api/session') {
      window.dispatchEvent(new Event(LOCK_EVENT));
    }
    const executionId =
      data && typeof data === 'object' && typeof (data as { executionId?: unknown }).executionId === 'string'
        ? (data as { executionId: string }).executionId
        : undefined;
    throw new ApiError(message, response.status, executionId);
  }
  return data as T;
}

function jsonBody(value: unknown): RequestInit {
  return { body: JSON.stringify(value) };
}

export interface ExecutionFilters {
  workflowId?: string;
  status?: string;
  mode?: string;
  q?: string;
  limit?: number;
}

function queryString(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') q.set(key, String(value));
  }
  const text = q.toString();
  return text ? `?${text}` : '';
}

export interface PublicForm {
  path: string;
  title: string;
  description: string;
  fields: FormFieldDef[];
  submitLabel: string;
  successMessage: string;
  workflowName: string;
}

export interface PublicChat {
  path: string;
  title: string;
  greeting: string;
  placeholder: string;
  workflowName: string;
}

export const api = {
  health(): Promise<{ ok: boolean; service: string; version: string; time: string; edition?: string }> {
    return request('/api/health');
  },

  session(): Promise<SessionState> {
    return request<SessionState>('/api/session');
  },

  async unlock(key: string): Promise<SessionState> {
    const state = await request<SessionState>('/api/session', {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (state.unlocked) setStoredAccessKey(key);
    return state;
  },

  async listWorkflows(): Promise<Workflow[]> {
    const res = await request<{ workflows: Workflow[] }>('/api/workflows');
    return res.workflows;
  },

  async getWorkflow(id: string): Promise<Workflow> {
    const res = await request<{ workflow: Workflow }>(`/api/workflows/${encodeURIComponent(id)}`);
    return res.workflow;
  },

  async createWorkflow(input: {
    name?: string;
    description?: string;
    templateId?: string;
    workflow?: Partial<WorkflowInput>;
  } = {}): Promise<Workflow> {
    const res = await request<{ workflow: Workflow }>('/api/workflows', {
      method: 'POST',
      ...jsonBody(input),
    });
    return res.workflow;
  },

  async saveWorkflow(id: string, patch: Partial<WorkflowInput>): Promise<Workflow> {
    const res = await request<{ workflow: Workflow }>(`/api/workflows/${encodeURIComponent(id)}`, {
      method: 'PUT',
      ...jsonBody(patch),
    });
    return res.workflow;
  },

  async deleteWorkflow(id: string): Promise<void> {
    await request(`/api/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async duplicateWorkflow(id: string): Promise<Workflow> {
    const res = await request<{ workflow: Workflow }>(
      `/api/workflows/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST' },
    );
    return res.workflow;
  },

  async runWorkflow(
    id: string,
    payload: { triggerData?: Record<string, unknown>; startNodeId?: string; triggerNodeId?: string } = {},
  ): Promise<Execution> {
    const res = await request<{ execution: Execution }>(
      `/api/workflows/${encodeURIComponent(id)}/run`,
      { method: 'POST', ...jsonBody(payload) },
    );
    return res.execution;
  },

  async listVersions(id: string): Promise<WorkflowVersionSummary[]> {
    const res = await request<{ versions: WorkflowVersionSummary[] }>(
      `/api/workflows/${encodeURIComponent(id)}/versions`,
    );
    return res.versions;
  },

  async getVersion(id: string, versionId: string): Promise<WorkflowVersion> {
    const res = await request<{ version: WorkflowVersion }>(
      `/api/workflows/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,
    );
    return res.version;
  },

  async restoreVersion(id: string, versionId: string): Promise<Workflow> {
    const res = await request<{ workflow: Workflow }>(
      `/api/workflows/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' },
    );
    return res.workflow;
  },

  async retryExecution(id: string): Promise<Execution> {
    const res = await request<{ execution: Execution }>(
      `/api/executions/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    );
    return res.execution;
  },

  async listWorkflowExecutions(id: string, limit = 25): Promise<ExecutionSummary[]> {
    const res = await request<{ executions: ExecutionSummary[] }>(
      `/api/workflows/${encodeURIComponent(id)}/executions${queryString({ limit })}`,
    );
    return res.executions;
  },

  async clearWorkflowExecutions(id: string): Promise<void> {
    await request(`/api/workflows/${encodeURIComponent(id)}/executions`, { method: 'DELETE' });
  },

  async listFolders(): Promise<WorkflowFolder[]> {
    const res = await request<{ folders: WorkflowFolder[] }>('/api/folders');
    return res.folders;
  },

  async createFolder(name: string): Promise<WorkflowFolder> {
    const res = await request<{ folder: WorkflowFolder }>('/api/folders', {
      method: 'POST',
      ...jsonBody({ name }),
    });
    return res.folder;
  },

  async renameFolder(id: string, name: string): Promise<WorkflowFolder> {
    const res = await request<{ folder: WorkflowFolder }>(`/api/folders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      ...jsonBody({ name }),
    });
    return res.folder;
  },

  async deleteFolder(id: string): Promise<void> {
    await request(`/api/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async listCustomNodes(): Promise<CustomNodeDef[]> {
    const res = await request<{ nodes: CustomNodeDef[] }>('/api/custom-nodes');
    return res.nodes;
  },

  async createCustomNode(def: CustomNodeDef): Promise<CustomNodeDef> {
    const res = await request<{ node: CustomNodeDef }>('/api/custom-nodes', {
      method: 'POST',
      ...jsonBody(def),
    });
    return res.node;
  },

  async updateCustomNode(id: string, def: CustomNodeDef): Promise<CustomNodeDef> {
    const res = await request<{ node: CustomNodeDef }>(`/api/custom-nodes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      ...jsonBody(def),
    });
    return res.node;
  },

  async deleteCustomNode(id: string): Promise<void> {
    await request(`/api/custom-nodes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async listExecutions(filters: ExecutionFilters = {}): Promise<ExecutionSummary[]> {
    const res = await request<{ executions: ExecutionSummary[] }>(
      `/api/executions${queryString({ ...filters })}`,
    );
    return res.executions;
  },

  async getExecution(id: string): Promise<Execution> {
    const res = await request<{ execution: Execution }>(`/api/executions/${encodeURIComponent(id)}`);
    return res.execution;
  },

  async getRetention(): Promise<RetentionSettings> {
    const res = await request<{ retention: RetentionSettings }>('/api/retention');
    return res.retention;
  },

  async updateRetention(
    patch: Partial<RetentionSettings>,
  ): Promise<{ retention: RetentionSettings; removed: number }> {
    return request<{ retention: RetentionSettings; removed: number }>('/api/retention', {
      method: 'PUT',
      ...jsonBody(patch),
    });
  },

  async listCredentials(): Promise<CredentialMeta[]> {
    const res = await request<{ credentials: CredentialMeta[] }>('/api/credentials');
    return res.credentials;
  },

  async createCredential(input: {
    name: string;
    type: CredentialType;
    data: CredentialData;
  }): Promise<CredentialMeta> {
    const res = await request<{ credential: CredentialMeta }>('/api/credentials', {
      method: 'POST',
      ...jsonBody(input),
    });
    return res.credential;
  },

  async deleteCredential(id: string): Promise<void> {
    await request(`/api/credentials/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async testCredential(id: string): Promise<{ ok: boolean; message: string }> {
    return request(`/api/credentials/${encodeURIComponent(id)}/test`, { method: 'POST' });
  },

  async listAiModels(input: { provider: string; credentialId?: string }): Promise<AiModelsResponse> {
    const payload: Record<string, unknown> = { provider: input.provider };
    if (input.credentialId) payload.credentialId = input.credentialId;
    return request<AiModelsResponse>('/api/ai/models', { method: 'POST', ...jsonBody(payload) });
  },

  async listVariables(): Promise<Variable[]> {
    const res = await request<{ variables: Variable[] }>('/api/variables');
    return res.variables;
  },

  async saveVariable(input: { name: string; value: string }): Promise<Variable> {
    const res = await request<{ variable: Variable }>('/api/variables', {
      method: 'POST',
      ...jsonBody(input),
    });
    return res.variable;
  },

  async updateVariable(id: string, input: { name: string; value: string }): Promise<Variable> {
    const res = await request<{ variable: Variable }>(`/api/variables/${encodeURIComponent(id)}`, {
      method: 'PUT',
      ...jsonBody(input),
    });
    return res.variable;
  },

  async deleteVariable(id: string): Promise<void> {
    await request(`/api/variables/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async listApiKeys(): Promise<ApiKeyMeta[]> {
    const res = await request<{ keys: ApiKeyMeta[] }>('/api/api-keys');
    return res.keys;
  },

  async createApiKey(
    name: string,
    options: { scopes?: ApiKeyScope[]; expiresInDays?: number | null } = {},
  ): Promise<ApiKeyCreated> {
    const payload: Record<string, unknown> = { name };
    if (options.scopes !== undefined) payload.scopes = options.scopes;
    if (options.expiresInDays !== undefined) payload.expiresInDays = options.expiresInDays;
    return request<ApiKeyCreated>('/api/api-keys', { method: 'POST', ...jsonBody(payload) });
  },

  async deleteApiKey(id: string): Promise<void> {
    await request(`/api/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getPublicForm(path: string): Promise<PublicForm> {
    const res = await request<{ form: PublicForm }>(`/api/forms/${encodeURIComponent(path)}`);
    return res.form;
  },

  submitPublicForm(
    path: string,
    values: Record<string, unknown>,
  ): Promise<{ ok: boolean; message?: string; executionId?: string }> {
    return request(`/api/forms/${encodeURIComponent(path)}`, { method: 'POST', ...jsonBody(values) });
  },

  async getPublicChat(path: string): Promise<PublicChat> {
    const res = await request<{ chat: PublicChat }>(`/api/chat/${encodeURIComponent(path)}`);
    return res.chat;
  },

  sendPublicChat(
    path: string,
    payload: { message: string; sessionId?: string; history?: { role: 'user' | 'assistant'; content: string }[] },
  ): Promise<{ ok: boolean; reply: string; sessionId: string; executionId: string }> {
    return request(`/api/chat/${encodeURIComponent(path)}`, { method: 'POST', ...jsonBody(payload) });
  },

  async listWebhookLog(filters: WebhookLogFilters = {}): Promise<WebhookLogEntry[]> {
    const params = new URLSearchParams();
    if (filters.path) params.set('path', filters.path);
    if (filters.outcome) params.set('outcome', filters.outcome);
    if (filters.limit !== undefined) params.set('limit', String(filters.limit));
    const query = params.toString();
    const res = await request<{ entries: WebhookLogEntry[] }>(
      `/api/webhook-log${query ? `?${query}` : ''}`,
    );
    return res.entries;
  },

  async clearWebhookLog(): Promise<void> {
    await request('/api/webhook-log', { method: 'DELETE' });
  },

  async replayWebhookLog(id: string): Promise<{ entry: WebhookLogEntry; execution: Execution }> {
    return request(`/api/webhook-log/${encodeURIComponent(id)}/replay`, { method: 'POST' });
  },

  async listAuditLog(filters: AuditLogFilters = {}): Promise<AuditLogEntry[]> {
    const params = new URLSearchParams();
    if (filters.event) params.set('event', filters.event);
    if (filters.outcome) params.set('outcome', filters.outcome);
    if (filters.limit !== undefined) params.set('limit', String(filters.limit));
    const query = params.toString();
    const res = await request<{ entries: AuditLogEntry[] }>(
      `/api/audit-log${query ? `?${query}` : ''}`,
    );
    return res.entries;
  },
};
