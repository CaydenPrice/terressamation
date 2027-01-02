import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { triggerPublicPaths } from '../src/lib/runLinks';
import {
  PUBLIC_LIMIT_ERRORS,
  evaluatePublicLimit,
  publicLimitKey,
  rotatePublicPath,
} from '../shared/public-limits';
import { WEBHOOK_OUTCOMES, webhookOutcomeForStatus, type WebhookLogEntry } from '../shared/webhook-log';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';

const STUDIO_KEY = 'studio-test-key-public-revocation-123';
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

function formConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    path: 'limit-form',
    title: 'Limit form',
    fields: [{ name: 'email', label: 'Email', type: 'email', required: true }],
    ...overrides,
  };
}

function chatConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { path: 'limit-chat', title: 'Limit chat', greeting: 'Hi', ...overrides };
}

function webhookConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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
  const dataDir = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-revocation-'));
  const store = new Store(dataDir);
  return { dir: dataDir, store, app: createApp(store, { accessKey: STUDIO_KEY }) };
}

async function createServerWorkflow(app: Express, name: string, trigger: WorkflowNode): Promise<Workflow> {
  const created = await request(app).post('/api/workflows').set(AUTH).send(workflowPayload(name, trigger));
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const saved = await request(app)
    .put(`/api/workflows/${created.body.workflow.id}`)
    .set(AUTH)
    .send({ active: true });
  expect(saved.status).toBe(200);
  return saved.body.workflow as Workflow;
}

async function updateServerTrigger(app: Express, workflow: Workflow, trigger: WorkflowNode): Promise<void> {
  const res = await request(app)
    .put(`/api/workflows/${workflow.id}`)
    .set(AUTH)
    .send({ nodes: [trigger, setNode()], edges: [edge(trigger.id)] });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

async function createBrowserWorkflow(backend: BrowserBackend, name: string, trigger: WorkflowNode): Promise<Workflow> {
  const created = (await backend.request('POST', '/api/workflows', workflowPayload(name, trigger))) as {
    workflow: Workflow;
  };
  const saved = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, { active: true })) as {
    workflow: Workflow;
  };
  return saved.workflow;
}

async function updateBrowserTrigger(backend: BrowserBackend, workflow: Workflow, trigger: WorkflowNode): Promise<void> {
  await backend.request('PUT', `/api/workflows/${workflow.id}`, {
    nodes: [trigger, setNode()],
    edges: [edge(trigger.id)],
  });
}

let server: ServerHarness;

beforeEach(() => {
  server = makeServer();
});

afterEach(() => {
  fs.rmSync(server.dir, { recursive: true, force: true });
});

describe('public link revocation helpers', () => {
  it('returns HTTP 410 with a revoked message before other checks', () => {
    const at = Date.UTC(2027, 5, 15, 12, 0, 0);
    expect(PUBLIC_LIMIT_ERRORS.revoked).toBe('This link has been revoked.');
    expect(evaluatePublicLimit({ config: { revoked: true }, now: at, used: 0 })).toEqual({
      allowed: false,
      status: 410,
      error: PUBLIC_LIMIT_ERRORS.revoked,
    });
    expect(
      evaluatePublicLimit({ config: { revoked: true, expiresAt: 'bad', maxSubmissions: 1 }, now: at, used: 5 }),
    ).toEqual({ allowed: false, status: 410, error: PUBLIC_LIMIT_ERRORS.revoked });
    expect(evaluatePublicLimit({ config: { revoked: false, maxSubmissions: 2 }, now: at, used: 0 })).toEqual({
      allowed: true,
      maxSubmissions: 2,
    });
  });

  it('makes random form, chat, and hook paths for rotation', () => {
    expect(rotatePublicPath('trigger.form')).toMatch(/^form-[0-9a-f]{24}$/);
    expect(rotatePublicPath('trigger.chat')).toMatch(/^chat-[0-9a-f]{24}$/);
    expect(rotatePublicPath('trigger.webhook')).toMatch(/^hook-[0-9a-f]{24}$/);
    expect(rotatePublicPath('other')).toMatch(/^hook-[0-9a-f]{24}$/);
    const paths = new Set(Array.from({ length: 50 }, () => rotatePublicPath('trigger.webhook')));
    expect(paths.size).toBe(50);
  });

  it('lists revoked as a webhook log outcome while 410 still maps to expired by status', () => {
    expect(WEBHOOK_OUTCOMES).toContain('revoked');
    expect(webhookOutcomeForStatus(410)).toBe('expired');
  });

  it('skips revoked triggers in Try-it links', () => {
    const workflow = {
      nodes: [
        triggerNode('form-keep', 'trigger.form', { path: 'keep-form' }),
        triggerNode('form-gone', 'trigger.form', { path: 'gone-form', revoked: true }),
        triggerNode('chat-gone', 'trigger.chat', { path: 'gone-chat', revoked: true }),
        triggerNode('hook-gone', 'trigger.webhook', { path: 'gone-hook', revoked: true }),
        triggerNode('hook-keep', 'trigger.webhook', { path: 'keep-hook', revoked: false }),
      ],
    };
    expect(triggerPublicPaths(workflow)).toEqual({ forms: ['keep-form'], chats: [], webhooks: ['keep-hook'] });
  });

  it('adds revoke, restore, and rotate controls to trigger cards and the webhook log', () => {
    const inspector = fs.readFileSync(path.resolve('src/builder/Inspector.tsx'), 'utf8');
    for (const label of [
      'Revoke link',
      'Restore link',
      'Rotate link',
      'Rotate now',
      'The old link stops working.',
      'Link revoked',
    ]) {
      expect(inspector).toContain(label);
    }
    expect(inspector).toContain('rotatePublicPath(node.type)');
    expect(inspector).toContain('patchConfig({ revoked: true })');
    expect(inspector).toContain("patchConfig({}, ['revoked'])");
    const log = fs.readFileSync(path.resolve('src/pages/WebhookLog.tsx'), 'utf8');
    expect(log).toContain("revoked: { label: 'Revoked', tone: 'warn' }");
    expect(log).toContain("{ value: 'revoked', label: 'Revoked' }");
  });
});

describe('server public link revocation', () => {
  it('blocks revoked links with HTTP 410, logs revoked webhooks, replays, and restores', async () => {
    const form = await createServerWorkflow(
      server.app,
      'Revoked form',
      triggerNode('form', 'trigger.form', formConfig({ path: 'revoked-form', revoked: true })),
    );
    const formGet = await request(server.app).get('/api/forms/revoked-form');
    expect(formGet.status).toBe(410);
    expect(formGet.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.revoked });
    const formPost = await request(server.app).post('/api/forms/revoked-form').send({ email: 'a@example.com' });
    expect(formPost.status).toBe(410);
    expect(formPost.body.error).toBe(PUBLIC_LIMIT_ERRORS.revoked);

    const chat = await createServerWorkflow(
      server.app,
      'Revoked chat',
      triggerNode('chat', 'trigger.chat', chatConfig({ path: 'revoked-chat', revoked: true })),
    );
    const chatGet = await request(server.app).get('/api/chat/revoked-chat');
    expect(chatGet.status).toBe(410);
    expect(chatGet.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.revoked });
    const chatPost = await request(server.app).post('/api/chat/revoked-chat').send({ message: 'Hello' });
    expect(chatPost.status).toBe(410);
    expect(chatPost.body.error).toBe(PUBLIC_LIMIT_ERRORS.revoked);

    const hook = await createServerWorkflow(
      server.app,
      'Revoked hook',
      triggerNode('hook', 'trigger.webhook', webhookConfig({ path: 'revoked-hook', revoked: true })),
    );
    // Revocation runs before webhook method and auth checks.
    const wrongMethod = await request(server.app).get('/api/webhooks/revoked-hook');
    expect(wrongMethod.status).toBe(410);
    expect(wrongMethod.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.revoked });
    const wrongAuth = await request(server.app)
      .post('/api/webhooks/revoked-hook')
      .set('X-Hook-Token', 'wrong')
      .send({ ok: true });
    expect(wrongAuth.status).toBe(410);
    expect(wrongAuth.body).toEqual({ error: PUBLIC_LIMIT_ERRORS.revoked });

    const entries = (await request(server.app).get('/api/webhook-log?path=revoked-hook').set(AUTH)).body
      .entries as WebhookLogEntry[];
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.outcome === 'revoked' && entry.status === 410)).toBe(true);
    expect(entries[0].executionId).toBeUndefined();

    // Replay skips revocation and runs the workflow directly.
    const replay = await request(server.app).post(`/api/webhook-log/${entries[0].id}/replay`).set(AUTH).send({});
    expect(replay.status, JSON.stringify(replay.body)).toBe(200);
    expect(replay.body.entry).toMatchObject({ path: 'revoked-hook', outcome: 'accepted', status: 200 });

    await updateServerTrigger(server.app, form, triggerNode('form', 'trigger.form', formConfig({ path: 'revoked-form' })));
    const restoredForm = await request(server.app).get('/api/forms/revoked-form');
    expect(restoredForm.status).toBe(200);

    await updateServerTrigger(server.app, chat, triggerNode('chat', 'trigger.chat', chatConfig({ path: 'revoked-chat' })));
    const restoredChatGet = await request(server.app).get('/api/chat/revoked-chat');
    expect(restoredChatGet.status).toBe(200);
    const restoredChat = await request(server.app).post('/api/chat/revoked-chat').send({ message: 'Hello' });
    expect(restoredChat.status).toBe(200);
    expect(restoredChat.body.ok).toBe(true);

    await updateServerTrigger(
      server.app,
      hook,
      triggerNode('hook', 'trigger.webhook', webhookConfig({ path: 'revoked-hook' })),
    );
    const restoredHook = await request(server.app)
      .post('/api/webhooks/revoked-hook')
      .set('X-Hook-Token', 'hook-secret-123')
      .send({ ok: true });
    expect(restoredHook.status).toBe(200);
    expect(restoredHook.body.ok).toBe(true);
  });

  it('redacts a custom auth header on revoked and wrong-method webhook attempts', async () => {
    const hook = await createServerWorkflow(
      server.app,
      'Custom header hook',
      triggerNode(
        'hook',
        'trigger.webhook',
        webhookConfig({
          path: 'custom-header-hook',
          authHeader: 'X-Customer',
          authToken: 'customer-secret-value',
          revoked: true,
        }),
      ),
    );
    const revokedGet = await request(server.app)
      .get('/api/webhooks/custom-header-hook')
      .set('X-Customer', 'customer-secret-value');
    expect(revokedGet.status).toBe(410);
    let entries = (await request(server.app).get('/api/webhook-log?path=custom-header-hook').set(AUTH)).body
      .entries as WebhookLogEntry[];
    expect(entries).toHaveLength(1);
    expect(entries[0].headers?.['x-customer']).toBe('[redacted]');

    await updateServerTrigger(
      server.app,
      hook,
      triggerNode(
        'hook',
        'trigger.webhook',
        webhookConfig({ path: 'custom-header-hook', authHeader: 'X-Customer', authToken: 'customer-secret-value' }),
      ),
    );
    const wrongMethod = await request(server.app)
      .get('/api/webhooks/custom-header-hook')
      .set('X-Customer', 'customer-secret-value');
    expect(wrongMethod.status).toBe(405);
    entries = (await request(server.app).get('/api/webhook-log?path=custom-header-hook').set(AUTH)).body
      .entries as WebhookLogEntry[];
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.headers?.['x-customer'] === '[redacted]')).toBe(true);
  });

  it('rotates links to a new path while keeping counters, limits, and expiry', async () => {
    const form = await createServerWorkflow(
      server.app,
      'Rotated form',
      triggerNode('form', 'trigger.form', formConfig({ path: 'rotate-form', maxSubmissions: 2 })),
    );
    const first = await request(server.app).post('/api/forms/rotate-form').send({ email: 'one@example.com' });
    expect(first.status).toBe(200);
    expect(server.store.getPublicSubmissionCount(publicLimitKey(form.id, 'form'))).toBe(1);

    const newFormPath = rotatePublicPath('trigger.form');
    await updateServerTrigger(
      server.app,
      form,
      triggerNode('form', 'trigger.form', formConfig({ path: newFormPath, maxSubmissions: 2 })),
    );
    expect((await request(server.app).get('/api/forms/rotate-form')).status).toBe(404);
    expect((await request(server.app).post('/api/forms/rotate-form').send({ email: 'old@example.com' })).status).toBe(404);
    expect((await request(server.app).post(`/api/forms/${newFormPath}`).send({ email: 'two@example.com' })).status).toBe(
      200,
    );
    const blocked = await request(server.app).post(`/api/forms/${newFormPath}`).send({ email: 'three@example.com' });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ error: PUBLIC_LIMIT_ERRORS.limitReached });
    expect(server.store.getPublicSubmissionCount(publicLimitKey(form.id, 'form'))).toBe(2);

    // Rotating an expired link still returns HTTP 410 on the new path.
    const expired = await createServerWorkflow(
      server.app,
      'Rotated expired chat',
      triggerNode('chat', 'trigger.chat', chatConfig({ path: 'rotate-expired-chat', expiresAt: isoIn(-60_000) })),
    );
    const expiredPath = rotatePublicPath('trigger.chat');
    await updateServerTrigger(
      server.app,
      expired,
      triggerNode('chat', 'trigger.chat', chatConfig({ path: expiredPath, expiresAt: isoIn(-60_000) })),
    );
    const expiredRes = await request(server.app).post(`/api/chat/${expiredPath}`).send({ message: 'Hi' });
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.body.error).toBe(PUBLIC_LIMIT_ERRORS.expired);

    // Rotating a revoked webhook clears the old path and works on the new one.
    const revokedHook = await createServerWorkflow(
      server.app,
      'Rotated hook',
      triggerNode('hook', 'trigger.webhook', webhookConfig({ path: 'rotate-hook', revoked: true })),
    );
    const newHookPath = rotatePublicPath('trigger.webhook');
    await updateServerTrigger(
      server.app,
      revokedHook,
      triggerNode('hook', 'trigger.webhook', webhookConfig({ path: newHookPath })),
    );
    expect(
      (
        await request(server.app)
          .post('/api/webhooks/rotate-hook')
          .set('X-Hook-Token', 'hook-secret-123')
          .send({ ok: true })
      ).status,
    ).toBe(404);
    const newHook = await request(server.app)
      .post(`/api/webhooks/${newHookPath}`)
      .set('X-Hook-Token', 'hook-secret-123')
      .send({ ok: true });
    expect(newHook.status).toBe(200);
    expect(newHook.body.ok).toBe(true);
  });
});

describe('browser public link revocation parity', () => {
  it('redacts custom auth headers on revoked and wrong-method local webhooks', async () => {
    const backend = new BrowserBackend(memoryStorage());
    const hook = await createBrowserWorkflow(
      backend,
      'Local custom header',
      triggerNode(
        'hook',
        'trigger.webhook',
        webhookConfig({
          path: 'local-custom-hook',
          authHeader: 'X-Customer',
          authToken: 'customer-secret-value',
          revoked: true,
        }),
      ),
    );
    const options = { headers: { 'X-Customer': 'customer-secret-value' } };
    await expect(
      backend.request('GET', '/api/webhooks/local-custom-hook', undefined, options),
    ).rejects.toMatchObject({ status: 410 });
    let { entries } = (await backend.request('GET', '/api/webhook-log?path=local-custom-hook')) as {
      entries: WebhookLogEntry[];
    };
    expect(entries).toHaveLength(1);
    expect(entries[0].headers?.['x-customer']).toBe('[redacted]');

    await updateBrowserTrigger(
      backend,
      hook,
      triggerNode(
        'hook',
        'trigger.webhook',
        webhookConfig({ path: 'local-custom-hook', authHeader: 'X-Customer', authToken: 'customer-secret-value' }),
      ),
    );
    await expect(
      backend.request('GET', '/api/webhooks/local-custom-hook', undefined, options),
    ).rejects.toMatchObject({ status: 405 });
    ({ entries } = (await backend.request('GET', '/api/webhook-log?path=local-custom-hook')) as {
      entries: WebhookLogEntry[];
    });
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.headers?.['x-customer'] === '[redacted]')).toBe(true);
  });

  it('blocks, logs, restores, and rotates form, chat, and webhook links locally', async () => {
    const backend = new BrowserBackend(memoryStorage());

    const form = await createBrowserWorkflow(
      backend,
      'Local revoked form',
      triggerNode('form', 'trigger.form', formConfig({ path: 'local-revoked-form', revoked: true })),
    );
    await expect(backend.request('GET', '/api/forms/local-revoked-form')).rejects.toMatchObject({
      status: 410,
      message: PUBLIC_LIMIT_ERRORS.revoked,
    });
    await expect(
      backend.request('POST', '/api/forms/local-revoked-form', { email: 'a@example.com' }),
    ).rejects.toMatchObject({ status: 410, message: PUBLIC_LIMIT_ERRORS.revoked });

    const chat = await createBrowserWorkflow(
      backend,
      'Local revoked chat',
      triggerNode('chat', 'trigger.chat', chatConfig({ path: 'local-revoked-chat', revoked: true })),
    );
    await expect(backend.request('GET', '/api/chat/local-revoked-chat')).rejects.toMatchObject({
      status: 410,
      message: PUBLIC_LIMIT_ERRORS.revoked,
    });
    await expect(backend.request('POST', '/api/chat/local-revoked-chat', { message: 'Hello' })).rejects.toMatchObject({
      status: 410,
      message: PUBLIC_LIMIT_ERRORS.revoked,
    });

    const hook = await createBrowserWorkflow(
      backend,
      'Local revoked hook',
      triggerNode('hook', 'trigger.webhook', webhookConfig({ path: 'local-revoked-hook', revoked: true })),
    );
    await expect(
      backend.request(
        'POST',
        '/api/webhooks/local-revoked-hook',
        { ok: true },
        { headers: { 'X-Hook-Token': 'wrong' } },
      ),
    ).rejects.toMatchObject({ status: 410, message: PUBLIC_LIMIT_ERRORS.revoked });
    const { entries } = (await backend.request('GET', '/api/webhook-log?path=local-revoked-hook')) as {
      entries: WebhookLogEntry[];
    };
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ outcome: 'revoked', status: 410 });
    expect(entries[0].executionId).toBeUndefined();

    const replay = (await backend.request('POST', `/api/webhook-log/${entries[0].id}/replay`, {})) as {
      entry: WebhookLogEntry;
    };
    expect(replay.entry).toMatchObject({ path: 'local-revoked-hook', outcome: 'accepted', status: 200 });

    await updateBrowserTrigger(
      backend,
      form,
      triggerNode('form', 'trigger.form', formConfig({ path: 'local-revoked-form' })),
    );
    const restoredForm = await backend.request('GET', '/api/forms/local-revoked-form');
    expect(restoredForm).toBeTruthy();

    await updateBrowserTrigger(
      backend,
      chat,
      triggerNode('chat', 'trigger.chat', chatConfig({ path: 'local-revoked-chat' })),
    );
    const restoredChat = (await backend.request('POST', '/api/chat/local-revoked-chat', { message: 'Hello' })) as {
      ok: boolean;
    };
    expect(restoredChat.ok).toBe(true);

    await updateBrowserTrigger(
      backend,
      hook,
      triggerNode('hook', 'trigger.webhook', webhookConfig({ path: 'local-revoked-hook' })),
    );
    const restoredHook = (await backend.request(
      'POST',
      '/api/webhooks/local-revoked-hook',
      { ok: true },
      { headers: { 'X-Hook-Token': 'hook-secret-123' } },
    )) as { ok: boolean };
    expect(restoredHook.ok).toBe(true);

    const rotating = await createBrowserWorkflow(
      backend,
      'Local rotate',
      triggerNode('form', 'trigger.form', formConfig({ path: 'local-rotate-form', maxSubmissions: 2 })),
    );
    const first = (await backend.request('POST', '/api/forms/local-rotate-form', { email: 'one@example.com' })) as {
      ok: boolean;
    };
    expect(first.ok).toBe(true);
    const newPath = rotatePublicPath('trigger.form');
    await updateBrowserTrigger(
      backend,
      rotating,
      triggerNode('form', 'trigger.form', formConfig({ path: newPath, maxSubmissions: 2 })),
    );
    await expect(
      backend.request('POST', '/api/forms/local-rotate-form', { email: 'old@example.com' }),
    ).rejects.toMatchObject({ status: 404 });
    const second = (await backend.request('POST', `/api/forms/${newPath}`, { email: 'two@example.com' })) as {
      ok: boolean;
    };
    expect(second.ok).toBe(true);
    await expect(
      backend.request('POST', `/api/forms/${newPath}`, { email: 'three@example.com' }),
    ).rejects.toMatchObject({ status: 429, message: PUBLIC_LIMIT_ERRORS.limitReached });
    expect(backend.getStore().getPublicSubmissionCount(publicLimitKey(rotating.id, 'form'))).toBe(2);
  });
});
