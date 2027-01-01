import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { BrowserStore, memoryStorage } from '../src/lib/browser/store';
import {
  PUBLIC_LIMIT_ERRORS,
  evaluatePublicLimit,
  normalizePublicCounters,
  normalizeSubmissionLimit,
  parseLinkExpiry,
  publicLimitKey,
} from '../shared/public-limits';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';

const STUDIO_KEY = 'studio-test-key-public-limits-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };

function isoIn(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

function triggerNode(
  id: string,
  type: string,
  config: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): WorkflowNode {
  return {
    id,
    type,
    name: type === 'trigger.form' ? 'Form' : type === 'trigger.chat' ? 'Chat' : 'Hook',
    position: { x: 0, y: 0 },
    config,
    ...extra,
  };
}

function setNode(): WorkflowNode {
  return {
    id: 'set',
    type: 'core.set',
    name: 'Set',
    position: { x: 260, y: 0 },
    config: { fields: [{ name: 'seen', value: 'yes' }] },
  };
}

function edge(source: string): WorkflowEdge {
  return { id: 'e1', source, sourceHandle: 'main', target: 'set', targetHandle: 'main' };
}

function formWorkflowConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    path: 'limit-form',
    title: 'Limit form',
    fields: [{ name: 'email', label: 'Email', type: 'email', required: true }],
    ...overrides,
  };
}

function chatWorkflowConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { path: 'limit-chat', title: 'Limit chat', greeting: 'Hi', ...overrides };
}

function webhookWorkflowConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    path: 'limit-hook',
    method: 'POST',
    auth: 'header',
    authHeader: 'X-Hook-Token',
    authToken: 'hook-secret-123',
    ...overrides,
  };
}

function workflowPayload(
  name: string,
  trigger: WorkflowNode,
): { name: string; workflow: { nodes: WorkflowNode[]; edges: WorkflowEdge[] } } {
  return { name, workflow: { nodes: [trigger, setNode()], edges: [edge(trigger.id)] } };
}

interface ServerHarness {
  dir: string;
  store: Store;
  app: Express;
}

function makeServer(dir?: string): ServerHarness {
  const dataDir = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-limits-'));
  const store = new Store(dataDir);
  return { dir: dataDir, store, app: createApp(store, { accessKey: STUDIO_KEY }) };
}

async function createServerWorkflow(
  app: Express,
  name: string,
  trigger: WorkflowNode,
): Promise<Workflow> {
  const created = await request(app).post('/api/workflows').set(AUTH).send(workflowPayload(name, trigger));
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const saved = await request(app)
    .put(`/api/workflows/${created.body.workflow.id}`)
    .set(AUTH)
    .send({ active: true });
  expect(saved.status).toBe(200);
  return saved.body.workflow as Workflow;
}

async function createBrowserWorkflow(
  backend: BrowserBackend,
  name: string,
  trigger: WorkflowNode,
): Promise<Workflow> {
  const created = (await backend.request('POST', '/api/workflows', workflowPayload(name, trigger))) as {
    workflow: Workflow;
  };
  const saved = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, { active: true })) as {
    workflow: Workflow;
  };
  return saved.workflow;
}

let server: ServerHarness;

beforeEach(() => {
  server = makeServer();
});

afterEach(() => {
  fs.rmSync(server.dir, { recursive: true, force: true });
});

describe('public limit helpers', () => {
  it('parses blank, local, date-only, and zoned expiry values', () => {
    expect(parseLinkExpiry('')).toEqual({ at: null, invalid: false });
    expect(parseLinkExpiry(undefined)).toEqual({ at: null, invalid: false });
    expect(parseLinkExpiry(null)).toEqual({ at: null, invalid: false });
    expect(parseLinkExpiry('2027-06-15T14:30')).toEqual({
      at: new Date(2027, 5, 15, 14, 30, 0, 0).getTime(),
      invalid: false,
    });
    expect(parseLinkExpiry('2027-06-15 14:30:45')).toEqual({
      at: new Date(2027, 5, 15, 14, 30, 45, 0).getTime(),
      invalid: false,
    });
    expect(parseLinkExpiry('2027-06-15')).toEqual({
      at: new Date(2027, 5, 15, 23, 59, 59, 999).getTime(),
      invalid: false,
    });
    expect(parseLinkExpiry('2027-06-15T12:00:00Z')).toEqual({
      at: Date.UTC(2027, 5, 15, 12, 0, 0),
      invalid: false,
    });
    expect(parseLinkExpiry('2027-06-15T14:00:00+02:00')).toEqual({
      at: Date.UTC(2027, 5, 15, 12, 0, 0),
      invalid: false,
    });
    expect(parseLinkExpiry('2027-06-15T12:00:00.5Z')).toEqual({
      at: Date.UTC(2027, 5, 15, 12, 0, 0, 500),
      invalid: false,
    });
    expect(parseLinkExpiry('2028-02-29T00:00Z')).toEqual({
      at: Date.UTC(2028, 1, 29, 0, 0, 0),
      invalid: false,
    });
  });

  it('rejects malformed and calendar-invalid expiry values', () => {
    for (const value of [
      'tomorrow',
      '2027-02-30T10:00',
      '2027-02-29T10:00',
      '2027-13-01T10:00',
      '2027-01-01T25:00',
      '2027-01-01T10:60',
      '2027-01-01T10:00Zfoo',
      '2027-01-01T10:00+25:00',
      12345,
      true,
    ]) {
      expect(parseLinkExpiry(value), String(value)).toEqual({ at: null, invalid: true });
    }
  });

  it('normalizes submission limits', () => {
    expect(normalizeSubmissionLimit(undefined)).toBeNull();
    expect(normalizeSubmissionLimit('')).toBeNull();
    expect(normalizeSubmissionLimit('   ')).toBeNull();
    expect(normalizeSubmissionLimit(0)).toBeNull();
    expect(normalizeSubmissionLimit(-5)).toBeNull();
    expect(normalizeSubmissionLimit('abc')).toBeNull();
    expect(normalizeSubmissionLimit(true)).toBeNull();
    expect(normalizeSubmissionLimit(0.5)).toBeNull();
    expect(normalizeSubmissionLimit(2.9)).toBe(2);
    expect(normalizeSubmissionLimit(' 5 ')).toBe(5);
    expect(normalizeSubmissionLimit(5_000_000)).toBe(1_000_000);
  });

  it('evaluates expiry and cap boundaries without consuming', () => {
    const at = Date.UTC(2027, 5, 15, 12, 0, 0);
    const config = { expiresAt: '2027-06-15T12:00:00Z', maxSubmissions: 2 };
    expect(evaluatePublicLimit({ config, now: at - 1, used: 0 })).toEqual({
      allowed: true,
      maxSubmissions: 2,
    });
    expect(evaluatePublicLimit({ config, now: at, used: 0 })).toEqual({
      allowed: true,
      maxSubmissions: 2,
    });
    expect(evaluatePublicLimit({ config, now: at + 1, used: 0 })).toEqual({
      allowed: false,
      status: 410,
      error: PUBLIC_LIMIT_ERRORS.expired,
    });
    expect(evaluatePublicLimit({ config, now: at - 1, used: 2 })).toEqual({
      allowed: false,
      status: 429,
      error: PUBLIC_LIMIT_ERRORS.limitReached,
    });
    expect(evaluatePublicLimit({ config: { maxSubmissions: 2 }, now: at, used: 1 })).toEqual({
      allowed: true,
      maxSubmissions: 2,
    });
    expect(evaluatePublicLimit({ config: { expiresAt: 'bad' }, now: at, used: 0 })).toEqual({
      allowed: false,
      status: 410,
      error: PUBLIC_LIMIT_ERRORS.unavailable,
    });
    expect(evaluatePublicLimit({ config: {}, now: at, used: 999 })).toEqual({
      allowed: true,
      maxSubmissions: null,
    });
  });

  it('cleans persisted counters and builds stable keys', () => {
    expect(publicLimitKey('wf_1', 'node_2')).toBe('wf_1:node_2');
    expect(
      normalizePublicCounters({
        'wf_1:node_1': 3,
        zero: 0,
        negative: -2,
        fraction: 1.5,
        text: '4',
        huge: 2_000_000_000,
        '': 2,
      }),
    ).toEqual({ 'wf_1:node_1': 3 });
    expect(normalizePublicCounters(null)).toEqual({});
    expect(normalizePublicCounters([])).toEqual({});
  });
});

describe('server public link limits', () => {
  it('enforces form expiry, invalid expiry, and submission caps', async () => {
    const expired = await createServerWorkflow(
      server.app,
      'Expired form',
      triggerNode('form', 'trigger.form', formWorkflowConfig({ path: 'expired-form', expiresAt: isoIn(-60_000) })),
    );
    expect(expired.active).toBe(true);
    const expiredGet = await request(server.app).get('/api/forms/expired-form');
    expect(expiredGet.status).toBe(410);
    expect(expiredGet.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.expired });
    const expiredPost = await request(server.app)
      .post('/api/forms/expired-form')
      .send({ email: 'user@example.com' });
    expect(expiredPost.status).toBe(410);
    expect(expiredPost.body).toEqual({ ok: false, error: PUBLIC_LIMIT_ERRORS.expired });

    await createServerWorkflow(
      server.app,
      'Invalid form',
      triggerNode('form', 'trigger.form', formWorkflowConfig({ path: 'invalid-form', expiresAt: 'soon' })),
    );
    const invalidGet = await request(server.app).get('/api/forms/invalid-form');
    expect(invalidGet.status).toBe(410);
    expect(invalidGet.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.unavailable });
    const invalidPost = await request(server.app)
      .post('/api/forms/invalid-form')
      .send({ email: 'user@example.com' });
    expect(invalidPost.status).toBe(410);
    expect(invalidPost.body).toEqual({ ok: false, error: PUBLIC_LIMIT_ERRORS.unavailable });

    const capped = await createServerWorkflow(
      server.app,
      'Capped form',
      triggerNode(
        'form',
        'trigger.form',
        formWorkflowConfig({ path: 'capped-form', expiresAt: isoIn(3_600_000), maxSubmissions: 2 }),
      ),
    );
    expect(capped.active).toBe(true);
    expect((await request(server.app).get('/api/forms/capped-form')).status).toBe(200);

    // Invalid submissions do not consume the cap.
    const invalidSubmission = await request(server.app).post('/api/forms/capped-form').send({ email: 'bad' });
    expect(invalidSubmission.status).toBe(400);

    for (let i = 0; i < 2; i += 1) {
      const ok = await request(server.app).post('/api/forms/capped-form').send({ email: `user${i}@example.com` });
      expect(ok.status).toBe(200);
      expect(ok.body.ok).toBe(true);
    }
    const blocked = await request(server.app).post('/api/forms/capped-form').send({ email: 'late@example.com' });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ ok: false, error: PUBLIC_LIMIT_ERRORS.limitReached });
    const blockedGet = await request(server.app).get('/api/forms/capped-form');
    expect(blockedGet.status).toBe(429);
    expect(blockedGet.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.limitReached });

    const workflow = server.store.listWorkflows().find((item) => item.name === 'Capped form');
    expect(workflow).toBeTruthy();
    expect(server.store.getPublicSubmissionCount(publicLimitKey(workflow!.id, 'form'))).toBe(2);
  });

  it('enforces chat expiry and message caps without counting empty messages', async () => {
    await createServerWorkflow(
      server.app,
      'Expired chat',
      triggerNode('chat', 'trigger.chat', chatWorkflowConfig({ path: 'expired-chat', expiresAt: isoIn(-60_000) })),
    );
    expect((await request(server.app).get('/api/chat/expired-chat')).status).toBe(410);
    const expiredPost = await request(server.app).post('/api/chat/expired-chat').send({ message: 'Hi' });
    expect(expiredPost.status).toBe(410);
    expect(expiredPost.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.expired });

    const capped = await createServerWorkflow(
      server.app,
      'Capped chat',
      triggerNode(
        'chat',
        'trigger.chat',
        chatWorkflowConfig({ path: 'capped-chat', expiresAt: isoIn(3_600_000), maxSubmissions: 1 }),
      ),
    );
    const empty = await request(server.app).post('/api/chat/capped-chat').send({ message: '   ' });
    expect(empty.status).toBe(400);
    const first = await request(server.app).post('/api/chat/capped-chat').send({ message: 'Hello' });
    expect(first.status).toBe(200);
    expect(first.body.ok).toBe(true);
    const second = await request(server.app).post('/api/chat/capped-chat').send({ message: 'Again' });
    expect(second.status).toBe(429);
    expect(second.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.limitReached });
    const getAfter = await request(server.app).get('/api/chat/capped-chat');
    expect(getAfter.status).toBe(429);
    expect(server.store.getPublicSubmissionCount(publicLimitKey(capped.id, 'chat'))).toBe(1);
  });

  it('applies webhook expiry and caps after method and auth checks', async () => {
    await createServerWorkflow(
      server.app,
      'Expired hook',
      triggerNode('hook', 'trigger.webhook', webhookWorkflowConfig({ path: 'expired-hook', expiresAt: isoIn(-60_000) })),
    );
    const expired = await request(server.app)
      .post('/api/webhooks/expired-hook')
      .set('X-Hook-Token', 'hook-secret-123')
      .send({ ok: true });
    expect(expired.status).toBe(410);
    expect(expired.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.expired });

    await createServerWorkflow(
      server.app,
      'Invalid hook',
      triggerNode('hook', 'trigger.webhook', webhookWorkflowConfig({ path: 'invalid-hook', expiresAt: 'never' })),
    );
    const invalid = await request(server.app)
      .post('/api/webhooks/invalid-hook')
      .set('X-Hook-Token', 'hook-secret-123')
      .send({ ok: true });
    expect(invalid.status).toBe(410);
    expect(invalid.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.unavailable });

    const capped = await createServerWorkflow(
      server.app,
      'Capped hook',
      triggerNode(
        'hook',
        'trigger.webhook',
        webhookWorkflowConfig({
          path: 'capped-hook',
          expiresAt: isoIn(3_600_000),
          maxSubmissions: 2,
        }),
      ),
    );
    const wrongMethod = await request(server.app).get('/api/webhooks/capped-hook');
    expect(wrongMethod.status).toBe(405);
    const wrongAuth = await request(server.app)
      .post('/api/webhooks/capped-hook')
      .set('X-Hook-Token', 'wrong')
      .send({ ok: true });
    expect(wrongAuth.status).toBe(401);

    for (let i = 0; i < 2; i += 1) {
      const ok = await request(server.app)
        .post('/api/webhooks/capped-hook')
        .set('X-Hook-Token', 'hook-secret-123')
        .send({ ok: true, index: i });
      expect(ok.status).toBe(200);
      expect(ok.body.ok).toBe(true);
    }
    const blocked = await request(server.app)
      .post('/api/webhooks/capped-hook')
      .set('X-Hook-Token', 'hook-secret-123')
      .send({ ok: true });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.limitReached });
    expect(server.store.getPublicSubmissionCount(publicLimitKey(capped.id, 'hook'))).toBe(2);
  });

  it('persists counters across server Store reloads and does not grow them when unlimited', async () => {
    const capped = await createServerWorkflow(
      server.app,
      'Persistent form',
      triggerNode('form', 'trigger.form', formWorkflowConfig({ path: 'persist-form', maxSubmissions: 1 })),
    );
    const first = await request(server.app).post('/api/forms/persist-form').send({ email: 'one@example.com' });
    expect(first.status).toBe(200);
    const file = path.join(server.dir, 'public-limits.json');
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);

    const reloaded = makeServer(server.dir);
    const blocked = await request(reloaded.app).post('/api/forms/persist-form').send({ email: 'two@example.com' });
    expect(blocked.status).toBe(429);
    expect(reloaded.store.getPublicSubmissionCount(publicLimitKey(capped.id, 'form'))).toBe(1);

    const open = await createServerWorkflow(
      reloaded.app,
      'Open form',
      triggerNode('form', 'trigger.form', formWorkflowConfig({ path: 'open-form' })),
    );
    const openRun = await request(reloaded.app).post('/api/forms/open-form').send({ email: 'open@example.com' });
    expect(openRun.status).toBe(200);
    expect(reloaded.store.getPublicSubmissionCount(publicLimitKey(open.id, 'form'))).toBe(0);
  });

  it('ignores corrupt counter files and rates failures are capped', () => {
    fs.writeFileSync(
      path.join(server.dir, 'public-limits.json'),
      JSON.stringify({ counters: { good: 2, bad: -1, text: 'x' } }),
    );
    const reloaded = makeServer(server.dir);
    expect(reloaded.store.getPublicSubmissionCount('good')).toBe(2);
    expect(reloaded.store.getPublicSubmissionCount('bad')).toBe(0);
    expect(reloaded.store.consumePublicSubmission('cap', 1)).toBe(true);
    expect(reloaded.store.consumePublicSubmission('cap', 1)).toBe(false);
    expect(reloaded.store.consumePublicSubmission('free', null)).toBe(true);
    expect(reloaded.store.getPublicSubmissionCount('free')).toBe(0);
  });
});

describe('browser public link limits parity', () => {
  function makeBrowser(storage = memoryStorage()): { storage: typeof storage; backend: BrowserBackend } {
    return { storage, backend: new BrowserBackend(storage) };
  }

  it('enforces form, chat, and webhook limits with the same statuses and messages', async () => {
    const { backend } = makeBrowser();

    const expiredForm = await createBrowserWorkflow(
      backend,
      'Local expired form',
      triggerNode('form', 'trigger.form', formWorkflowConfig({ path: 'local-expired-form', expiresAt: isoIn(-60_000) })),
    );
    expect(expiredForm.active).toBe(true);
    await expect(backend.request('GET', '/api/forms/local-expired-form')).rejects.toMatchObject({
      status: 410,
      message: PUBLIC_LIMIT_ERRORS.expired,
    });
    await expect(
      backend.request('POST', '/api/forms/local-expired-form', { email: 'a@example.com' }),
    ).rejects.toMatchObject({ status: 410, message: PUBLIC_LIMIT_ERRORS.expired });

    await createBrowserWorkflow(
      backend,
      'Local invalid chat',
      triggerNode('chat', 'trigger.chat', chatWorkflowConfig({ path: 'local-invalid-chat', expiresAt: '2027-02-30T10:00' })),
    );
    await expect(backend.request('GET', '/api/chat/local-invalid-chat')).rejects.toMatchObject({
      status: 410,
      message: PUBLIC_LIMIT_ERRORS.unavailable,
    });
    await expect(backend.request('POST', '/api/chat/local-invalid-chat', { message: 'Hi' })).rejects.toMatchObject({
      status: 410,
      message: PUBLIC_LIMIT_ERRORS.unavailable,
    });

    const cappedForm = await createBrowserWorkflow(
      backend,
      'Local capped form',
      triggerNode(
        'form',
        'trigger.form',
        formWorkflowConfig({ path: 'local-capped-form', expiresAt: isoIn(3_600_000), maxSubmissions: 2 }),
      ),
    );
    await expect(backend.request('POST', '/api/forms/local-capped-form', { email: 'bad' })).rejects.toMatchObject({
      status: 400,
    });
    for (let i = 0; i < 2; i += 1) {
      const ok = (await backend.request('POST', '/api/forms/local-capped-form', {
        email: `local${i}@example.com`,
      })) as { ok: boolean };
      expect(ok.ok).toBe(true);
    }
    await expect(
      backend.request('POST', '/api/forms/local-capped-form', { email: 'late@example.com' }),
    ).rejects.toMatchObject({ status: 429, message: PUBLIC_LIMIT_ERRORS.limitReached });
    await expect(backend.request('GET', '/api/forms/local-capped-form')).rejects.toMatchObject({
      status: 429,
      message: PUBLIC_LIMIT_ERRORS.limitReached,
    });
    expect(backend.getStore().getPublicSubmissionCount(publicLimitKey(cappedForm.id, 'form'))).toBe(2);

    const cappedChat = await createBrowserWorkflow(
      backend,
      'Local capped chat',
      triggerNode('chat', 'trigger.chat', chatWorkflowConfig({ path: 'local-capped-chat', maxSubmissions: 1 })),
    );
    await expect(backend.request('POST', '/api/chat/local-capped-chat', { message: '' })).rejects.toMatchObject({
      status: 400,
    });
    const firstChat = (await backend.request('POST', '/api/chat/local-capped-chat', { message: 'Hello' })) as {
      ok: boolean;
    };
    expect(firstChat.ok).toBe(true);
    await expect(backend.request('POST', '/api/chat/local-capped-chat', { message: 'Again' })).rejects.toMatchObject({
      status: 429,
      message: PUBLIC_LIMIT_ERRORS.limitReached,
    });
    expect(backend.getStore().getPublicSubmissionCount(publicLimitKey(cappedChat.id, 'chat'))).toBe(1);

    const cappedHook = await createBrowserWorkflow(
      backend,
      'Local capped hook',
      triggerNode(
        'hook',
        'trigger.webhook',
        webhookWorkflowConfig({ path: 'local-capped-hook', expiresAt: isoIn(3_600_000), maxSubmissions: 2 }),
      ),
    );
    await expect(
      backend.request('POST', '/api/webhooks/local-capped-hook', { ok: true }, { headers: { 'X-Hook-Token': 'wrong' } }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      backend.request('GET', '/api/webhooks/local-capped-hook', undefined, { headers: { 'X-Hook-Token': 'hook-secret-123' } }),
    ).rejects.toMatchObject({ status: 405 });
    for (let i = 0; i < 2; i += 1) {
      const ok = (await backend.request(
        'POST',
        '/api/webhooks/local-capped-hook',
        { ok: true, index: i },
        { headers: { 'X-Hook-Token': 'hook-secret-123' } },
      )) as { ok: boolean };
      expect(ok.ok).toBe(true);
    }
    await expect(
      backend.request(
        'POST',
        '/api/webhooks/local-capped-hook',
        { ok: true },
        { headers: { 'X-Hook-Token': 'hook-secret-123' } },
      ),
    ).rejects.toMatchObject({ status: 429, message: PUBLIC_LIMIT_ERRORS.limitReached });
    expect(backend.getStore().getPublicSubmissionCount(publicLimitKey(cappedHook.id, 'hook'))).toBe(2);

    await createBrowserWorkflow(
      backend,
      'Local expired hook',
      triggerNode('hook', 'trigger.webhook', webhookWorkflowConfig({ path: 'local-expired-hook', expiresAt: isoIn(-60_000) })),
    );
    await expect(
      backend.request(
        'POST',
        '/api/webhooks/local-expired-hook',
        { ok: true },
        { headers: { 'X-Hook-Token': 'hook-secret-123' } },
      ),
    ).rejects.toMatchObject({ status: 410, message: PUBLIC_LIMIT_ERRORS.expired });
  });

  it('persists browser counters and loads legacy state without publicCounters', async () => {
    const storage = memoryStorage();
    const { backend } = makeBrowser(storage);
    const workflow = await createBrowserWorkflow(
      backend,
      'Local persistent form',
      triggerNode('form', 'trigger.form', formWorkflowConfig({ path: 'local-persist-form', maxSubmissions: 1 })),
    );
    const first = (await backend.request('POST', '/api/forms/local-persist-form', { email: 'one@example.com' })) as {
      ok: boolean;
    };
    expect(first.ok).toBe(true);

    const reloaded = new BrowserBackend(storage);
    await expect(
      reloaded.request('POST', '/api/forms/local-persist-form', { email: 'two@example.com' }),
    ).rejects.toMatchObject({ status: 429, message: PUBLIC_LIMIT_ERRORS.limitReached });
    expect(reloaded.getStore().getPublicSubmissionCount(publicLimitKey(workflow.id, 'form'))).toBe(1);

    const raw = JSON.parse(storage.getItem('terressamation.browser.v1') ?? '{}') as Record<string, unknown>;
    expect(raw.publicCounters).toEqual({ [`${workflow.id}:form`]: 1 });
    delete raw.publicCounters;
    storage.setItem('terressamation.browser.v1', JSON.stringify(raw));
    const legacyStore = new BrowserStore(storage);
    expect(legacyStore.getPublicSubmissionCount(publicLimitKey(workflow.id, 'form'))).toBe(0);
    expect(legacyStore.getScheduleState()).toEqual(reloaded.getStore().getScheduleState());
    const freshBackend = new BrowserBackend(storage);
    const legacyRun = (await freshBackend.request('POST', '/api/forms/local-persist-form', {
      email: 'again@example.com',
    })) as { ok: boolean };
    expect(legacyRun.ok).toBe(true);
  });
});
