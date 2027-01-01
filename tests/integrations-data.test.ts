import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[], settings: WorkflowSettings = {}): Workflow {
  return {
    id: 'wf_data_integration',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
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
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Data integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

describe('Supabase', () => {
  const base = {
    operation: 'selectRows',
    projectUrl: 'https://demo.supabase.co',
    token: 'sb-anon-key',
  };

  it('selects rows with the apikey header and query parameters', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse([{ id: 1, name: 'Ada' }, { id: 2, name: 'Grace' }]));
    const execution = await runIntegrationNode(
      'app.supabase',
      { ...base, table: 'leads', select: 'id,name', order: 'id.desc', limit: 5 },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://demo.supabase.co/rest/v1/leads');
    expect(url.searchParams.get('select')).toBe('id,name');
    expect(url.searchParams.get('order')).toBe('id.desc');
    expect(url.searchParams.get('limit')).toBe('5');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.apikey).toBe('sb-anon-key');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(stepOutput(execution, 'app.supabase').output.main.map((item) => item.json.name)).toEqual(['Ada', 'Grace']);
  });

  it('inserts rows from JSON and deletes with a filter', async () => {
    const insert = captureFetch(() => jsonResponse([{ id: 3, name: 'Ada', email: 'ada@example.com' }]));
    const inserted = await runIntegrationNode(
      'app.supabase',
      { ...base, operation: 'insertRows', table: 'leads', rows: '[{"name":"Ada","email":"ada@example.com"}]' },
      insert.fetchImpl,
    );
    expect(inserted.status).toBe('success');
    expect(insert.calls[0].method).toBe('POST');
    expect(insert.calls[0].url).toBe('https://demo.supabase.co/rest/v1/leads');
    expect(insert.calls[0].headers.prefer).toBe('return=representation');
    expect(insert.calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(insert.calls[0].body ?? 'null')).toEqual([{ name: 'Ada', email: 'ada@example.com' }]);
    expect(stepOutput(inserted, 'app.supabase').output.main[0].json.id).toBe(3);

    const del = captureFetch(() => jsonResponse([{ id: 1 }]));
    const deleted = await runIntegrationNode(
      'app.supabase',
      { ...base, operation: 'deleteRows', table: 'leads', id: 'eq.1' },
      del.fetchImpl,
    );
    expect(deleted.status).toBe('success');
    const delUrl = new URL(del.calls[0].url);
    expect(del.calls[0].method).toBe('DELETE');
    expect(delUrl.pathname).toBe('/rest/v1/leads');
    expect(delUrl.searchParams.get('id')).toBe('eq.1');
    expect(stepOutput(deleted, 'app.supabase').output.main[0].json.id).toBe(1);
  });
});

describe('Firebase Firestore', () => {
  const base = {
    operation: 'listDocuments',
    projectId: 'demo-proj',
    token: 'ya29.test',
    collection: 'users',
  };

  it('lists and gets documents with bearer auth', async () => {
    const list = captureFetch(() => jsonResponse({ documents: [{ name: 'doc-a' }, { name: 'doc-b' }] }));
    const listed = await runIntegrationNode('app.firestore', { ...base, pageSize: 5 }, list.fetchImpl);
    expect(listed.status).toBe('success');
    const listUrl = new URL(list.calls[0].url);
    expect(listUrl.origin).toBe('https://firestore.googleapis.com');
    expect(listUrl.pathname).toBe('/v1/projects/demo-proj/databases/(default)/documents/users');
    expect(listUrl.searchParams.get('pageSize')).toBe('5');
    expect(list.calls[0].headers.authorization).toBe('Bearer ya29.test');
    expect(stepOutput(listed, 'app.firestore').output.main.map((item) => item.json.name)).toEqual(['doc-a', 'doc-b']);

    const get = captureFetch(() => jsonResponse({ name: 'projects/demo-proj/databases/(default)/documents/users/u1', fields: {} }));
    const got = await runIntegrationNode('app.firestore', { ...base, operation: 'getDocument', documentId: 'u1' }, get.fetchImpl);
    expect(got.status).toBe('success');
    expect(get.calls[0].method).toBe('GET');
    expect(new URL(get.calls[0].url).pathname).toBe('/v1/projects/demo-proj/databases/(default)/documents/users/u1');
    expect(stepOutput(got, 'app.firestore').output.main[0].json.name).toContain('/users/u1');
  });

  it('runs a structured query', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse([{ document: { name: 'doc-a' } }]));
    const execution = await runIntegrationNode('app.firestore', { ...base, operation: 'runQuery', limit: 10 }, fetchImpl);
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).pathname).toBe('/v1/projects/demo-proj/databases/(default)/documents:runQuery');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ structuredQuery: { from: [{ collectionId: 'users' }], limit: 10 } });
    const output = stepOutput(execution, 'app.firestore').output.main[0].json as { data: { document: { name: string } }[] };
    expect(output.data[0].document.name).toBe('doc-a');
  });
});

describe('Upstash Redis', () => {
  const base = {
    operation: 'getValue',
    restUrl: 'https://demo.upstash.io',
    token: 'upstash-token',
  };

  it('gets and sets keys with bearer auth', async () => {
    const get = captureFetch(() => jsonResponse({ result: 'hello' }));
    const got = await runIntegrationNode('app.upstash-redis', { ...base, key: 'session-1' }, get.fetchImpl);
    expect(got.status).toBe('success');
    expect(get.calls[0].method).toBe('GET');
    expect(get.calls[0].url).toBe('https://demo.upstash.io/get/session-1');
    expect(get.calls[0].headers.authorization).toBe('Bearer upstash-token');
    expect(stepOutput(got, 'app.upstash-redis').output.main[0].json.result).toBe('hello');

    const set = captureFetch(() => jsonResponse({ result: 'OK' }));
    const saved = await runIntegrationNode('app.upstash-redis', { ...base, operation: 'setValue', key: 'session-1', value: 'new value' }, set.fetchImpl);
    expect(saved.status).toBe('success');
    expect(set.calls[0].method).toBe('POST');
    expect(set.calls[0].url).toBe('https://demo.upstash.io/set/session-1/new%20value');
    expect(stepOutput(saved, 'app.upstash-redis').output.main[0].json.result).toBe('OK');
  });

  it('deletes keys and runs a command pipeline', async () => {
    const del = captureFetch(() => jsonResponse({ result: 1 }));
    const deleted = await runIntegrationNode('app.upstash-redis', { ...base, operation: 'deleteKey', key: 'session-1' }, del.fetchImpl);
    expect(deleted.status).toBe('success');
    expect(del.calls[0].method).toBe('POST');
    expect(del.calls[0].url).toBe('https://demo.upstash.io/del/session-1');
    expect(stepOutput(deleted, 'app.upstash-redis').output.main[0].json.result).toBe(1);

    const pipe = captureFetch(() => jsonResponse([{ result: 'OK' }, { result: '1' }]));
    const piped = await runIntegrationNode(
      'app.upstash-redis',
      { ...base, operation: 'runCommands', commands: '[["SET","a","1"],["GET","a"]]' },
      pipe.fetchImpl,
    );
    expect(piped.status).toBe('success');
    expect(pipe.calls[0].method).toBe('POST');
    expect(pipe.calls[0].url).toBe('https://demo.upstash.io/pipeline');
    expect(JSON.parse(pipe.calls[0].body ?? 'null')).toEqual([['SET', 'a', '1'], ['GET', 'a']]);
    expect(stepOutput(piped, 'app.upstash-redis').output.main.map((item) => item.json.result)).toEqual(['OK', '1']);
  });
});

describe('Pinecone', () => {
  const base = {
    operation: 'queryVectors',
    indexUrl: 'https://demo-index.svc.us-east1.pinecone.io',
    token: 'pc-key',
  };

  it('queries vectors with Api-Key auth and parses matches', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ matches: [{ id: 'doc-1', score: 0.92 }, { id: 'doc-2', score: 0.71 }] }),
    );
    const execution = await runIntegrationNode(
      'app.pinecone',
      { ...base, vector: '[0.1, 0.2, 0.3]', topK: 3 },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://demo-index.svc.us-east1.pinecone.io/query');
    expect(calls[0].headers['api-key']).toBe('pc-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ vector: [0.1, 0.2, 0.3], topK: 3, includeMetadata: true });
    expect(stepOutput(execution, 'app.pinecone').output.main.map((item) => item.json.id)).toEqual(['doc-1', 'doc-2']);
  });

  it('upserts and fetches vectors', async () => {
    const upsert = captureFetch(() => jsonResponse({ upsertedCount: 1 }));
    const upserted = await runIntegrationNode(
      'app.pinecone',
      { ...base, operation: 'upsertVectors', vectors: '[{"id":"doc-1","values":[0.1,0.2],"metadata":{"text":"Hi"}}]' },
      upsert.fetchImpl,
    );
    expect(upserted.status).toBe('success');
    expect(upsert.calls[0].url).toBe('https://demo-index.svc.us-east1.pinecone.io/vectors/upsert');
    expect(JSON.parse(upsert.calls[0].body ?? '{}')).toEqual({
      vectors: [{ id: 'doc-1', values: [0.1, 0.2], metadata: { text: 'Hi' } }],
    });
    expect(stepOutput(upserted, 'app.pinecone').output.main[0].json.upsertedCount).toBe(1);

    const fetch = captureFetch(() => jsonResponse({ vectors: { 'doc-1': { id: 'doc-1' } }, namespace: '' }));
    const fetched = await runIntegrationNode('app.pinecone', { ...base, operation: 'fetchVectors', ids: 'doc-1,doc-2' }, fetch.fetchImpl);
    expect(fetched.status).toBe('success');
    const url = new URL(fetch.calls[0].url);
    expect(fetch.calls[0].method).toBe('GET');
    expect(url.pathname).toBe('/vectors/fetch');
    expect(url.searchParams.get('ids')).toBe('doc-1,doc-2');
    expect(url.searchParams.has('namespace')).toBe(false);
    expect(stepOutput(fetched, 'app.pinecone').output.main[0].json.vectors).toEqual({ 'doc-1': { id: 'doc-1' } });
  });
});

describe('Qdrant', () => {
  const base = {
    operation: 'listCollections',
    clusterUrl: 'https://demo.cloud.qdrant.io',
    token: 'qd-key',
  };

  it('lists collections with api-key auth', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ result: { collections: [{ name: 'docs' }, { name: 'faq' }] } }));
    const execution = await runIntegrationNode('app.qdrant', base, fetchImpl);
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('https://demo.cloud.qdrant.io/collections');
    expect(calls[0].headers['api-key']).toBe('qd-key');
    expect(stepOutput(execution, 'app.qdrant').output.main.map((item) => item.json.name)).toEqual(['docs', 'faq']);
  });

  it('upserts points and searches with a query vector', async () => {
    const upsert = captureFetch(() => jsonResponse({ result: { operation_id: 1, status: 'completed' }, status: 'ok' }));
    const upserted = await runIntegrationNode(
      'app.qdrant',
      { ...base, operation: 'upsertPoints', collectionName: 'docs', points: '[{"id":1,"vector":[0.1,0.2],"payload":{"text":"Hi"}}]' },
      upsert.fetchImpl,
    );
    expect(upserted.status).toBe('success');
    expect(upsert.calls[0].method).toBe('PUT');
    expect(upsert.calls[0].url).toBe('https://demo.cloud.qdrant.io/collections/docs/points');
    expect(JSON.parse(upsert.calls[0].body ?? '{}')).toEqual({
      points: [{ id: 1, vector: [0.1, 0.2], payload: { text: 'Hi' } }],
    });
    expect(stepOutput(upserted, 'app.qdrant').output.main[0].json.status).toBe('ok');

    const search = captureFetch(() => jsonResponse({ result: { points: [{ id: 1, score: 0.9 }, { id: 2, score: 0.4 }] } }));
    const searched = await runIntegrationNode(
      'app.qdrant',
      { ...base, operation: 'searchPoints', collectionName: 'docs', vector: '[0.1,0.2,0.3]', limit: 2 },
      search.fetchImpl,
    );
    expect(searched.status).toBe('success');
    expect(search.calls[0].method).toBe('POST');
    expect(search.calls[0].url).toBe('https://demo.cloud.qdrant.io/collections/docs/points/query');
    expect(JSON.parse(search.calls[0].body ?? '{}')).toEqual({ query: [0.1, 0.2, 0.3], limit: 2, with_payload: true });
    expect(stepOutput(searched, 'app.qdrant').output.main.map((item) => item.json.id)).toEqual([1, 2]);
  });
});

describe('Weaviate', () => {
  const base = {
    operation: 'listCollections',
    clusterUrl: 'https://demo.weaviate.cloud/v1',
    token: 'wv-key',
  };

  it('lists collections and creates an object', async () => {
    const list = captureFetch(() => jsonResponse({ classes: [{ class: 'Article' }] }));
    const listed = await runIntegrationNode('app.weaviate', base, list.fetchImpl);
    expect(listed.status).toBe('success');
    expect(list.calls[0].method).toBe('GET');
    expect(list.calls[0].url).toBe('https://demo.weaviate.cloud/v1/schema');
    expect(list.calls[0].headers.authorization).toBe('Bearer wv-key');
    expect(stepOutput(listed, 'app.weaviate').output.main[0].json.class).toBe('Article');

    const create = captureFetch(() => jsonResponse({ id: 'obj-1', class: 'Article', properties: { title: 'Hi' } }));
    const created = await runIntegrationNode(
      'app.weaviate',
      { ...base, operation: 'createObject', className: 'Article', properties: '{"title":"Hi"}' },
      create.fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(create.calls[0].method).toBe('POST');
    expect(create.calls[0].url).toBe('https://demo.weaviate.cloud/v1/objects');
    expect(JSON.parse(create.calls[0].body ?? '{}')).toEqual({ class: 'Article', properties: { title: 'Hi' } });
    expect(stepOutput(created, 'app.weaviate').output.main[0].json.id).toBe('obj-1');
  });

  it('gets and deletes an object', async () => {
    const get = captureFetch(() => jsonResponse({ id: 'obj-1', class: 'Article', properties: { title: 'Hi' } }));
    const got = await runIntegrationNode('app.weaviate', { ...base, operation: 'getObject', className: 'Article', id: 'obj-1' }, get.fetchImpl);
    expect(got.status).toBe('success');
    expect(get.calls[0].method).toBe('GET');
    expect(get.calls[0].url).toBe('https://demo.weaviate.cloud/v1/objects/Article/obj-1');
    expect(stepOutput(got, 'app.weaviate').output.main[0].json.properties).toEqual({ title: 'Hi' });

    const del = captureFetch(() => new Response(null, { status: 204 }));
    const deleted = await runIntegrationNode('app.weaviate', { ...base, operation: 'deleteObject', className: 'Article', id: 'obj-1' }, del.fetchImpl);
    expect(deleted.status).toBe('success');
    expect(del.calls[0].method).toBe('DELETE');
    expect(del.calls[0].url).toBe('https://demo.weaviate.cloud/v1/objects/Article/obj-1');
    expect(stepOutput(deleted, 'app.weaviate').output.main[0].json._http).toEqual({ statusCode: 204 });
  });
});

describe('Convex', () => {
  const base = {
    operation: 'query',
    deploymentUrl: 'https://demo-deploy.convex.cloud',
    token: 'Convex dev:test-key',
  };

  it('runs a query with the Authorization header and JSON args', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ status: 'success', value: [{ id: 1, body: 'Hi' }], logLines: [] }),
    );
    const execution = await runIntegrationNode('app.convex', { ...base, path: 'messages:list', args: '{}' }, fetchImpl);
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://demo-deploy.convex.cloud/api/query');
    expect(calls[0].headers.authorization).toBe('Convex dev:test-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ path: 'messages:list', args: {}, format: 'json' });
    expect(stepOutput(execution, 'app.convex').output.main[0].json.value).toEqual([{ id: 1, body: 'Hi' }]);
  });

  it('runs mutations and actions', async () => {
    const mutation = captureFetch(() => jsonResponse({ status: 'success', value: { id: 'm1' }, logLines: [] }));
    const mutated = await runIntegrationNode(
      'app.convex',
      { ...base, operation: 'mutation', path: 'messages:send', args: '{"body":"Hello"}' },
      mutation.fetchImpl,
    );
    expect(mutated.status).toBe('success');
    expect(mutation.calls[0].method).toBe('POST');
    expect(mutation.calls[0].url).toBe('https://demo-deploy.convex.cloud/api/mutation');
    expect(JSON.parse(mutation.calls[0].body ?? '{}')).toEqual({
      path: 'messages:send',
      args: { body: 'Hello' },
      format: 'json',
    });
    expect(stepOutput(mutated, 'app.convex').output.main[0].json.value).toEqual({ id: 'm1' });

    const action = captureFetch(() => jsonResponse({ status: 'success', value: { text: 'Hi' }, logLines: [] }));
    const acted = await runIntegrationNode(
      'app.convex',
      { ...base, operation: 'action', path: 'ai:generate', args: '{"prompt":"Hi"}' },
      action.fetchImpl,
    );
    expect(acted.status).toBe('success');
    expect(action.calls[0].method).toBe('POST');
    expect(action.calls[0].url).toBe('https://demo-deploy.convex.cloud/api/action');
    expect(JSON.parse(action.calls[0].body ?? '{}')).toEqual({
      path: 'ai:generate',
      args: { prompt: 'Hi' },
      format: 'json',
    });
    expect(stepOutput(acted, 'app.convex').output.main[0].json.value).toEqual({ text: 'Hi' });
  });
});

describe('Typesense', () => {
  const base = {
    operation: 'search',
    serverUrl: 'https://search.example.com',
    token: 'ts-key',
    collectionName: 'companies',
  };

  it('searches documents with the API key header and query parameters', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ hits: [{ document: { name: 'Acme' }, text_match: 100 }], found: 1 }),
    );
    const execution = await runIntegrationNode(
      'app.typesense',
      { ...base, q: 'acme', queryBy: 'company_name', perPage: 5, filterBy: 'num_employees:>100' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://search.example.com/collections/companies/documents/search');
    expect(url.searchParams.get('q')).toBe('acme');
    expect(url.searchParams.get('query_by')).toBe('company_name');
    expect(url.searchParams.get('per_page')).toBe('5');
    expect(url.searchParams.get('filter_by')).toBe('num_employees:>100');
    expect(calls[0].headers['x-typesense-api-key']).toBe('ts-key');
    expect(stepOutput(execution, 'app.typesense').output.main[0].json.document).toEqual({ name: 'Acme' });
  });

  it('lists collections, upserts a document, and deletes one', async () => {
    const list = captureFetch(() => jsonResponse([{ name: 'companies' }, { name: 'people' }]));
    const listed = await runIntegrationNode('app.typesense', { ...base, operation: 'listCollections' }, list.fetchImpl);
    expect(listed.status).toBe('success');
    expect(list.calls[0].method).toBe('GET');
    expect(list.calls[0].url).toBe('https://search.example.com/collections');
    expect(stepOutput(listed, 'app.typesense').output.main.map((item) => item.json.name)).toEqual(['companies', 'people']);

    const upsert = captureFetch(() => jsonResponse({ id: 'c1', company_name: 'Acme' }));
    const upserted = await runIntegrationNode(
      'app.typesense',
      { ...base, operation: 'upsertDocument', document: '{"id":"c1","company_name":"Acme"}' },
      upsert.fetchImpl,
    );
    expect(upserted.status).toBe('success');
    expect(upsert.calls[0].method).toBe('POST');
    expect(upsert.calls[0].url).toBe('https://search.example.com/collections/companies/documents?action=upsert');
    expect(JSON.parse(upsert.calls[0].body ?? '{}')).toEqual({ id: 'c1', company_name: 'Acme' });
    expect(stepOutput(upserted, 'app.typesense').output.main[0].json.id).toBe('c1');

    const del = captureFetch(() => jsonResponse({ id: 'c1' }));
    const deleted = await runIntegrationNode(
      'app.typesense',
      { ...base, operation: 'deleteDocument', documentId: 'c1' },
      del.fetchImpl,
    );
    expect(deleted.status).toBe('success');
    expect(del.calls[0].method).toBe('DELETE');
    expect(del.calls[0].url).toBe('https://search.example.com/collections/companies/documents/c1');
    expect(stepOutput(deleted, 'app.typesense').output.main[0].json.id).toBe('c1');
  });
});
