import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import type { ApiKeyCreated, CredentialMeta, Workflow } from '../shared/types';

const STUDIO_KEY = 'studio-isolation-key-123456';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };
const SERVER_SECRET = 'sk-server-secret-9999';

describe('browser edition isolation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never calls the network for local API routes', async () => {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    const fetchSpy = vi.fn(() => {
      throw new Error('Network access is not allowed in this test.');
    });
    vi.stubGlobal('fetch', fetchSpy);

    await backend.request('GET', '/api/workflows');
    await backend.request('GET', '/api/folders');
    await backend.request('GET', '/api/variables');
    await backend.request('GET', '/api/executions');
    await backend.request('GET', '/api/credentials');
    await backend.request('GET', '/api/api-keys');
    await backend.request('GET', '/api/custom-nodes');

    const cred = (await backend.request('POST', '/api/credentials', {
      name: 'Local headers',
      type: 'http',
      data: { headers: { 'X-Local': 'value' } },
    })) as { credential: CredentialMeta };
    await backend.request('POST', `/api/credentials/${cred.credential.id}/test`, {});
    await backend.request('DELETE', `/api/credentials/${cred.credential.id}`);

    const key = (await backend.request('POST', '/api/api-keys', { name: 'Local demo' })) as ApiKeyCreated;
    const headers = { Authorization: `Bearer ${key.key}` };
    await backend.request('GET', '/api/v1/workflows', undefined, { headers });
    await backend.request('GET', '/api/v1/nodes', undefined, { headers });
    const made = (await backend.request(
      'POST',
      '/api/v1/workflows',
      { workflow: { name: 'Local API flow', nodes: [{ id: 't', type: 'trigger.manual', name: 'Manual', position: { x: 0, y: 0 }, config: {} }], edges: [] } },
      { headers },
    )) as { workflow: Workflow };
    await backend.request('POST', `/api/v1/workflows/${made.workflow.id}/run`, {}, { headers });
    await backend.request('GET', '/api/v1/executions', undefined, { headers });

    const hook = (await backend.request('POST', '/api/workflows', {
      name: 'Local hook',
      workflow: {
        nodes: [
          { id: 'hook', type: 'trigger.webhook', name: 'Hook', position: { x: 0, y: 0 }, config: { path: 'no-net-hook', method: 'POST', auth: 'none' } },
          { id: 'set', type: 'core.set', name: 'Set', position: { x: 240, y: 0 }, config: { fields: [{ name: 'ok', value: 'yes' }] } },
        ],
        edges: [{ id: 'e', source: 'hook', target: 'set' }],
      },
    })) as { workflow: Workflow };
    await backend.request('PUT', `/api/workflows/${hook.workflow.id}`, { active: true });
    await backend.request('POST', '/api/webhooks/no-net-hook', { hello: 'local' });

    const form = (await backend.request('POST', '/api/workflows', {
      name: 'Local form',
      workflow: {
        nodes: [
          {
            id: 'form',
            type: 'trigger.form',
            name: 'Form',
            position: { x: 0, y: 0 },
            config: { path: 'no-net-form', title: 'Form', fields: [{ name: 'email', label: 'Email', type: 'email', required: true }] },
          },
        ],
        edges: [],
      },
    })) as { workflow: Workflow };
    await backend.request('PUT', `/api/workflows/${form.workflow.id}`, { active: true });
    await backend.request('GET', '/api/forms/no-net-form');
    await backend.request('POST', '/api/forms/no-net-form', { email: 'local@example.com' });

    const chat = (await backend.request('POST', '/api/workflows', {
      name: 'Local chat',
      workflow: {
        nodes: [
          {
            id: 'chat',
            type: 'trigger.chat',
            name: 'Chat',
            position: { x: 0, y: 0 },
            config: { path: 'no-net-chat', title: 'Chat', greeting: 'Hi' },
          },
          { id: 'set', type: 'core.set', name: 'Reply', position: { x: 240, y: 0 }, config: { fields: [{ name: 'reply', value: 'Hello locally' }] } },
        ],
        edges: [{ id: 'e', source: 'chat', target: 'set' }],
      },
    })) as { workflow: Workflow };
    await backend.request('PUT', `/api/workflows/${chat.workflow.id}`, { active: true });
    await backend.request('GET', '/api/chat/no-net-chat');
    await backend.request('POST', '/api/chat/no-net-chat', { message: 'Hi' });

    await backend.request('DELETE', `/api/api-keys/${key.meta.id}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not use cookies and keeps browser storage keys out of the server code', () => {
    const browserFiles = ['src/lib/browser/store.ts', 'src/lib/browser/backend.ts'];
    for (const file of browserFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).not.toMatch(/document\.cookie/);
    }

    const serverFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.js')) serverFiles.push(full);
      }
    };
    walk('server');
    expect(serverFiles.length).toBeGreaterThan(0);
    for (const file of serverFiles) {
      expect(fs.readFileSync(file, 'utf8')).not.toContain('terressamation.browser.v1');
    }
  });
});

describe('server backend isolation from private data', () => {
  let dir: string;
  let store: Store;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-isolation-'));
    store = new Store(dir);
    app = createApp(store, { accessKey: STUDIO_KEY });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function collectKeys(value: unknown, out: Set<string>): void {
    if (Array.isArray(value)) {
      for (const item of value) collectKeys(item, out);
    } else if (value && typeof value === 'object') {
      for (const [key, nested] of Object.entries(value)) {
        out.add(key);
        collectKeys(nested, out);
      }
    }
  }

  async function createActiveWorkflow(name: string, nodes: unknown[], edges: unknown[] = []): Promise<string> {
    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({ name, workflow: { nodes, edges } });
    expect(created.status).toBe(201);
    const id = created.body.workflow.id as string;
    const saved = await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ active: true });
    expect(saved.status).toBe(200);
    return id;
  }

  it('never returns secrets or private workspace fields from public routes', async () => {
    const credential = await request(app)
      .post('/api/credentials')
      .set(AUTH)
      .send({ name: 'Server key', type: 'ai-openai', data: { apiKey: SERVER_SECRET, baseUrl: 'https://api.openai.test/v1' } });
    expect(credential.status).toBe(201);
    expect(JSON.stringify(credential.body)).not.toContain(SERVER_SECRET);

    const keyRes = await request(app).post('/api/api-keys').set(AUTH).send({ name: 'server key' });
    expect(keyRes.status).toBe(201);
    const apiKey = keyRes.body.key as string;

    await createActiveWorkflow(
      'Public hook',
      [
        { id: 'hook', type: 'trigger.webhook', name: 'Hook', position: { x: 0, y: 0 }, config: { path: 'iso-hook', method: 'POST', auth: 'none' } },
        { id: 'set', type: 'core.set', name: 'Set', position: { x: 240, y: 0 }, config: { fields: [{ name: 'seen', value: 'yes' }] } },
      ],
      [{ id: 'e', source: 'hook', target: 'set' }],
    );
    await createActiveWorkflow('Public form', [
      {
        id: 'form',
        type: 'trigger.form',
        name: 'Form',
        position: { x: 0, y: 0 },
        config: { path: 'iso-form', title: 'Iso form', fields: [{ name: 'email', label: 'Email', type: 'email', required: true }] },
      },
    ]);
    await createActiveWorkflow(
      'Public chat',
      [
        { id: 'chat', type: 'trigger.chat', name: 'Chat', position: { x: 0, y: 0 }, config: { path: 'iso-chat', title: 'Iso chat', greeting: 'Hi' } },
        { id: 'set', type: 'core.set', name: 'Reply', position: { x: 240, y: 0 }, config: { fields: [{ name: 'reply', value: 'Hello from local workflow' }] } },
      ],
      [{ id: 'e', source: 'chat', target: 'set' }],
    );

    const publicResponses = [
      await request(app).get('/api/health'),
      await request(app).get('/api/session'),
      await request(app).post('/api/webhooks/iso-hook').send({ ping: true }),
      await request(app).get('/api/forms/iso-form'),
      await request(app).post('/api/forms/iso-form').send({ email: 'public@example.com' }),
      await request(app).get('/api/chat/iso-chat'),
      await request(app).post('/api/chat/iso-chat').send({ message: 'Hello' }),
    ];
    const forbiddenKeys = ['apiKey', 'password', 'secret', 'authToken', 'hash'];
    for (const response of publicResponses) {
      expect(response.status).toBeGreaterThanOrEqual(200);
      expect(response.status).toBeLessThan(300);
      const body = JSON.stringify(response.body);
      expect(body).not.toContain(SERVER_SECRET);
      expect(body).not.toContain(apiKey);
      expect(body).not.toContain('"credentials"');
      expect(body).not.toContain('"apiKeys"');
      const keys = new Set<string>();
      collectKeys(response.body, keys);
      for (const key of forbiddenKeys) expect(keys.has(key)).toBe(false);
    }

    const formResponse = publicResponses[3];
    expect(formResponse.body.form).not.toHaveProperty('nodes');
    expect(formResponse.body.form).not.toHaveProperty('edges');
    const chatResponse = publicResponses[5];
    expect(chatResponse.body.chat).not.toHaveProperty('nodes');
  });

  it('keeps studio routes, API keys, and credentials behind auth', async () => {
    await request(app)
      .post('/api/credentials')
      .set(AUTH)
      .send({ name: 'Server key', type: 'ai-openai', data: { apiKey: SERVER_SECRET } });
    await request(app).post('/api/api-keys').set(AUTH).send({ name: 'server key' });

    const lockedRoutes: [string, string][] = [
      ['GET', '/api/credentials'],
      ['POST', '/api/credentials'],
      ['GET', '/api/api-keys'],
      ['POST', '/api/api-keys'],
      ['GET', '/api/workflows'],
      ['GET', '/api/folders'],
      ['GET', '/api/variables'],
      ['GET', '/api/executions'],
      ['GET', '/api/custom-nodes'],
    ];
    for (const [method, url] of lockedRoutes) {
      const agent = method === 'GET' ? request(app).get(url) : request(app).post(url).send({});
      const response = await agent;
      expect(response.status).toBe(401);
      expect(JSON.stringify(response.body)).not.toContain(SERVER_SECRET);
    }

    expect((await request(app).get('/api/v1/workflows').set('Authorization', 'Bearer trm_not-a-key')).status).toBe(401);
    expect((await request(app).get('/api/v1/workflows')).status).toBe(401);

    const credList = await request(app).get('/api/credentials').set(AUTH);
    expect(credList.status).toBe(200);
    expect(JSON.stringify(credList.body)).not.toContain(SERVER_SECRET);
    expect(credList.body.credentials[0]).not.toHaveProperty('data');
    expect(credList.body.credentials[0].hint).toMatch(/^••••/);

    const key = await request(app).post('/api/api-keys').set(AUTH).send({ name: 'read only check' });
    const v1 = await request(app).get('/api/v1/workflows').set('Authorization', `Bearer ${key.body.key}`);
    expect(v1.status).toBe(200);
    expect(JSON.stringify(v1.body)).not.toContain(SERVER_SECRET);
    expect(JSON.stringify(v1.body)).not.toContain(key.body.key);
  });
});
