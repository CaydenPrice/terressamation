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
    id: 'wf_data2',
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
      for (const [key, value] of Object.entries(init.headers as Record<string, string>)) {
        headers[key.toLowerCase()] = value;
      }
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

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status, statusText: 'OK', headers: { 'content-type': 'text/plain' } });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

/* ---------------------------------------------------------------------- */

describe('Meilisearch integration', () => {
  it('lists indexes with bearer auth and limit query', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ results: [{ uid: 'movies' }] }));
    const execution = await runIntegrationNode(
      'app.meilisearch',
      { operation: 'listIndexes', serverUrl: 'https://search.example.com', token: 'ms-key', limit: 5 },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(calls[0].method).toBe('GET');
    expect(url.origin + url.pathname).toBe('https://search.example.com/indexes');
    expect(url.searchParams.get('limit')).toBe('5');
    expect(calls[0].headers.authorization).toBe('Bearer ms-key');
    expect(stepOutput(execution, 'app.meilisearch').output.main[0].json.uid).toBe('movies');
  });

  it('searches an index and emits hits', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ hits: [{ id: 1, title: 'Matrix' }] }));
    const execution = await runIntegrationNode(
      'app.meilisearch',
      {
        operation: 'search',
        serverUrl: 'https://search.example.com',
        token: 'ms-key',
        indexUid: 'movies',
        query: 'matrix',
        limit: 3,
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/indexes/movies/search');
    expect(url.searchParams.get('q')).toBe('matrix');
    expect(url.searchParams.get('limit')).toBe('3');
    expect(stepOutput(execution, 'app.meilisearch').output.main[0].json.title).toBe('Matrix');
  });

  it('adds documents with a JSON array body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ taskUid: 7, status: 'enqueued' }));
    const execution = await runIntegrationNode(
      'app.meilisearch',
      {
        operation: 'addDocuments',
        serverUrl: 'https://search.example.com',
        token: 'ms-key',
        indexUid: 'movies',
        documents: '[{"id":1,"title":"A"}]',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).pathname).toBe('/indexes/movies/documents');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual([{ id: 1, title: 'A' }]);
    expect(stepOutput(execution, 'app.meilisearch').output.main[0].json.taskUid).toBe(7);
  });

  it('deletes a document by ID', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ taskUid: 8, status: 'enqueued' }));
    const execution = await runIntegrationNode(
      'app.meilisearch',
      {
        operation: 'deleteDocument',
        serverUrl: 'https://search.example.com',
        token: 'ms-key',
        indexUid: 'movies',
        documentId: '42',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('DELETE');
    expect(new URL(calls[0].url).pathname).toBe('/indexes/movies/documents/42');
  });
});

describe('ClickHouse integration', () => {
  it('runs a SELECT query with SQL, user, and password query params', async () => {
    const { calls, fetchImpl } = captureFetch(() => textResponse('42\n'));
    const execution = await runIntegrationNode(
      'app.clickhouse',
      {
        operation: 'runQuery',
        serverUrl: 'https://ch.example.com:8443',
        username: 'default',
        password: 'ch-pass',
        selectSql: 'SELECT 42 AS answer',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(calls[0].method).toBe('GET');
    expect(url.origin + url.pathname).toBe('https://ch.example.com:8443/');
    expect(url.searchParams.get('query')).toBe('SELECT 42 AS answer');
    expect(url.searchParams.get('user')).toBe('default');
    expect(url.searchParams.get('password')).toBe('ch-pass');
    expect(stepOutput(execution, 'app.clickhouse').output.main[0].json.value).toBe('42\n');
  });

  it('lists tables with a fixed SHOW TABLES query and skips a blank password', async () => {
    const { calls, fetchImpl } = captureFetch(() => textResponse('events\nusers\n'));
    const execution = await runIntegrationNode(
      'app.clickhouse',
      { operation: 'listTables', serverUrl: 'https://ch.example.com:8443', username: 'reader', password: '' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://ch.example.com:8443/');
    expect(url.searchParams.get('query')).toBe('SHOW TABLES');
    expect(url.searchParams.get('user')).toBe('reader');
    expect(url.searchParams.has('password')).toBe(false);
    expect(stepOutput(execution, 'app.clickhouse').output.main[0].json.value).toContain('events');
  });

  it('runs a SQL command with POST and no request body', async () => {
    const { calls, fetchImpl } = captureFetch(() => textResponse(''));
    const execution = await runIntegrationNode(
      'app.clickhouse',
      {
        operation: 'runCommand',
        serverUrl: 'https://ch.example.com:8443',
        username: 'default',
        password: 'ch-pass',
        commandSql: 'CREATE TABLE t (id UInt64) ENGINE = Memory',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toBeUndefined();
    expect(new URL(calls[0].url).searchParams.get('query')).toBe('CREATE TABLE t (id UInt64) ENGINE = Memory');
  });
});

describe('Directus integration', () => {
  it('lists items filtered with limit and sort', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ data: [{ id: 1, title: 'Hello' }] }));
    const execution = await runIntegrationNode(
      'app.directus',
      {
        operation: 'listItems',
        directusUrl: 'https://cms.example.com',
        token: 'directus-token',
        collection: 'articles',
        limit: 2,
        sort: '-date_created',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(calls[0].method).toBe('GET');
    expect(url.origin + url.pathname).toBe('https://cms.example.com/items/articles');
    expect(url.searchParams.get('limit')).toBe('2');
    expect(url.searchParams.get('sort')).toBe('-date_created');
    expect(calls[0].headers.authorization).toBe('Bearer directus-token');
    expect(stepOutput(execution, 'app.directus').output.main[0].json.id).toBe(1);
  });

  it('gets an item by ID', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ data: { id: 5, title: 'Five' } }));
    const execution = await runIntegrationNode(
      'app.directus',
      {
        operation: 'getItem',
        directusUrl: 'https://cms.example.com',
        token: 'directus-token',
        collection: 'articles',
        itemId: '5',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).pathname).toBe('/items/articles/5');
    expect(stepOutput(execution, 'app.directus').output.main[0].json.title).toBe('Five');
  });

  it('creates an item with a JSON object body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ data: { id: 9 } }));
    const execution = await runIntegrationNode(
      'app.directus',
      {
        operation: 'createItem',
        directusUrl: 'https://cms.example.com',
        token: 'directus-token',
        collection: 'articles',
        fields: '{"title":"Hi"}',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ title: 'Hi' });
    expect(stepOutput(execution, 'app.directus').output.main[0].json.id).toBe(9);
  });

  it('updates an item with PATCH', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ data: { id: 5, title: 'New' } }));
    const execution = await runIntegrationNode(
      'app.directus',
      {
        operation: 'updateItem',
        directusUrl: 'https://cms.example.com',
        token: 'directus-token',
        collection: 'articles',
        itemId: '5',
        fields: '{"title":"New"}',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('PATCH');
    expect(new URL(calls[0].url).pathname).toBe('/items/articles/5');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ title: 'New' });
  });

  it('deletes an item with DELETE', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode(
      'app.directus',
      {
        operation: 'deleteItem',
        directusUrl: 'https://cms.example.com',
        token: 'directus-token',
        collection: 'articles',
        itemId: '5',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('DELETE');
    expect(new URL(calls[0].url).pathname).toBe('/items/articles/5');
  });
});

describe('Elasticsearch integration', () => {
  it('searches an index with basic auth and a JSON query body', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ hits: { hits: [{ _id: '1', _source: { msg: 'boom' } }] } }),
    );
    const execution = await runIntegrationNode(
      'app.elasticsearch',
      {
        operation: 'search',
        esUrl: 'https://es.example.com',
        username: 'elastic',
        password: 'pw',
        index: 'logs',
        query: '{"query":{"match":{"level":"error"}}}',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).pathname).toBe('/logs/_search');
    expect(calls[0].headers.authorization).toBe(basic('elastic', 'pw'));
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ query: { match: { level: 'error' } } });
    expect(stepOutput(execution, 'app.elasticsearch').output.main[0].json._id).toBe('1');
  });

  it('gets a document by ID', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ _id: '1', found: true }));
    const execution = await runIntegrationNode(
      'app.elasticsearch',
      { operation: 'getDocument', esUrl: 'https://es.example.com', username: 'elastic', password: 'pw', index: 'logs', docId: '1' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe('https://es.example.com/logs/_doc/1');
    expect(stepOutput(execution, 'app.elasticsearch').output.main[0].json.found).toBe(true);
  });

  it('indexes a document with POST and a JSON body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ _id: '2', result: 'created' }));
    const execution = await runIntegrationNode(
      'app.elasticsearch',
      {
        operation: 'indexDocument',
        esUrl: 'https://es.example.com',
        username: 'elastic',
        password: 'pw',
        index: 'logs',
        document: '{"message":"hi"}',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).pathname).toBe('/logs/_doc');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ message: 'hi' });
  });

  it('reads cluster health', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ status: 'green' }));
    const execution = await runIntegrationNode(
      'app.elasticsearch',
      { operation: 'clusterHealth', esUrl: 'https://es.example.com', username: 'elastic', password: 'pw' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).pathname).toBe('/_cluster/health');
    expect(stepOutput(execution, 'app.elasticsearch').output.main[0].json.status).toBe('green');
  });
});

describe('Baserow integration', () => {
  it('lists rows with the Token authorization header and user field names', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ results: [{ id: 1, Name: 'Ada' }], count: 1 }));
    const execution = await runIntegrationNode(
      'app.baserow',
      {
        operation: 'listRows',
        baserowUrl: 'https://baserow.example.com',
        token: 'Token abc123',
        tableId: '42',
        page: 2,
        size: 5,
        search: 'Ada',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(calls[0].method).toBe('GET');
    expect(url.origin + url.pathname).toBe('https://baserow.example.com/api/database/rows/table/42/');
    expect(url.searchParams.get('user_field_names')).toBe('true');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('size')).toBe('5');
    expect(url.searchParams.get('search')).toBe('Ada');
    expect(calls[0].headers.authorization).toBe('Token abc123');
    expect(stepOutput(execution, 'app.baserow').output.main[0].json.Name).toBe('Ada');
  });

  it('creates a row with a JSON body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ id: 7, Name: 'Grace' }));
    const execution = await runIntegrationNode(
      'app.baserow',
      {
        operation: 'createRow',
        token: 'Token abc123',
        tableId: '42',
        fields: '{"Name":"Grace"}',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).searchParams.get('user_field_names')).toBe('true');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ Name: 'Grace' });
    expect(stepOutput(execution, 'app.baserow').output.main[0].json.id).toBe(7);
  });

  it('lists fields as one item per field', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse([
        { id: 1, name: 'Name', type: 'text' },
        { id: 2, name: 'Notes', type: 'long_text' },
      ]),
    );
    const execution = await runIntegrationNode(
      'app.baserow',
      { operation: 'listFields', token: 'Token abc123', tableId: '42' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(new URL(calls[0].url).pathname).toBe('/api/database/fields/table/42/');
    expect(stepOutput(execution, 'app.baserow').output.main.map((item) => item.json.name)).toEqual(['Name', 'Notes']);
  });

  it('deletes a row by ID', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode(
      'app.baserow',
      { operation: 'deleteRow', token: 'Token abc123', tableId: '42', rowId: '7' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('DELETE');
    expect(new URL(calls[0].url).pathname).toBe('/api/database/rows/table/42/7/');
  });
});

describe('NocoDB integration', () => {
  it('lists records with the xc-token header and filters', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ list: [{ Id: 1, Title: 'First' }] }));
    const execution = await runIntegrationNode(
      'app.nocodb',
      {
        operation: 'listRecords',
        ncUrl: 'https://nocodb.example.com',
        token: 'nc-token',
        tableId: 'm1',
        limit: 5,
        offset: 0,
        where: '(Title,eq,First)',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(calls[0].method).toBe('GET');
    expect(url.origin + url.pathname).toBe('https://nocodb.example.com/api/v2/tables/m1/records');
    expect(url.searchParams.get('limit')).toBe('5');
    expect(url.searchParams.get('offset')).toBe('0');
    expect(url.searchParams.get('where')).toBe('(Title,eq,First)');
    expect(calls[0].headers['xc-token']).toBe('nc-token');
    expect(stepOutput(execution, 'app.nocodb').output.main[0].json.Title).toBe('First');
  });

  it('creates a record with a JSON object body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ Id: 2, Title: 'New' }));
    const execution = await runIntegrationNode(
      'app.nocodb',
      { operation: 'createRecord', token: 'nc-token', tableId: 'm1', fields: '{"Title":"New"}' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ Title: 'New' });
    expect(stepOutput(execution, 'app.nocodb').output.main[0].json.Id).toBe(2);
  });

  it('updates a record with PATCH', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ Id: 1, Title: 'Updated' }));
    const execution = await runIntegrationNode(
      'app.nocodb',
      {
        operation: 'updateRecord',
        token: 'nc-token',
        tableId: 'm1',
        fields: '{"Id":1,"Title":"Updated"}',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('PATCH');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ Id: 1, Title: 'Updated' });
  });

  it('deletes records with a JSON array body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode(
      'app.nocodb',
      { operation: 'deleteRecord', token: 'nc-token', tableId: 'm1', fields: '[{"Id":1}]' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('DELETE');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual([{ Id: 1 }]);
  });
});

describe('CouchDB integration', () => {
  it('lists databases as one item per name', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse(['_users', 'notes']));
    const execution = await runIntegrationNode(
      'app.couchdb',
      {
        operation: 'listDatabases',
        couchUrl: 'https://couch.example.com',
        username: 'admin',
        password: 'pw',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe('https://couch.example.com/_all_dbs');
    expect(calls[0].headers.authorization).toBe(basic('admin', 'pw'));
    expect(stepOutput(execution, 'app.couchdb').output.main.map((item) => item.json.value)).toEqual(['_users', 'notes']);
  });

  it('lists documents with limit and emits rows', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ total_rows: 1, rows: [{ id: 'a', doc: { name: 'Ada' } }] }),
    );
    const execution = await runIntegrationNode(
      'app.couchdb',
      { operation: 'listDocs', couchUrl: 'https://couch.example.com', username: 'admin', password: 'pw', db: 'notes', limit: 10 },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://couch.example.com/notes/_all_docs');
    expect(url.searchParams.get('limit')).toBe('10');
    expect(stepOutput(execution, 'app.couchdb').output.main[0].json.id).toBe('a');
  });

  it('gets a document by ID', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ _id: 'a', _rev: '1-x', name: 'Ada' }));
    const execution = await runIntegrationNode(
      'app.couchdb',
      { operation: 'getDocument', couchUrl: 'https://couch.example.com', username: 'admin', password: 'pw', db: 'notes', docId: 'a' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).pathname).toBe('/notes/a');
    expect(stepOutput(execution, 'app.couchdb').output.main[0].json.name).toBe('Ada');
  });

  it('saves a document with PUT and a JSON body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ ok: true, id: 'a', rev: '2-x' }));
    const execution = await runIntegrationNode(
      'app.couchdb',
      {
        operation: 'saveDocument',
        couchUrl: 'https://couch.example.com',
        username: 'admin',
        password: 'pw',
        db: 'notes',
        docId: 'a',
        document: '{"_id":"a","name":"Ada"}',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('PUT');
    expect(new URL(calls[0].url).pathname).toBe('/notes/a');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ _id: 'a', name: 'Ada' });
    expect(stepOutput(execution, 'app.couchdb').output.main[0].json.rev).toBe('2-x');
  });
});

describe('Google BigQuery integration', () => {
  it('runs a SQL query with bearer auth and returns rows', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ rows: [{ f: [{ v: '1' }] }], totalRows: '1' }));
    const execution = await runIntegrationNode(
      'app.bigquery',
      { operation: 'runQuery', token: 'g-token', projectId: 'my-proj', sql: 'SELECT 1 AS ok' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe(
      'https://bigquery.googleapis.com/bigquery/v2/projects/my-proj/queries',
    );
    expect(calls[0].headers.authorization).toBe('Bearer g-token');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({ query: 'SELECT 1 AS ok', useLegacySql: false });
    const row = stepOutput(execution, 'app.bigquery').output.main[0].json as { f: { v: string }[] };
    expect(row.f[0].v).toBe('1');
  });

  it('lists datasets', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ datasets: [{ datasetReference: { datasetId: 'ds1' } }] }),
    );
    const execution = await runIntegrationNode(
      'app.bigquery',
      { operation: 'listDatasets', token: 'g-token', projectId: 'my-proj' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).pathname).toBe('/bigquery/v2/projects/my-proj/datasets');
    const dataset = stepOutput(execution, 'app.bigquery').output.main[0].json as {
      datasetReference: { datasetId: string };
    };
    expect(dataset.datasetReference.datasetId).toBe('ds1');
  });

  it('lists tables in a dataset', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ tables: [{ tableReference: { tableId: 't1' } }] }),
    );
    const execution = await runIntegrationNode(
      'app.bigquery',
      { operation: 'listTables', token: 'g-token', projectId: 'my-proj', datasetId: 'ds1' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(new URL(calls[0].url).pathname).toBe('/bigquery/v2/projects/my-proj/datasets/ds1/tables');
    const table = stepOutput(execution, 'app.bigquery').output.main[0].json as { tableReference: { tableId: string } };
    expect(table.tableReference.tableId).toBe('t1');
  });

  it('gets table metadata', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ tableReference: { tableId: 't1' } }));
    const execution = await runIntegrationNode(
      'app.bigquery',
      { operation: 'getTable', token: 'g-token', projectId: 'my-proj', datasetId: 'ds1', tableId: 't1' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).pathname).toBe('/bigquery/v2/projects/my-proj/datasets/ds1/tables/t1');
    const table = stepOutput(execution, 'app.bigquery').output.main[0].json as { tableReference: { tableId: string } };
    expect(table.tableReference.tableId).toBe('t1');
  });

  it('inserts rows with the insertAll body shape', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ kind: 'bigquery#tableDataInsertAllResponse' }));
    const execution = await runIntegrationNode(
      'app.bigquery',
      {
        operation: 'insertRows',
        token: 'g-token',
        projectId: 'my-proj',
        datasetId: 'ds1',
        tableId: 't1',
        rows: '[{"json":{"name":"Ada"}}]',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).pathname).toBe('/bigquery/v2/projects/my-proj/datasets/ds1/tables/t1/insertAll');
    expect(JSON.parse(calls[0].body ?? 'null')).toEqual({
      rows: [{ json: { name: 'Ada' } }],
      skipInvalidRows: false,
    });
  });
});
