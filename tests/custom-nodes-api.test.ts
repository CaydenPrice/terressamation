import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend, BrowserRequestError } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { getAllNodeTypes, registerCustomNodeTypes } from '../shared/catalog';
import { customNodeTypeDef, normalizeCustomNodeInput } from '../shared/custom-nodes';
import type { CustomNodeDef, Workflow } from '../shared/types';

let dir: string;
let store: Store;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-custom-'));
  store = new Store(dir);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function validDef(overrides: Partial<CustomNodeDef> = {}): CustomNodeDef {
  return {
    id: 'my-crm',
    name: 'My CRM',
    description: 'Read contacts from my CRM',
    method: 'GET',
    url: 'https://api.example.com/contacts/{contactId}',
    headers: '{"X-Trace":"{trace}"}',
    query: '{"q":"{search}"}',
    body: '',
    contentType: 'none',
    auth: 'bearer',
    authHeader: 'X-API-Key',
    resultKey: 'data.items',
    fields: [
      { key: 'contactId', label: 'Contact ID', type: 'text', defaultValue: '', required: true },
      { key: 'trace', label: 'Trace', type: 'text', defaultValue: 'trace-1' },
      { key: 'search', label: 'Search', type: 'text', defaultValue: '' },
    ],
    ...overrides,
  };
}

async function expectBrowserError(promise: Promise<unknown>, status: number, text?: string) {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(BrowserRequestError);
    expect((err as BrowserRequestError).status).toBe(status);
    if (text) expect((err as BrowserRequestError).message).toContain(text);
    return;
  }
  throw new Error('Expected the browser request to fail.');
}

describe('custom node validation and catalog', () => {
  it('derives a slug, cleans defaults, and builds a catalog node definition', () => {
    const cleaned = normalizeCustomNodeInput({
      name: 'Team Directory!',
      method: 'get',
      url: 'https://api.example.com/people',
      fields: [
        { key: 'limit', label: 'Limit', type: 'number', defaultValue: '5' },
        { key: 'active', label: 'Active', type: 'boolean', defaultValue: 'true' },
        { key: 'mode', label: 'Mode', type: 'select', options: ['fast', 'full'] },
        { key: 'meta', label: 'Meta', type: 'json', defaultValue: '{"a":1}' },
      ],
    });
    expect(cleaned.id).toBe('team-directory');
    expect(cleaned.method).toBe('GET');
    expect(cleaned.contentType).toBe('none');
    expect(cleaned.fields.map((field) => field.defaultValue)).toEqual([5, true, 'fast', '{"a":1}']);
    const def = customNodeTypeDef({ ...cleaned, createdAt: 'now', updatedAt: 'now' });
    expect(def.type).toBe('custom.team-directory');
    expect(def.category).toBe('action');
    expect(def.icon).toBe('Code2');
    expect(def.defaults.limit).toBe(5);
    expect(def.fields.some((field) => field.key === 'mode' && field.options?.length === 2)).toBe(true);
    expect(def.customDef?.id).toBe('team-directory');
  });

  it('adds auth fields for bearer, header, and basic auth', () => {
    const bearer = customNodeTypeDef({ ...validDef(), fields: [] });
    expect(bearer.defaults.token).toBe('');
    expect(bearer.fields.some((field) => field.key === 'token')).toBe(true);
    const basic = customNodeTypeDef({ ...validDef({ auth: 'basic' }), fields: [] });
    expect(basic.fields.some((field) => field.key === 'username')).toBe(true);
    expect(basic.fields.some((field) => field.key === 'password')).toBe(true);
    const none = customNodeTypeDef({ ...validDef({ auth: 'none' }), fields: [] });
    expect(none.fields.some((field) => field.key === 'token')).toBe(false);
  });

  it('rejects bad definitions with clear messages', () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ ...validDef(), name: '' }, /name is required/i],
      [{ ...validDef(), id: 'Bad ID' }, /lowercase letters/i],
      [{ ...validDef(), url: 'ftp://example.com' }, /http/i],
      [{ ...validDef(), headers: 'not json' }, /Headers must be valid JSON/i],
      [{ ...validDef(), headers: '[]' }, /JSON object/i],
      [{ ...validDef(), body: '{bad' }, /Body must be valid JSON/i],
      [{ ...validDef(), method: 'TRACE' }, /Method must be/i],
      [{ ...validDef(), auth: 'oauth' }, /Auth must be/i],
      [{ ...validDef(), fields: [{ key: 'token', label: 'Token' }] }, /reserved/i],
      [{ ...validDef(), fields: [{ key: 'a', label: 'A' }, { key: 'a', label: 'B' }] }, /more than once/i],
      [{ ...validDef(), fields: [{ key: 'kind', label: 'Kind', type: 'select', options: [] }] }, /at least one option/i],
      [{ ...validDef(), fields: [{ key: 'n', label: 'N', type: 'number', defaultValue: 'abc' }] }, /must be a number/i],
      [{ ...validDef(), fields: Array.from({ length: 21 }, (_, i) => ({ key: `f${i}`, label: `F${i}` })) }, /at most 20/i],
    ];
    for (const [input, pattern] of cases) {
      expect(() => normalizeCustomNodeInput(input), JSON.stringify(input).slice(0, 60)).toThrow(pattern);
    }
  });

  it('registers custom node definitions for the palette without changing the built-in catalog', () => {
    const builtinCount = getAllNodeTypes().length;
    const def = customNodeTypeDef({ ...validDef(), createdAt: 'now', updatedAt: 'now' });
    registerCustomNodeTypes([def]);
    expect(getAllNodeTypes().length).toBe(builtinCount + 1);
    expect(getAllNodeTypes().some((entry) => entry.type === 'custom.my-crm')).toBe(true);
    registerCustomNodeTypes([]);
    expect(getAllNodeTypes().length).toBe(builtinCount);
  });
});

describe('custom nodes API (server edition)', () => {
  it('creates, lists, updates, and deletes custom nodes and persists them', async () => {
    const app = createApp(store);
    expect((await request(app).get('/api/custom-nodes')).body).toEqual({ nodes: [] });

    const created = await request(app).post('/api/custom-nodes').send(validDef());
    expect(created.status).toBe(201);
    const node = created.body.node as CustomNodeDef;
    expect(node.id).toBe('my-crm');
    expect(node.name).toBe('My CRM');
    expect(typeof node.createdAt).toBe('string');

    const duplicate = await request(app).post('/api/custom-nodes').send(validDef());
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error).toMatch(/already exists/i);

    const invalid = await request(app).post('/api/custom-nodes').send(validDef({ id: 'bad-one', url: 'not-a-url' }));
    expect(invalid.status).toBe(400);

    const updated = await request(app)
      .put('/api/custom-nodes/my-crm')
      .send(validDef({ name: 'My CRM v2', method: 'POST', auth: 'header', body: '{"name":"{search}"}', contentType: 'json' }));
    expect(updated.status).toBe(200);
    expect(updated.body.node.name).toBe('My CRM v2');
    expect(updated.body.node.method).toBe('POST');
    expect(updated.body.node.createdAt).toBe(node.createdAt);

    expect((await request(app).put('/api/custom-nodes/missing-node').send(validDef({ id: 'missing-node' }))).status).toBe(404);

    const listed = await request(app).get('/api/custom-nodes');
    expect((listed.body.nodes as CustomNodeDef[]).map((entry) => entry.id)).toEqual(['my-crm']);

    // Reload from disk and check persistence.
    const reloaded = new Store(dir);
    expect(reloaded.listCustomNodes()).toHaveLength(1);
    expect(reloaded.getCustomNode('my-crm')?.name).toBe('My CRM v2');
    expect(fs.existsSync(path.join(dir, 'custom-nodes.json'))).toBe(true);

    expect((await request(app).delete('/api/custom-nodes/my-crm')).body).toEqual({ ok: true });
    expect((await request(app).delete('/api/custom-nodes/my-crm')).status).toBe(404);
    expect(new Store(dir).listCustomNodes()).toEqual([]);
  });

  it('rejects invalid embedded custom definitions instead of dropping them', async () => {
    const app = createApp(store);
    const created = await request(app).post('/api/workflows').send({ name: 'Empty flow' });
    expect(created.status).toBe(201);
    const workflow = created.body.workflow as Workflow;
    const badNode = {
      id: 'n_bad',
      type: 'custom.bad-api',
      name: 'Bad API',
      position: { x: 200, y: 100 },
      config: {},
      customDef: { ...validDef({ id: 'bad-api', name: 'Bad API' }), url: 'file:///etc/passwd' },
    };
    const createBad = await request(app)
      .post('/api/workflows')
      .send({ workflow: { nodes: [badNode], edges: [] } });
    expect(createBad.status).toBe(400);
    expect(createBad.body.error).toMatch(/http:\/\/ or https:\/\//);

    const updateBad = await request(app)
      .put(`/api/workflows/${workflow.id}`)
      .send({ nodes: [workflow.nodes[0], badNode] });
    expect(updateBad.status).toBe(400);
    expect(updateBad.body.error).toMatch(/Bad API/);
    const still = await request(app).get(`/api/workflows/${workflow.id}`);
    expect((still.body.workflow.nodes as Workflow['nodes']).some((node) => node.id === 'n_bad')).toBe(false);
  });

  it('requires the studio access key for custom node routes when locked', async () => {
    const locked = createApp(store, { accessKey: 'studio-secret-key' });
    expect((await request(locked).get('/api/custom-nodes')).status).toBe(401);
    expect((await request(locked).post('/api/custom-nodes').send(validDef())).status).toBe(401);
    expect((await request(locked).get('/api/custom-nodes').set('Authorization', 'Bearer studio-secret-key')).status).toBe(200);
  });

  it('embeds customDef on workflow nodes and keeps it across save, load, and duplicate', async () => {
    const app = createApp(store);
    const customDef = { ...validDef(), createdAt: 'now', updatedAt: 'now' };
    const created = await request(app).post('/api/workflows').send({ name: 'Custom flow' });
    const workflow = created.body.workflow as Workflow;
    const node = {
      id: 'n_custom',
      type: 'custom.my-crm',
      name: 'My CRM',
      position: { x: 200, y: 100 },
      config: { contactId: '42', token: 'secret-token' },
      customDef,
    };
    const saved = await request(app)
      .put(`/api/workflows/${workflow.id}`)
      .send({ nodes: [workflow.nodes[0], node], edges: [{ id: 'e1', source: workflow.nodes[0].id, target: 'n_custom' }] });
    expect(saved.status).toBe(200);
    const savedNode = (saved.body.workflow.nodes as Workflow['nodes']).find((entry) => entry.id === 'n_custom');
    expect(savedNode?.customDef?.name).toBe('My CRM');
    expect(savedNode?.customDef?.method).toBe('GET');

    const reloaded = new Store(dir).getWorkflow(workflow.id);
    expect(reloaded?.nodes.find((entry) => entry.id === 'n_custom')?.customDef?.url).toBe(validDef().url);

    const dup = await request(app).post(`/api/workflows/${workflow.id}/duplicate`);
    expect(dup.status).toBe(201);
    expect((dup.body.workflow.nodes as Workflow['nodes']).some((entry) => entry.customDef?.id === 'my-crm')).toBe(true);
  });
});

describe('custom nodes and folders in the browser edition', () => {
  it('stores custom nodes locally across reloads and rejects invalid definitions', async () => {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);

    const created = (await backend.request('POST', '/api/custom-nodes', validDef())) as { node: CustomNodeDef };
    expect(created.node.id).toBe('my-crm');
    expect(created.node.createdAt).toBeTruthy();

    await expectBrowserError(backend.request('POST', '/api/custom-nodes', validDef()), 400, 'already exists');
    await expectBrowserError(
      backend.request('POST', '/api/custom-nodes', validDef({ id: 'bad-two', url: 'example.com' })),
      400,
      'http',
    );

    const updated = (await backend.request('PUT', '/api/custom-nodes/my-crm', validDef({ name: 'Local CRM', auth: 'basic' }))) as {
      node: CustomNodeDef;
    };
    expect(updated.node.name).toBe('Local CRM');
    expect(updated.node.auth).toBe('basic');
    await expectBrowserError(backend.request('PUT', '/api/custom-nodes/nope', validDef({ id: 'nope' })), 404);

    const reopened = new BrowserBackend(storage);
    const listed = (await reopened.request('GET', '/api/custom-nodes')) as { nodes: CustomNodeDef[] };
    expect(listed.nodes.map((node) => node.name)).toEqual(['Local CRM']);
    expect(listed.nodes[0].fields.map((field) => field.key)).toEqual(['contactId', 'trace', 'search']);

    // A workflow node keeps its embedded customDef through browser storage.
    const wf = (await reopened.request('POST', '/api/workflows', { name: 'Browser custom flow' })) as { workflow: Workflow };
    const saved = (await reopened.request('PUT', `/api/workflows/${wf.workflow.id}`, {
      nodes: [
        wf.workflow.nodes[0],
        {
          id: 'n_custom',
          type: 'custom.my-crm',
          name: 'Local CRM',
          position: { x: 240, y: 100 },
          config: { contactId: '7', username: 'me', password: 'pw' },
          customDef: listed.nodes[0],
        },
      ],
    })) as { workflow: Workflow };
    expect(saved.workflow.nodes.find((node) => node.id === 'n_custom')?.customDef?.id).toBe('my-crm');
    const again = new BrowserBackend(storage);
    const loaded = (await again.request('GET', `/api/workflows/${wf.workflow.id}`)) as { workflow: Workflow };
    expect(loaded.workflow.nodes.find((node) => node.id === 'n_custom')?.customDef?.name).toBe('Local CRM');

    expect(await again.request('DELETE', '/api/custom-nodes/my-crm')).toEqual({ ok: true });
    await expectBrowserError(again.request('DELETE', '/api/custom-nodes/my-crm'), 404);
  });

  it('rejects invalid embedded custom definitions with a 400', async () => {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    const wf = (await backend.request('POST', '/api/workflows', { name: 'Bad custom flow' })) as { workflow: Workflow };
    const badNode = {
      id: 'n_bad',
      type: 'custom.bad-api',
      name: 'Bad API',
      position: { x: 200, y: 100 },
      config: {},
      customDef: { ...validDef({ id: 'bad-api', name: 'Bad API' }), url: 'file:///etc/passwd' },
    };
    await expectBrowserError(
      backend.request('PUT', `/api/workflows/${wf.workflow.id}`, { nodes: [wf.workflow.nodes[0], badNode] }),
      400,
      'http:// or https://',
    );
    const loaded = (await backend.request('GET', `/api/workflows/${wf.workflow.id}`)) as { workflow: Workflow };
    expect(loaded.workflow.nodes.some((node) => node.id === 'n_bad')).toBe(false);
  });
});
