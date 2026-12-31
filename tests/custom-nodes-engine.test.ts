import { describe, expect, it } from 'vitest';
import type { CustomNodeDef, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function baseDef(overrides: Partial<CustomNodeDef> = {}): CustomNodeDef {
  return {
    id: 'my-api',
    name: 'My API',
    description: '',
    method: 'GET',
    url: 'https://api.example.com/items/{itemId}',
    fields: [
      { key: 'itemId', label: 'Item ID' },
      { key: 'query', label: 'Query' },
      { key: 'trace', label: 'Trace' },
      { key: 'title', label: 'Title' },
      { key: 'count', label: 'Count', type: 'number' },
      { key: 'flag', label: 'Flag', type: 'boolean' },
    ],
    ...overrides,
  };
}

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function captureFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const raw = init.headers as Record<string, string>;
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = value;
    }
    const call: CapturedCall = {
      url: String(input),
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function runCustom(
  def: CustomNodeDef,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  sequence += 1;
  const trigger: WorkflowNode = {
    id: `t${sequence}`,
    type: 'trigger.manual',
    name: 'Start',
    position: { x: 0, y: 80 },
    config: { samplePayload: JSON.stringify(triggerData) },
  };
  const action: WorkflowNode = {
    id: `c${sequence}`,
    type: `custom.${def.id}`,
    name: def.name,
    position: { x: 260, y: 80 },
    config,
    customDef: def,
  };
  const edge: WorkflowEdge = {
    id: `e${sequence}`,
    source: trigger.id,
    target: action.id,
    sourceHandle: 'main',
    targetHandle: 'main',
  };
  const workflow: Workflow = {
    id: 'wf_custom',
    name: 'Custom node test',
    description: '',
    nodes: [trigger, action],
    edges: [edge],
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

function actionStep(execution: Awaited<ReturnType<typeof runWorkflow>>) {
  const step = execution.steps.find((entry) => entry.nodeType.startsWith('custom.'));
  if (!step) throw new Error('Missing custom node step');
  return step;
}

describe('custom API node execution', () => {
  it('GET fills the URL and query from fields, sends a bearer token, and emits resultKey rows', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ data: { items: [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }] } }),
    );
    const def = baseDef({
      headers: '{"X-Trace": "{trace}", "Accept": "application/json"}',
      query: '{"q": "{query}", "who": "{{ $json.name }}", "tag": ["a", "b"]}',
      auth: 'bearer',
      resultKey: 'data.items',
    });
    const execution = await runCustom(
      def,
      { token: 'secret-token', itemId: 'a b/c', query: 'hello world', trace: 't-1' },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    const call = calls[0];
    expect(call.method).toBe('GET');
    expect(call.url).toBe('https://api.example.com/items/a%20b%2Fc?q=hello+world&who=Ada&tag=a&tag=b');
    expect(call.headers.authorization).toBe('Bearer secret-token');
    expect(call.headers['x-trace']).toBe('t-1');
    expect(call.headers.accept).toBe('application/json');
    expect(call.body).toBeUndefined();

    const output = actionStep(execution).output.main;
    expect(output).toHaveLength(2);
    expect(output[0].json).toEqual({ id: 1, name: 'One' });
    expect(output[1].json).toEqual({ id: 2, name: 'Two' });
  });

  it('uses a header token with a custom header name and wraps an object response', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ ok: true, id: 42 }));
    const def = baseDef({
      method: 'GET',
      url: 'https://api.example.com/items',
      auth: 'header',
      authHeader: 'X-Custom-Key',
      fields: [],
    });
    const execution = await runCustom(def, { token: 'header-secret' }, fetchImpl);

    expect(execution.status).toBe('success');
    expect(calls[0].headers['x-custom-key']).toBe('header-secret');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(actionStep(execution).output.main[0].json).toEqual({ ok: true, id: 42, _http: { statusCode: 200 } });
  });

  it('sends basic auth and a form body for POST', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ created: true }));
    const def = baseDef({
      method: 'POST',
      url: 'https://api.example.com/items',
      contentType: 'form',
      body: '{"title": "{title}", "count": "{count}", "flag": "{flag}", "note": "Hi {{ $json.name }}"}',
      auth: 'basic',
      fields: [
        { key: 'title', label: 'Title' },
        { key: 'count', label: 'Count', type: 'number' },
        { key: 'flag', label: 'Flag', type: 'boolean' },
      ],
    });
    const execution = await runCustom(def, { username: 'ada', password: 'p@ss', title: 'New item', count: 3, flag: true }, fetchImpl);

    expect(execution.status).toBe('success');
    const call = calls[0];
    expect(call.method).toBe('POST');
    expect(call.headers.authorization).toBe(`Basic ${btoa('ada:p@ss')}`);
    expect(call.headers['content-type']).toBe('application/x-www-form-urlencoded');
    const params = new URLSearchParams(call.body);
    expect(params.get('title')).toBe('New item');
    expect(params.get('count')).toBe('3');
    expect(params.get('flag')).toBe('true');
    expect(params.get('note')).toBe('Hi Ada');
    expect(actionStep(execution).output.main[0].json).toEqual({ created: true, _http: { statusCode: 200 } });
  });

  it('POST JSON keeps typed field values, resolves expressions, and returns a single result object', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ data: { id: 'rec_1', total: 12 } }));
    const def = baseDef({
      method: 'POST',
      url: 'https://api.example.com/items',
      contentType: 'json',
      body: '{"title": "{title}", "count": "{count}", "flag": "{flag}", "note": "Hi {{ $json.name }}", "raw": "{{ $json.name }}"}',
      auth: 'bearer',
      resultKey: 'data',
      fields: [
        { key: 'title', label: 'Title' },
        { key: 'count', label: 'Count', type: 'number' },
        { key: 'flag', label: 'Flag', type: 'boolean' },
      ],
    });
    const execution = await runCustom(def, { token: 'tok', title: 'New "item"', count: 3, flag: true }, fetchImpl);

    expect(execution.status).toBe('success');
    const call = calls[0];
    expect(call.headers['content-type']).toBe('application/json');
    expect(call.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(call.body ?? '')).toEqual({
      title: 'New "item"',
      count: 3,
      flag: true,
      note: 'Hi Ada',
      raw: 'Ada',
    });
    expect(actionStep(execution).output.main[0].json).toEqual({ id: 'rec_1', total: 12, _http: { statusCode: 200 } });
  });

  it('sends DELETE without a body and returns an array response as data without resultKey', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse([{ id: 1 }, { id: 2 }]));
    const def = baseDef({
      method: 'DELETE',
      url: 'https://api.example.com/items/{itemId}',
      contentType: 'json',
      body: '{"should": "be ignored"}',
      fields: [{ key: 'itemId', label: 'Item ID' }],
    });
    const execution = await runCustom(def, { itemId: 'abc' }, fetchImpl);

    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('DELETE');
    expect(calls[0].body).toBeUndefined();
    expect(actionStep(execution).output.main).toHaveLength(1);
    expect(actionStep(execution).output.main[0].json).toEqual({ data: [{ id: 1 }, { id: 2 }], _http: { statusCode: 200 } });
  });

  it('returns one summary item when a resultKey array is empty', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({ data: { items: [] } }));
    const def = baseDef({ url: 'https://api.example.com/items', resultKey: 'data.items', fields: [] });
    const execution = await runCustom(def, {}, fetchImpl);
    expect(execution.status).toBe('success');
    expect(actionStep(execution).output.main[0].json).toEqual({ count: 0, items: [], _http: { statusCode: 200 } });
  });

  it('fails with a clear message when the token is missing', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ ok: true }));
    const def = baseDef({ url: 'https://api.example.com/items', auth: 'bearer', fields: [] });
    const execution = await runCustom(def, {}, fetchImpl);
    expect(execution.status).toBe('error');
    expect(calls).toHaveLength(0);
    expect(execution.error).toMatch(/needs an API token/);
  });

  it('fails with a clear message when the definition is missing', async () => {
    const trigger: WorkflowNode = {
      id: 't1',
      type: 'trigger.manual',
      name: 'Start',
      position: { x: 0, y: 80 },
      config: {},
    };
    const orphan: WorkflowNode = {
      id: 'c1',
      type: 'custom.my-api',
      name: 'Orphan',
      position: { x: 260, y: 80 },
      config: {},
    };
    const workflow: Workflow = {
      id: 'wf_orphan',
      name: 'Orphan',
      description: '',
      nodes: [trigger, orphan],
      edges: [{ id: 'e1', source: 't1', target: 'c1', sourceHandle: 'main', targetHandle: 'main' }],
      active: false,
      tags: [],
      settings: { errorMode: 'stop' },
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    };
    const { fetchImpl } = captureFetch(() => jsonResponse({ ok: true }));
    const execution = await runWorkflow(workflow, { fetchImpl });
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/no definition/);
  });

  it('rejects bad headers JSON before any request', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ ok: true }));
    const def = baseDef({ headers: 'not-json', url: 'https://api.example.com/items', fields: [] });
    const execution = await runCustom(def, {}, fetchImpl);
    expect(execution.status).toBe('error');
    expect(calls).toHaveLength(0);
    expect(execution.error).toMatch(/Headers must be a JSON object/);
  });

  it('reports HTTP errors with status and detail', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({ error: 'nope' }, 422, 'Unprocessable Entity'));
    const def = baseDef({ url: 'https://api.example.com/items', fields: [] });
    const execution = await runCustom(def, {}, fetchImpl);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/My API failed \(HTTP 422 Unprocessable Entity\): /);
    expect(execution.error).toMatch(/nope/);
  });
});
