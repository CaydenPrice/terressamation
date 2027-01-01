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
  WEBHOOK_LOG_LIMIT,
  filterWebhookLog,
  normalizeWebhookLog,
  normalizeWebhookLogEntry,
  parseWebhookLogFilters,
  sanitizeWebhookBody,
  sanitizeWebhookHeaders,
  sanitizeWebhookQuery,
  webhookOutcomeForStatus,
  type WebhookLogEntry,
} from '../shared/webhook-log';
import type { Execution, Workflow, WorkflowNode } from '../shared/types';

const STUDIO_KEY = 'studio-test-key-webhook-log-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };

function triggerNode(config: Record<string, unknown>, id = 'hook'): WorkflowNode {
  return {
    id,
    type: 'trigger.webhook',
    name: 'Hook',
    position: { x: 0, y: 0 },
    config,
  };
}

function setNode(id = 'set'): WorkflowNode {
  return {
    id,
    type: 'core.set',
    name: 'Set',
    position: { x: 260, y: 0 },
    config: { fields: [{ name: 'seen', value: 'yes' }] },
  };
}

function stopNode(): WorkflowNode {
  return {
    id: 'stop',
    type: 'core.stopError',
    name: 'Stop',
    position: { x: 260, y: 0 },
    config: { message: 'Boom' },
  };
}

function edgeTo(target: string): { id: string; source: string; sourceHandle: string; target: string; targetHandle: string } {
  return { id: 'e1', source: 'hook', sourceHandle: 'main', target, targetHandle: 'main' };
}

function workflowBody(name: string, trigger: WorkflowNode, next: WorkflowNode[] = [setNode()]) {
  return {
    name,
    workflow: {
      nodes: [trigger, ...next],
      edges: next.map((node) => edgeTo(node.id)),
    },
  };
}

function makeEntry(overrides: Partial<WebhookLogEntry> = {}): WebhookLogEntry {
  return {
    id: `whl_${Math.random().toString(36).slice(2, 12)}`,
    at: new Date().toISOString(),
    method: 'POST',
    path: 'unit-hook',
    status: 200,
    outcome: 'accepted',
    headers: {},
    ...overrides,
  };
}

describe('webhook log helpers', () => {
  it('redacts sensitive headers and prioritizes them within the cap', () => {
    const headers: Record<string, string> = {
      'X-Trace': 'trace-1',
      Authorization: 'Bearer TOP_SECRET',
      Cookie: 'session=COOKIE_SECRET',
      'X-Api-Key': 'API_KEY_SECRET',
      'X-Custom-Signature': 'SIG_SECRET',
    };
    for (let i = 0; i < 30; i += 1) headers[`X-Filler-${i}`] = `value-${i}`;
    const safe = sanitizeWebhookHeaders(headers, ['X-Custom-Signature']);
    expect(Object.keys(safe)).toHaveLength(20);
    expect(safe.Authorization).toBe('[redacted]');
    expect(safe.Cookie).toBe('[redacted]');
    expect(safe['X-Api-Key']).toBe('[redacted]');
    expect(safe['X-Custom-Signature']).toBe('[redacted]');
    expect(safe['X-Trace']).toBe('trace-1');
    expect(JSON.stringify(safe)).not.toContain('TOP_SECRET');
    expect(JSON.stringify(safe)).not.toContain('COOKIE_SECRET');
    expect(JSON.stringify(safe)).not.toContain('API_KEY_SECRET');
    expect(JSON.stringify(safe)).not.toContain('SIG_SECRET');
  });

  it('redacts sensitive body and query fields, drops prototype keys, and caps size', () => {
    const body = JSON.parse(
      '{"password":"P_SECRET","nested":{"apiKey":"K_SECRET","note":"ok"},"list":[{"token":"T_SECRET"},{"name":"Ada"}],"__proto__":{"polluted":true}}',
    ) as Record<string, unknown>;
    const safe = sanitizeWebhookBody(body) as Record<string, unknown>;
    expect(safe.password).toBe('[redacted]');
    expect((safe.nested as Record<string, unknown>).apiKey).toBe('[redacted]');
    expect((safe.nested as Record<string, unknown>).note).toBe('ok');
    expect(JSON.stringify(safe)).not.toContain('P_SECRET');
    expect(JSON.stringify(safe)).not.toContain('K_SECRET');
    expect(JSON.stringify(safe)).not.toContain('T_SECRET');
    expect(Object.prototype.hasOwnProperty.call(safe, '__proto__')).toBe(false);
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();

    const longString = sanitizeWebhookBody({ text: 'x'.repeat(9000) }) as { text: string };
    expect(longString.text.length).toBeLessThanOrEqual(4001);
    expect(longString.text.endsWith('…')).toBe(true);
    const huge = sanitizeWebhookBody({ a: 'x'.repeat(4000), b: 'y'.repeat(4000), c: 'z'.repeat(4000) });
    expect(huge).toEqual({ _truncated: 'Request body was too large to keep.' });

    const query = sanitizeWebhookQuery(new URLSearchParams('token=Q_SECRET&name=Ada&password=PW_SECRET'));
    expect(query).toEqual({ token: '[redacted]', name: 'Ada', password: '[redacted]' });
  });

  it('normalizes, filters, and caps entries and validates list queries', () => {
    const normalized = normalizeWebhookLogEntry({
      id: 'whl_1',
      at: 'not-a-date',
      method: 'post',
      path: '/hooked/',
      status: 200,
      outcome: 'accepted',
      headers: { Authorization: 'Bearer LEAK', 'X-A': '1' },
      body: { token: 'BODY_SECRET', ok: true },
    });
    expect(normalized).toMatchObject({
      id: 'whl_1',
      method: 'POST',
      path: 'hooked',
      status: 200,
      outcome: 'accepted',
      headers: { Authorization: '[redacted]', 'X-A': '1' },
    });
    expect(JSON.stringify(normalized)).not.toContain('LEAK');
    expect(JSON.stringify(normalized)).not.toContain('BODY_SECRET');
    expect(normalizeWebhookLogEntry('bad')).toBeNull();

    const many = Array.from({ length: 230 }, (_, index) =>
      makeEntry({ id: `whl_${index}`, path: index % 2 ? 'odd' : 'even', outcome: index % 3 ? 'accepted' : 'failed' }),
    );
    const capped = normalizeWebhookLog([...many, many[0]]);
    expect(capped).toHaveLength(WEBHOOK_LOG_LIMIT);
    expect(new Set(capped.map((entry) => entry.id)).size).toBe(WEBHOOK_LOG_LIMIT);
    expect(filterWebhookLog(capped, { path: 'odd', limit: 5 })).toHaveLength(5);
    expect(filterWebhookLog(capped, { outcome: 'failed' }).every((entry) => entry.outcome === 'failed')).toBe(true);

    expect(parseWebhookLogFilters({ path: '/x/', outcome: 'accepted', limit: '999' })).toEqual({
      filters: { limit: 200, path: 'x', outcome: 'accepted' },
    });
    expect(parseWebhookLogFilters({ outcome: 'bogus' })).toEqual({ error: 'Unknown webhook log outcome.' });
    expect(webhookOutcomeForStatus(401)).toBe('auth_failed');
    expect(webhookOutcomeForStatus(405)).toBe('method_not_allowed');
    expect(webhookOutcomeForStatus(410)).toBe('expired');
    expect(webhookOutcomeForStatus(429)).toBe('limit_reached');
    expect(webhookOutcomeForStatus(500)).toBe('failed');
  });
});

describe('server webhook request log', () => {
  let dir: string;
  let store: Store;
  let app: Express;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-webhook-log-'));
    store = new Store(dir);
    app = createApp(store, { accessKey: STUDIO_KEY });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function createActiveWorkflow(
    name: string,
    config: Record<string, unknown>,
    next: WorkflowNode[] = [setNode()],
  ): Promise<Workflow> {
    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send(workflowBody(name, triggerNode(config), next));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const saved = await request(app)
      .put(`/api/workflows/${created.body.workflow.id}`)
      .set(AUTH)
      .send({ active: true });
    expect(saved.status).toBe(200);
    return saved.body.workflow as Workflow;
  }

  it('logs accepted requests with redacted details and persists them safely', async () => {
    const workflow = await createActiveWorkflow('Logged hook', {
      path: 'log-hook',
      method: 'POST',
      auth: 'none',
    });
    const res = await request(app)
      .post('/api/webhooks/log-hook')
      .set('Authorization', 'Bearer TOP_SECRET_HEADER')
      .set('X-Trace', 'trace-1')
      .send({ ping: true, password: 'BODY_SECRET_PASSWORD', nested: { apiKey: 'BODY_SECRET_KEY', note: 'ok' } });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    const list = await request(app).get('/api/webhook-log').set(AUTH);
    expect(list.status).toBe(200);
    expect(list.body.entries).toHaveLength(1);
    const entry = list.body.entries[0] as WebhookLogEntry;
    expect(entry).toMatchObject({
      method: 'POST',
      path: 'log-hook',
      status: 200,
      outcome: 'accepted',
      workflowId: workflow.id,
      workflowName: 'Logged hook',
      nodeId: 'hook',
      nodeName: 'Hook',
      executionId: res.body.executionId,
    });
    expect(entry.headers.authorization).toBe('[redacted]');
    expect(entry.headers['x-trace']).toBe('trace-1');
    expect(entry.body).toMatchObject({
      ping: true,
      password: '[redacted]',
      nested: { apiKey: '[redacted]', note: 'ok' },
    });
    const serialized = JSON.stringify(list.body);
    expect(serialized).not.toContain('TOP_SECRET_HEADER');
    expect(serialized).not.toContain('BODY_SECRET_PASSWORD');
    expect(serialized).not.toContain('BODY_SECRET_KEY');

    const logFile = path.join(dir, 'webhook-log.json');
    const fileText = fs.readFileSync(logFile, 'utf8');
    expect(fileText).not.toContain('TOP_SECRET_HEADER');
    expect(fileText).not.toContain('BODY_SECRET_PASSWORD');
    expect(fileText).not.toContain('BODY_SECRET_KEY');
    if (process.platform !== 'win32') {
      expect(fs.statSync(logFile).mode & 0o777).toBe(0o600);
    }
  });

  it('logs auth failures, wrong methods, missing paths, expiry, limits, and failed runs', async () => {
    await createActiveWorkflow('HMAC hook', {
      path: 'auth-hook',
      method: 'POST',
      auth: 'hmac',
      hmacSecret: 'hmac-secret-value',
      hmacHeader: 'X-Custom-Signature',
    });
    const authFail = await request(app)
      .post('/api/webhooks/auth-hook')
      .set('X-Custom-Signature', `sha256=${'a'.repeat(64)}`)
      .send({ ping: true });
    expect(authFail.status).toBe(401);

    const wrongMethod = await request(app).get('/api/webhooks/auth-hook');
    // Wrong method is checked before auth; make sure a POST trigger rejects GET with 405.
    expect(wrongMethod.status).toBe(405);

    const missing = await request(app).post('/api/webhooks/missing-hook').send({});
    expect(missing.status).toBe(404);

    await createActiveWorkflow('Expired hook', {
      path: 'expired-hook',
      method: 'POST',
      auth: 'none',
      expiresAt: '2020-01-01T00:00',
    });
    const expired = await request(app).post('/api/webhooks/expired-hook').send({});
    expect(expired.status).toBe(410);

    await createActiveWorkflow('Limited hook', {
      path: 'limited-hook',
      method: 'POST',
      auth: 'none',
      maxSubmissions: 1,
    });
    expect((await request(app).post('/api/webhooks/limited-hook').send({})).status).toBe(200);
    expect((await request(app).post('/api/webhooks/limited-hook').send({})).status).toBe(429);

    await createActiveWorkflow('Broken hook', { path: 'broken-hook', method: 'POST', auth: 'none' }, [stopNode()]);
    const broken = await request(app).post('/api/webhooks/broken-hook').send({});
    expect(broken.status).toBe(500);
    expect(typeof broken.body.executionId).toBe('string');

    const list = await request(app).get('/api/webhook-log').set(AUTH);
    const entries = list.body.entries as WebhookLogEntry[];
    const byPath = (p: string, outcome: string) =>
      entries.find((entry) => entry.path === p && entry.outcome === outcome);

    const authEntry = byPath('auth-hook', 'auth_failed');
    expect(authEntry).toMatchObject({ status: 401, method: 'POST', workflowName: 'HMAC hook' });
    expect(authEntry?.headers['x-custom-signature']).toBe('[redacted]');
    expect(byPath('auth-hook', 'method_not_allowed')).toMatchObject({ status: 405, method: 'GET' });
    expect(byPath('missing-hook', 'not_found')).toMatchObject({ status: 404 });
    expect(byPath('missing-hook', 'not_found')?.workflowName).toBeUndefined();
    expect(byPath('expired-hook', 'expired')).toMatchObject({ status: 410, workflowName: 'Expired hook' });
    expect(byPath('limited-hook', 'limit_reached')).toMatchObject({ status: 429 });
    const failedEntry = byPath('broken-hook', 'failed');
    expect(failedEntry).toMatchObject({ status: 500, executionId: broken.body.executionId, workflowName: 'Broken hook' });
    expect(JSON.stringify(list.body)).not.toContain('hmac-secret-value');
    expect(JSON.stringify(list.body)).not.toContain('a'.repeat(64));
  });

  it('filters the log, requires studio auth, clears it, and caps entries', async () => {
    const workflow = await createActiveWorkflow('Filter hook', { path: 'filter-hook', method: 'POST', auth: 'none' });
    for (let i = 0; i < 3; i += 1) {
      await request(app).post('/api/webhooks/filter-hook').send({ index: i });
    }
    await request(app).post('/api/webhooks/unknown-hook').send({});

    expect((await request(app).get('/api/webhook-log')).status).toBe(401);
    expect((await request(app).delete('/api/webhook-log')).status).toBe(401);
    expect((await request(app).post('/api/webhook-log/x/replay')).status).toBe(401);

    const filtered = await request(app).get('/api/webhook-log?path=filter-hook&outcome=accepted&limit=2').set(AUTH);
    expect(filtered.status).toBe(200);
    expect(filtered.body.entries).toHaveLength(2);
    expect(filtered.body.entries.every((entry: WebhookLogEntry) => entry.path === 'filter-hook')).toBe(true);
    expect(filtered.body.entries[0].workflowId).toBe(workflow.id);

    const badOutcome = await request(app).get('/api/webhook-log?outcome=nope').set(AUTH);
    expect(badOutcome.status).toBe(400);
    expect(badOutcome.body).toEqual({ error: 'Unknown webhook log outcome.' });

    const cleared = await request(app).delete('/api/webhook-log').set(AUTH);
    expect(cleared.status).toBe(200);
    const empty = await request(app).get('/api/webhook-log').set(AUTH);
    expect(empty.body.entries).toEqual([]);

    for (let i = 0; i < 205; i += 1) {
      store.addWebhookLog(makeEntry({ id: `whl_cap_${i}`, path: 'cap-hook' }));
    }
    const capped = await request(app).get('/api/webhook-log?limit=200').set(AUTH);
    expect(capped.body.entries).toHaveLength(WEBHOOK_LOG_LIMIT);
    expect(capped.body.entries[0].id).toBe('whl_cap_204');
    expect(capped.body.entries.some((entry: WebhookLogEntry) => entry.id === 'whl_cap_0')).toBe(false);
  });

  it('replays accepted entries with redacted saved data and reports missing workflows', async () => {
    await createActiveWorkflow('Replay hook', { path: 'replay-hook', method: 'POST', auth: 'header', authHeader: 'X-Replay-Token', authToken: 'secret-token' });
    const first = await request(app)
      .post('/api/webhooks/replay-hook')
      .set('X-Replay-Token', 'secret-token')
      .send({ password: 'REPLAY_SECRET', task: 'first' });
    expect(first.status).toBe(200);
    const before = (await request(app).get('/api/webhook-log').set(AUTH)).body.entries as WebhookLogEntry[];
    expect(before).toHaveLength(1);
    const original = before[0];
    expect(original.headers['x-replay-token']).toBe('[redacted]');
    expect((original.body as Record<string, unknown>).password).toBe('[redacted]');

    const replay = await request(app).post(`/api/webhook-log/${original.id}/replay`).set(AUTH).send({});
    expect(replay.status, JSON.stringify(replay.body)).toBe(200);
    expect(replay.body.entry).toMatchObject({
      path: 'replay-hook',
      method: 'POST',
      status: 200,
      outcome: 'accepted',
      replayedFrom: original.id,
    });
    expect(replay.body.entry.executionId).not.toBe(original.executionId);
    const execution = replay.body.execution as Execution;
    expect(execution.status).toBe('success');
    expect(JSON.stringify(execution)).not.toContain('secret-token');
    expect(JSON.stringify(execution)).not.toContain('REPLAY_SECRET');
    const triggerStep = execution.steps.find((step) => step.nodeId === 'hook');
    const triggerJson = triggerStep?.output?.main?.[0]?.json as { body?: Record<string, unknown> } | undefined;
    expect(triggerJson?.body?.password).toBe('[redacted]');
    expect(triggerJson?.body?.task).toBe('first');

    const after = (await request(app).get('/api/webhook-log').set(AUTH)).body.entries as WebhookLogEntry[];
    expect(after).toHaveLength(2);
    expect(after[0].replayedFrom).toBe(original.id);

    const unknown = await request(app).post('/api/webhook-log/missing/replay').set(AUTH).send({});
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: 'Webhook log entry not found.' });

    // A logged GET against a POST-only trigger records a 405 entry; replaying it is also a method mismatch.
    await request(app).get('/api/webhooks/replay-hook').send();
    const log = (await request(app).get('/api/webhook-log?path=replay-hook&outcome=method_not_allowed').set(AUTH)).body
      .entries as WebhookLogEntry[];
    expect(log).toHaveLength(1);
    const mismatch = await request(app).post(`/api/webhook-log/${log[0].id}/replay`).set(AUTH).send({});
    expect(mismatch.status).toBe(405);

    // Deactivate every workflow at the path and confirm replay reports no active listener.
    const workflows = store.listWorkflows();
    for (const workflow of workflows) store.saveWorkflow(workflow.id, { active: false });
    const none = await request(app).post(`/api/webhook-log/${original.id}/replay`).set(AUTH).send({});
    expect(none.status).toBe(404);
    expect(none.body.error).toContain('No active workflow is listening');
  });

  it('reloads saved entries from disk and tolerates corrupt log files', async () => {
    store.addWebhookLog(makeEntry({ id: 'whl_persist', path: 'persist-hook' }));
    const reloaded = new Store(dir);
    const reloadedApp = createApp(reloaded, { accessKey: STUDIO_KEY });
    const list = await request(reloadedApp).get('/api/webhook-log').set(AUTH);
    expect(list.body.entries).toHaveLength(1);
    expect(list.body.entries[0].id).toBe('whl_persist');

    fs.writeFileSync(path.join(dir, 'webhook-log.json'), '{broken json', 'utf8');
    const broken = new Store(dir);
    expect(broken.listWebhookLog()).toEqual([]);
  });
});

describe('browser webhook request log parity', () => {
  function makeBackend(storage = memoryStorage()) {
    return { storage, backend: new BrowserBackend(storage) };
  }

  async function createActiveWorkflow(
    backend: BrowserBackend,
    name: string,
    config: Record<string, unknown>,
    next: WorkflowNode[] = [setNode()],
  ): Promise<Workflow> {
    const created = (await backend.request('POST', '/api/workflows', workflowBody(name, triggerNode(config), next))) as {
      workflow: Workflow;
    };
    const saved = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, { active: true })) as {
      workflow: Workflow;
    };
    return saved.workflow;
  }

  it('logs redacted attempts, persists them locally, and supports clear', async () => {
    const { storage, backend } = makeBackend();
    await createActiveWorkflow(backend, 'Local hook', { path: 'local-hook', method: 'POST', auth: 'none' });
    const ok = (await backend.request(
      'POST',
      '/api/webhooks/local-hook?token=QUERY_SECRET&name=Ada',
      { password: 'LOCAL_BODY_SECRET', task: 'run' },
      { headers: { Authorization: 'Bearer LOCAL_HEADER_SECRET', 'X-Trace': 'trace-browser' } },
    )) as { ok: boolean; executionId: string };
    expect(ok.ok).toBe(true);

    await expect(backend.request('GET', '/api/webhooks/local-hook')).rejects.toMatchObject({ status: 405 });
    await expect(backend.request('POST', '/api/webhooks/missing-local')).rejects.toMatchObject({ status: 404 });

    const { entries } = (await backend.request('GET', '/api/webhook-log')) as { entries: WebhookLogEntry[] };
    expect(entries).toHaveLength(3);
    const accepted = entries.find((entry) => entry.outcome === 'accepted')!;
    expect(accepted).toMatchObject({ path: 'local-hook', method: 'POST', status: 200, executionId: ok.executionId });
    expect(accepted.headers.authorization).toBe('[redacted]');
    expect(accepted.headers['x-trace']).toBe('trace-browser');
    expect(accepted.query).toEqual({ token: '[redacted]', name: 'Ada' });
    expect(accepted.body).toEqual({ password: '[redacted]', task: 'run' });
    expect(entries.some((entry) => entry.outcome === 'method_not_allowed')).toBe(true);
    expect(entries.some((entry) => entry.outcome === 'not_found')).toBe(true);

    const storedState = JSON.parse(storage.getItem('terressamation.browser.v1') ?? '{}') as {
      webhookLog?: WebhookLogEntry[];
    };
    const storedLog = JSON.stringify(storedState.webhookLog ?? []);
    expect(storedState.webhookLog).toHaveLength(3);
    expect(storedLog).not.toContain('LOCAL_BODY_SECRET');
    expect(storedLog).not.toContain('LOCAL_HEADER_SECRET');
    expect(storedLog).not.toContain('QUERY_SECRET');

    const { backend: reopened } = makeBackend(storage);
    const persisted = (await reopened.request('GET', '/api/webhook-log?outcome=accepted')) as { entries: WebhookLogEntry[] };
    expect(persisted.entries).toHaveLength(1);

    await expect(reopened.request('GET', '/api/webhook-log?outcome=bogus')).rejects.toMatchObject({ status: 400 });
  });

  it('logs auth failures and supports replay, limits, and legacy storage', async () => {
    const { storage, backend } = makeBackend();
    await createActiveWorkflow(backend, 'Local HMAC', {
      path: 'local-auth',
      method: 'POST',
      auth: 'hmac',
      hmacSecret: 'local-hmac-secret',
    });
    await expect(
      backend.request('POST', '/api/webhooks/local-auth', { ping: true }, {
        headers: { 'X-Terressamation-Signature': 'sha256=bad' },
      }),
    ).rejects.toMatchObject({ status: 401 });
    const authLog = (await backend.request('GET', '/api/webhook-log?outcome=auth_failed')) as { entries: WebhookLogEntry[] };
    expect(authLog.entries).toHaveLength(1);
    expect(authLog.entries[0].headers['x-terressamation-signature']).toBe('[redacted]');

    const created = await createActiveWorkflow(backend, 'Local replay', { path: 'local-replay', method: 'POST', auth: 'none' });
    const first = (await backend.request('POST', '/api/webhooks/local-replay', {
      password: 'LOCAL_REPLAY_SECRET',
      task: 'alpha',
    })) as { ok: boolean; executionId: string };
    const { entries } = (await backend.request('GET', '/api/webhook-log?path=local-replay')) as {
      entries: WebhookLogEntry[];
    };
    const original = entries[0];
    expect(original.executionId).toBe(first.executionId);
    const replay = (await backend.request('POST', `/api/webhook-log/${original.id}/replay`, {})) as {
      entry: WebhookLogEntry;
      execution: Execution;
    };
    expect(replay.entry).toMatchObject({ replayedFrom: original.id, outcome: 'accepted', status: 200 });
    expect(replay.entry.executionId).not.toBe(original.executionId);
    expect(replay.execution.status).toBe('success');
    expect(JSON.stringify(replay.execution)).not.toContain('LOCAL_REPLAY_SECRET');

    await expect(backend.request('POST', '/api/webhook-log/nope/replay', {})).rejects.toMatchObject({ status: 404 });
    await backend.request('PUT', `/api/workflows/${created.id}`, { active: false });
    await expect(backend.request('POST', `/api/webhook-log/${original.id}/replay`, {})).rejects.toMatchObject({ status: 404 });

    const cleared = (await backend.request('DELETE', '/api/webhook-log')) as { ok: boolean };
    expect(cleared.ok).toBe(true);
    expect(((await backend.request('GET', '/api/webhook-log')) as { entries: WebhookLogEntry[] }).entries).toEqual([]);

    // Legacy browser state without webhookLog loads with an empty log.
    const legacyStorage = memoryStorage();
    legacyStorage.setItem(
      'terressamation.browser.v1',
      JSON.stringify({ version: 1, seeded: true, workflows: [], executions: [] }),
    );
    const legacyBackend = new BrowserBackend(legacyStorage);
    expect(((await legacyBackend.request('GET', '/api/webhook-log')) as { entries: WebhookLogEntry[] }).entries).toEqual([]);

    // Browser store caps at 200 entries and returns the newest first.
    const store = new BrowserStore(memoryStorage());
    for (let i = 0; i < 205; i += 1) store.addWebhookLog(makeEntry({ id: `whl_b_${i}`, path: 'cap' }));
    const capped = store.listWebhookLog({ limit: 200 });
    expect(capped).toHaveLength(WEBHOOK_LOG_LIMIT);
    expect(capped[0].id).toBe('whl_b_204');
  });
});

describe('webhook log page and routing wiring', () => {
  it('adds a route, sidebar link, title, and accessible page controls', () => {
    const page = fs.readFileSync(path.resolve('src/pages/WebhookLog.tsx'), 'utf8');
    expect(page).toContain('<AppShell active="webhook-log">');
    expect(page).toContain('api.listWebhookLog');
    expect(page).toContain('api.clearWebhookLog');
    expect(page).toContain('api.replayWebhookLog');
    expect(page).toContain('aria-expanded={expanded}');
    expect(page).toContain('role="alert"');
    expect(page).toContain('Copy body');
    expect(page).not.toContain('dangerouslySetInnerHTML');
    expect(page).toContain("BROWSER_EDITION ?");

    const app = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(app).toContain("import { WebhookLog } from './pages/WebhookLog'");
    expect(app).toContain('<Route path="/webhook-log" element={<WebhookLog />} />');

    const shell = fs.readFileSync(path.resolve('src/components/AppShell.tsx'), 'utf8');
    expect(shell).toContain("| 'webhook-log'");
    expect(shell).toContain("'/webhook-log': 'Webhook log'");

    const sidebar = fs.readFileSync(path.resolve('src/components/Sidebar.tsx'), 'utf8');
    expect(sidebar).toContain("{ id: 'webhook-log', label: 'Webhook log', to: '/webhook-log', icon: Inbox }");
    expect(sidebar).toContain("aria-current={isActive ? 'page' : undefined}");
  });
});

describe('custom auth header redaction', () => {
  it('redacts header names that contain auth words even when no trigger matched', () => {
    const safe = sanitizeWebhookHeaders({
      'X-My-Auth': 'secret-auth-value',
      'X-Custom-Auth-Header': 'secret-custom-value',
      'X-API-Key': 'secret-key-value',
      'X-Trace-Id': 'trace-123',
    });
    const byName = Object.fromEntries(Object.entries(safe).map(([key, value]) => [key.toLowerCase(), value]));
    expect(byName['x-my-auth']).toBe('[redacted]');
    expect(byName['x-custom-auth-header']).toBe('[redacted]');
    expect(byName['x-api-key']).toBe('[redacted]');
    expect(byName['x-trace-id']).toBe('trace-123');
  });
});
