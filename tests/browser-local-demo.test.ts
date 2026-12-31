import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserBackend } from '../src/lib/browser/backend';
import { startBrowserScheduler } from '../src/lib/browser/scheduler';
import { memoryStorage } from '../src/lib/browser/store';
import type {
  ApiKeyCreated,
  ApiKeyMeta,
  CredentialMeta,
  Execution,
  Workflow,
  WorkflowNode,
} from '../shared/types';

function makeBackend() {
  const storage = memoryStorage();
  return { storage, backend: new BrowserBackend(storage) };
}

function headerValue(init: RequestInit | undefined, name: string): string {
  const headers = init?.headers;
  if (!headers) return '';
  if (headers instanceof Headers) return headers.get(name) ?? '';
  if (Array.isArray(headers)) {
    const entry = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return entry?.[1] ?? '';
  }
  const record = headers as Record<string, string>;
  const key = Object.keys(record).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? record[key] : '';
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

async function createActiveWorkflow(
  backend: BrowserBackend,
  name: string,
  nodes: WorkflowNode[],
  edges: Workflow['edges'] = [],
  active = true,
): Promise<Workflow> {
  const created = (await backend.request('POST', '/api/workflows', {
    name,
    workflow: { nodes, edges },
  })) as { workflow: Workflow };
  if (active) {
    const saved = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, { active: true })) as {
      workflow: Workflow;
    };
    return saved.workflow;
  }
  return created.workflow;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('browser local connections', () => {
  it('stores, lists, and deletes saved provider keys without leaking them in responses', async () => {
    const { storage, backend } = makeBackend();
    const created = (await backend.request('POST', '/api/credentials', {
      name: 'OpenAI key',
      type: 'ai-openai',
      data: { apiKey: 'sk-local-secret-9876', baseUrl: 'https://api.openai.test/v1' },
    })) as { credential: CredentialMeta };
    expect(created.credential).toMatchObject({ name: 'OpenAI key', type: 'ai-openai', hint: '••••9876' });
    expect(JSON.stringify(created)).not.toContain('sk-local-secret');

    const httpCred = (await backend.request('POST', '/api/credentials', {
      name: 'CRM headers',
      type: 'http',
      data: { headers: { 'X-CRM-Key': 'crm-secret-value' } },
    })) as { credential: CredentialMeta };
    expect(httpCred.credential.hint).toBe('1 header');

    const list = (await backend.request('GET', '/api/credentials')) as { credentials: CredentialMeta[] };
    expect(list.credentials).toHaveLength(2);
    expect(JSON.stringify(list)).not.toContain('sk-local-secret');
    expect(JSON.stringify(list)).not.toContain('crm-secret-value');
    expect('data' in list.credentials[0]).toBe(false);

    const tested = (await backend.request('POST', `/api/credentials/${httpCred.credential.id}/test`, {})) as {
      ok: boolean;
      message: string;
    };
    expect(tested.ok).toBe(true);
    expect(tested.message).toMatch(/Headers are attached/);

    const reloaded = new BrowserBackend(storage);
    const again = (await reloaded.request('GET', '/api/credentials')) as { credentials: CredentialMeta[] };
    expect(again.credentials).toHaveLength(2);

    await expect(
      backend.request('POST', '/api/credentials', { name: 'Bad', type: 'ai-openai', data: {} }),
    ).rejects.toMatchObject({ status: 400 });
    await backend.request('DELETE', `/api/credentials/${created.credential.id}`);
    await expect(backend.request('DELETE', `/api/credentials/${created.credential.id}`)).rejects.toMatchObject({
      status: 404,
    });
    expect(((await backend.request('GET', '/api/credentials')) as { credentials: CredentialMeta[] }).credentials).toHaveLength(1);
  });

  it('tests an OpenAI-compatible connection with a local fetch mock', async () => {
    const { backend } = makeBackend();
    const fetchMock = vi.fn(async () => jsonResponse({ choices: [{ message: { content: 'ready' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const cred = (await backend.request('POST', '/api/credentials', {
      name: 'OpenAI test',
      type: 'ai-openai',
      data: { apiKey: 'sk-test-secret-abcd', baseUrl: 'https://api.openai.test/v1' },
    })) as { credential: CredentialMeta };
    const result = (await backend.request('POST', `/api/credentials/${cred.credential.id}/test`, {})) as {
      ok: boolean;
      message: string;
    };
    expect(result.ok).toBe(true);
    expect(result.message).toContain('ready');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toBe('https://api.openai.test/v1/chat/completions');
    expect(headerValue(init, 'authorization')).toBe('Bearer sk-test-secret-abcd');
    expect(JSON.stringify(result)).not.toContain('sk-test-secret');
  });

  it('uses saved provider keys in AI nodes and saved header keys in HTTP nodes', async () => {
    const { backend } = makeBackend();
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes('/chat/completions')) {
        return jsonResponse({ choices: [{ message: { content: 'Hello from local model' } }] });
      }
      return jsonResponse({ ok: true, source: 'crm' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const aiCred = (await backend.request('POST', '/api/credentials', {
      name: 'OpenAI test',
      type: 'ai-openai',
      data: { apiKey: 'sk-ai-secret-abcd', baseUrl: 'https://api.openai.test/v1' },
    })) as { credential: CredentialMeta };
    const aiWorkflow = await createActiveWorkflow(
      backend,
      'AI local',
      [
        { id: 'trigger', type: 'trigger.manual', name: 'Manual', position: { x: 0, y: 0 }, config: {} },
        {
          id: 'agent',
          type: 'ai.agent',
          name: 'Ask model',
          position: { x: 260, y: 0 },
          config: {
            provider: 'openai',
            credentialId: aiCred.credential.id,
            model: 'test-model',
            prompt: 'Say hello',
            outputField: 'reply',
          },
        },
      ],
      [{ id: 'e1', source: 'trigger', sourceHandle: 'main', target: 'agent', targetHandle: 'main' }],
      false,
    );
    const aiRun = (await backend.request('POST', `/api/workflows/${aiWorkflow.id}/run`, {})) as {
      execution: Execution;
    };
    expect(aiRun.execution.status).toBe('success');
    expect(JSON.stringify(aiRun.execution.output)).toContain('Hello from local model');
    const aiCall = calls.find((call) => call.url.includes('/chat/completions'));
    expect(aiCall?.url).toBe('https://api.openai.test/v1/chat/completions');
    expect(headerValue(aiCall?.init, 'authorization')).toBe('Bearer sk-ai-secret-abcd');

    const httpCred = (await backend.request('POST', '/api/credentials', {
      name: 'CRM headers',
      type: 'http',
      data: { headers: { 'X-CRM-Key': 'crm-secret-value' } },
    })) as { credential: CredentialMeta };
    const httpWorkflow = await createActiveWorkflow(
      backend,
      'HTTP local',
      [
        { id: 'trigger', type: 'trigger.manual', name: 'Manual', position: { x: 0, y: 0 }, config: {} },
        {
          id: 'http',
          type: 'core.http',
          name: 'Call CRM',
          position: { x: 260, y: 0 },
          config: {
            method: 'GET',
            url: 'https://crm.test/leads',
            headers: [],
            query: [],
            credentialId: httpCred.credential.id,
          },
        },
      ],
      [{ id: 'e1', source: 'trigger', sourceHandle: 'main', target: 'http', targetHandle: 'main' }],
      false,
    );
    const httpRun = (await backend.request('POST', `/api/workflows/${httpWorkflow.id}/run`, {})) as {
      execution: Execution;
    };
    expect(httpRun.execution.status).toBe('success');
    const httpCall = calls.find((call) => call.url === 'https://crm.test/leads');
    expect(headerValue(httpCall?.init, 'X-CRM-Key')).toBe('crm-secret-value');
    expect(JSON.stringify(httpRun.execution.output)).toContain('crm');
  });
});

describe('browser local API keys and API v1', () => {
  it('stores only a hash, shows the key once, and protects local API v1', async () => {
    const { storage, backend } = makeBackend();
    await backend.request('GET', '/api/workflows');
    const created = (await backend.request('POST', '/api/api-keys', { name: 'Local script' })) as ApiKeyCreated;
    expect(created.key).toMatch(/^trm_/);
    expect(created.meta.prefix).toBe(created.key.slice(0, 12));
    expect(storage.getItem('terressamation.browser.v1') ?? '').not.toContain(created.key);

    const list = (await backend.request('GET', '/api/api-keys')) as { keys: ApiKeyMeta[] };
    expect(list.keys.map((key) => key.name)).toEqual(['Local script']);

    await expect(backend.request('GET', '/api/v1/workflows')).rejects.toMatchObject({ status: 401 });
    await expect(
      backend.request('GET', '/api/v1/workflows', undefined, { headers: { Authorization: 'Bearer trm_wrong' } }),
    ).rejects.toMatchObject({ status: 401 });

    const bearer = (await backend.request('GET', '/api/v1/workflows', undefined, {
      headers: { Authorization: `Bearer ${created.key}` },
    })) as { workflows: Workflow[] };
    expect(bearer.workflows.length).toBeGreaterThanOrEqual(2);

    const xKey = (await backend.request('GET', '/api/v1', undefined, {
      headers: { 'X-API-Key': created.key },
    })) as { version: string; endpoints: string[] };
    expect(xKey.version).toBe('v1');
    expect(xKey.endpoints).toContain('GET /api/v1/workflows');

    const made = (await backend.request(
      'POST',
      '/api/v1/workflows',
      { templateId: 'review-responder' },
      { headers: { Authorization: `Bearer ${created.key}` } },
    )) as { workflow: Workflow };
    expect(made.workflow.name).toBeTruthy();
    const ran = (await backend.request(
      'POST',
      `/api/v1/workflows/${made.workflow.id}/run`,
      { triggerData: { note: 'Hello' } },
      { headers: { Authorization: `Bearer ${created.key}` } },
    )) as { execution: Execution };
    expect(ran.execution.status).toBe('success');

    const executions = (await backend.request('GET', '/api/v1/executions', undefined, {
      headers: { Authorization: `Bearer ${created.key}` },
    })) as { executions: unknown[] };
    expect(executions.executions.length).toBeGreaterThan(0);

    const nodes = (await backend.request('GET', '/api/v1/nodes', undefined, {
      headers: { Authorization: `Bearer ${created.key}` },
    })) as { nodes: unknown[] };
    expect(nodes.nodes.length).toBeGreaterThan(50);
    const templates = (await backend.request('GET', '/api/v1/templates', undefined, {
      headers: { Authorization: `Bearer ${created.key}` },
    })) as { templates: unknown[] };
    expect(templates.templates.length).toBeGreaterThan(0);

    await backend.request('DELETE', `/api/api-keys/${created.meta.id}`);
    await expect(
      backend.request('GET', '/api/v1/workflows', undefined, { headers: { Authorization: `Bearer ${created.key}` } }),
    ).rejects.toMatchObject({ status: 401 });
  });
});

describe('browser local webhooks, forms, and chat', () => {
  it('runs active webhooks only, checks method and auth, and redacts auth headers', async () => {
    const { backend } = makeBackend();
    const workflow = await createActiveWorkflow(
      backend,
      'Local hook',
      [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'Hook',
          position: { x: 0, y: 0 },
          config: {
            path: 'local-hook',
            method: 'POST',
            auth: 'header',
            authHeader: 'X-Hook-Secret',
            authToken: 'hook-secret-123',
          },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Mark',
          position: { x: 260, y: 0 },
          config: { fields: [{ name: 'seen', value: 'yes' }] },
        },
      ],
      [{ id: 'e1', source: 'hook', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
    );
    expect(workflow.active).toBe(true);

    await expect(backend.request('POST', '/api/webhooks/local-hook', { hello: 'world' })).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      backend.request('POST', '/api/webhooks/local-hook', { hello: 'world' }, { headers: { 'X-Hook-Secret': 'wrong' } }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      backend.request('GET', '/api/webhooks/local-hook', undefined, { headers: { 'X-Hook-Secret': 'hook-secret-123' } }),
    ).rejects.toMatchObject({ status: 405 });

    const ok = (await backend.request('POST', '/api/webhooks/local-hook', { hello: 'world' }, {
      headers: { 'X-Hook-Secret': 'hook-secret-123', 'X-Trace': 'trace-1' },
    })) as { ok: boolean; executionId: string; message: string };
    expect(ok.ok).toBe(true);
    expect(ok.executionId).toBeTruthy();

    const detail = (await backend.request('GET', `/api/executions/${ok.executionId}`)) as { execution: Execution };
    expect(detail.execution.mode).toBe('webhook');
    expect(detail.execution.status).toBe('success');
    expect(JSON.stringify(detail.execution)).not.toContain('hook-secret-123');
    const triggerOutput = detail.execution.steps[0]?.output?.main?.[0]?.json as {
      headers?: Record<string, string>;
    };
    expect(triggerOutput.headers?.['x-hook-secret']).toBe('[redacted]');
    expect(triggerOutput.headers?.['x-trace']).toBe('trace-1');

    const openHook = await createActiveWorkflow(
      backend,
      'Open hook',
      [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'Hook',
          position: { x: 0, y: 0 },
          config: { path: 'open-hook', method: 'ANY', auth: 'none' },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Mark',
          position: { x: 260, y: 0 },
          config: { fields: [{ name: 'ok', value: 'true' }] },
        },
      ],
      [{ id: 'e1', source: 'hook', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
    );
    expect(openHook.active).toBe(true);
    await backend.request('PATCH', '/api/webhooks/open-hook?source=local', { ping: true });
    await expect(backend.request('POST', '/api/webhooks/draft-hook', {})).rejects.toMatchObject({ status: 404 });

    const draft = await createActiveWorkflow(
      backend,
      'Draft hook',
      [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'Hook',
          position: { x: 0, y: 0 },
          config: { path: 'draft-hook', method: 'POST', auth: 'none' },
        },
      ],
      [],
      false,
    );
    expect(draft.active).toBe(false);
    await expect(backend.request('POST', '/api/webhooks/draft-hook', {})).rejects.toMatchObject({ status: 404 });
  });

  it('serves active local forms and chat pages and blocks drafts', async () => {
    const { backend } = makeBackend();
    const formWorkflow = await createActiveWorkflow(
      backend,
      'Local form',
      [
        {
          id: 'form',
          type: 'trigger.form',
          name: 'Form',
          position: { x: 0, y: 0 },
          config: {
            path: 'local-form',
            title: 'Local form',
            fields: [{ name: 'email', label: 'Email', type: 'email', required: true }],
          },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Save',
          position: { x: 260, y: 0 },
          config: { fields: [{ name: 'saved', value: 'yes' }] },
        },
      ],
      [{ id: 'e1', source: 'form', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
    );
    const form = (await backend.request('GET', '/api/forms/local-form')) as {
      form: { title: string; workflowName: string; fields: unknown[] };
    };
    expect(form.form.title).toBe('Local form');
    expect(form.form.workflowName).toBe('Local form');
    const submitted = (await backend.request('POST', '/api/forms/local-form', { email: 'a@example.com' })) as {
      ok: boolean;
      executionId: string;
    };
    expect(submitted.ok).toBe(true);
    const formRun = (await backend.request('GET', `/api/executions/${submitted.executionId}`)) as {
      execution: Execution;
    };
    expect(formRun.execution.mode).toBe('form');
    await backend.request('PUT', `/api/workflows/${formWorkflow.id}`, { active: false });
    await expect(backend.request('GET', '/api/forms/local-form')).rejects.toMatchObject({ status: 404 });

    const chatWorkflow = await createActiveWorkflow(
      backend,
      'Local chat',
      [
        {
          id: 'chat',
          type: 'trigger.chat',
          name: 'Chat',
          position: { x: 0, y: 0 },
          config: { path: 'local-chat', title: 'Local chat', greeting: 'Hello there' },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Reply',
          position: { x: 260, y: 0 },
          config: { fields: [{ name: 'reply', value: 'Local reply' }] },
        },
      ],
      [{ id: 'e1', source: 'chat', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
    );
    const chat = (await backend.request('GET', '/api/chat/local-chat')) as {
      chat: { title: string; greeting: string };
    };
    expect(chat.chat).toMatchObject({ title: 'Local chat', greeting: 'Hello there' });
    const reply = (await backend.request('POST', '/api/chat/local-chat', { message: 'Hi' })) as {
      ok: boolean;
      reply: string;
      executionId: string;
    };
    expect(reply.ok).toBe(true);
    expect(reply.reply).toBe('Local reply');
    await backend.request('PUT', `/api/workflows/${chatWorkflow.id}`, { active: false });
    await expect(backend.request('GET', '/api/chat/local-chat')).rejects.toMatchObject({ status: 404 });
    await expect(backend.request('POST', '/api/chat/local-chat', { message: 'Hi' })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('browser local scheduler', () => {
  it('runs due schedule triggers once, ignores drafts, and clears removed triggers', async () => {
    const { backend } = makeBackend();
    const workflow = await createActiveWorkflow(
      backend,
      'Every minute',
      [
        {
          id: 'schedule',
          type: 'trigger.schedule',
          name: 'Schedule',
          position: { x: 0, y: 0 },
          config: { frequency: 'minutes', interval: 1 },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Tick',
          position: { x: 260, y: 0 },
          config: { fields: [{ name: 'tick', value: 'yes' }] },
        },
      ],
      [{ id: 'e1', source: 'schedule', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
    );
    await createActiveWorkflow(
      backend,
      'Draft schedule',
      [
        {
          id: 'schedule',
          type: 'trigger.schedule',
          name: 'Schedule',
          position: { x: 0, y: 0 },
          config: { frequency: 'minutes', interval: 1 },
        },
      ],
      [],
      false,
    );

    const t0 = new Date('2026-12-31T10:00:00.000Z');
    let current = t0;
    const scheduler = startBrowserScheduler({ manual: true, backend, now: () => current });
    const scheduledRuns = () =>
      backend.getStore().listExecutions({ workflowId: workflow.id, mode: 'schedule', limit: 50 });

    await scheduler.tick();
    expect(backend.getStore().getScheduleState()[`${workflow.id}:schedule`]).toBe(t0.toISOString());
    expect(scheduledRuns()).toHaveLength(0);

    current = new Date(t0.getTime() + 59_000);
    await scheduler.tick();
    expect(scheduledRuns()).toHaveLength(0);

    current = new Date(t0.getTime() + 61_000);
    await scheduler.tick();
    expect(scheduledRuns()).toHaveLength(1);
    expect(backend.getStore().getScheduleState()[`${workflow.id}:schedule`]).toBe(current.toISOString());

    await scheduler.tick();
    expect(scheduledRuns()).toHaveLength(1);

    await backend.request('PUT', `/api/workflows/${workflow.id}`, { active: false });
    current = new Date(t0.getTime() + 200_000);
    await scheduler.tick();
    expect(scheduledRuns()).toHaveLength(1);
    expect(backend.getStore().getScheduleState()[`${workflow.id}:schedule`]).toBeUndefined();
    scheduler.stop();
  });
});
