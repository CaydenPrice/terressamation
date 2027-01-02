import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { resolveAccessKey } from '../server/access';
import { Store } from '../server/store';
import { createExpressionContext, resolveValue } from '../server/expression';

const STUDIO_KEY = 'studio-test-key-1234567890';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };

let dir: string;
let store: Store;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-sec-'));
  store = new Store(dir);
  app = createApp(store, { accessKey: STUDIO_KEY });
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

async function createActiveWorkflow(body: {
  name: string;
  nodes: unknown[];
  edges: unknown[];
}): Promise<{ id: string; workflow: Record<string, unknown> }> {
  const created = await request(app)
    .post('/api/workflows')
    .set(AUTH)
    .send({ name: body.name, workflow: { nodes: body.nodes, edges: body.edges } });
  expect(created.status).toBe(201);
  const id = created.body.workflow.id as string;
  const saved = await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ active: true });
  expect(saved.status).toBe(200);
  return { id, workflow: created.body.workflow };
}

describe('studio access key', () => {
  it('reports lock state and rejects studio API calls without the key', async () => {
    const noKeySession = await request(app).get('/api/session');
    expect(noKeySession.status).toBe(200);
    expect(noKeySession.body).toEqual({ locked: true, unlocked: false });

    const badSession = await request(app).get('/api/session').set('Authorization', 'Bearer wrong-key');
    expect(badSession.status).toBe(401);
    expect(badSession.body.code).toBe('access_key_required');

    const goodSession = await request(app).get('/api/session').set(AUTH);
    expect(goodSession.status).toBe(200);
    expect(goodSession.body).toEqual({ locked: true, unlocked: true });

    const locked = await request(app).get('/api/workflows');
    expect(locked.status).toBe(401);
    expect(locked.body).toMatchObject({ code: 'access_key_required' });
    expect(JSON.stringify(locked.body)).not.toContain(STUDIO_KEY);

    const wrong = await request(app).get('/api/workflows').set('Authorization', 'Bearer not-the-key');
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe('access_key_required');

    expect((await request(app).get('/api/api-keys')).status).toBe(401);
    expect((await request(app).post('/api/api-keys').send({ name: 'evil' })).status).toBe(401);
    expect((await request(app).get('/api/health')).status).toBe(200);
    expect((await request(app).get('/api/workflows').set(AUTH)).status).toBe(200);
    expect((await request(app).get('/api/workflows').set('X-Terressamation-Key', STUDIO_KEY)).status).toBe(200);
  });

  it('leaves public triggers, API v1, and health reachable without the studio key', async () => {
    const { workflow } = await createActiveWorkflow({
      name: 'Notify',
      nodes: [
        { id: 'hook', type: 'trigger.webhook', name: 'Hook', position: { x: 0, y: 0 }, config: { path: 'public-hook', method: 'POST' } },
        { id: 'set', type: 'core.set', name: 'Mark', position: { x: 240, y: 0 }, config: { fields: [{ name: 'seen', value: 'yes' }] } },
      ],
      edges: [{ id: 'e1', source: 'hook', target: 'set' }],
    });
    expect(workflow.name).toBe('Notify');

    expect((await request(app).post('/api/webhooks/public-hook').send({ ok: true })).status).toBe(200);
    expect((await request(app).get('/api/forms/public-form')).status).toBe(404);
    expect((await request(app).get('/api/chat/public-chat')).status).toBe(404);

    const form = await createActiveWorkflow({
      name: 'Public form',
      nodes: [
        {
          id: 'form',
          type: 'trigger.form',
          name: 'Form',
          position: { x: 0, y: 0 },
          config: { path: 'open-form', title: 'Open form', fields: [{ name: 'email', label: 'Email', type: 'email', required: true }] },
        },
      ],
      edges: [],
    });
    expect(form.id).toBeTruthy();
    expect((await request(app).get('/api/forms/open-form')).status).toBe(200);

    const chat = await createActiveWorkflow({
      name: 'Public chat',
      nodes: [
        {
          id: 'chat',
          type: 'trigger.chat',
          name: 'Chat',
          position: { x: 0, y: 0 },
          config: { path: 'open-chat', title: 'Open chat', greeting: 'Hi' },
        },
      ],
      edges: [],
    });
    expect(chat.id).toBeTruthy();
    expect((await request(app).get('/api/chat/open-chat')).status).toBe(200);

    const keyRes = await request(app).post('/api/api-keys').set(AUTH).send({ name: 'public api' });
    expect(keyRes.status).toBe(201);
    const apiKey = keyRes.body.key as string;
    const v1 = await request(app).get('/api/v1/workflows').set('X-API-Key', apiKey);
    expect(v1.status).toBe(200);
    expect((await request(app).get('/api/v1/workflows')).status).toBe(401);
  });

  it('rate limits wrong access keys but still lets the correct key in afterwards', async () => {
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      const res = await request(app).get('/api/session').set('Authorization', `Bearer wrong-${attempt}`);
      expect(res.status).toBe(401);
    }
    const limited = await request(app).get('/api/session').set('Authorization', 'Bearer wrong-9');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    const correct = await request(app).get('/api/session').set(AUTH);
    expect(correct.status).toBe(200);
    expect(correct.body).toEqual({ locked: true, unlocked: true });
  });

  it('keeps development open when no key is configured', async () => {
    const open = createApp(store);
    expect((await request(open).get('/api/session')).body).toEqual({ locked: false, unlocked: true });
    expect((await request(open).get('/api/workflows')).status).toBe(200);
  });
});

describe('request protections', () => {
  it('blocks cross-origin state changes but allows the studio UI origin', async () => {
    const same = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .set('Host', 'studio.example')
      .set('Origin', 'http://studio.example')
      .send({ name: 'Same origin' });
    expect(same.status).toBe(201);

    // Behind a proxy that rewrites Host, browsers still send Sec-Fetch-Site: same-origin.
    const proxied = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .set('Origin', 'https://studio.example')
      .set('Host', 'internal-upstream:3001')
      .set('Sec-Fetch-Site', 'same-origin')
      .send({ name: 'Proxied same origin' });
    expect(proxied.status).toBe(201);

    const sameSite = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .set('Sec-Fetch-Site', 'same-site')
      .send({ name: 'Sibling subdomain' });
    expect(sameSite.status).toBe(403);

    const evil = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .set('Origin', 'https://evil.example')
      .set('X-Forwarded-Host', 'studio.example')
      .send({ name: 'Evil origin' });
    expect(evil.status).toBe(403);
    expect(evil.body.error).toMatch(/Cross-origin/);

    const fetchSite = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ name: 'Cross site' });
    expect(fetchSite.status).toBe(403);

    // Safe reads are not blocked, and public endpoints keep open CORS.
    const read = await request(app).get('/api/workflows').set(AUTH).set('Origin', 'https://evil.example');
    expect(read.status).toBe(200);
    const publicPost = await request(app)
      .post('/api/forms/missing')
      .set('Origin', 'https://anywhere.example')
      .send({});
    expect(publicPost.status).toBe(404);
    expect(publicPost.headers['access-control-allow-origin']).toBe('*');
  });

  it('adds security headers and a production CSP', async () => {
    const api = await request(app).get('/api/health');
    expect(api.headers['x-content-type-options']).toBe('nosniff');
    expect(api.headers['referrer-policy']).toBe('same-origin');
    expect(api.headers['permissions-policy']).toMatch(/camera=\(\)/);
    expect(api.headers['cache-control']).toBe('no-store');
    expect(api.headers['x-powered-by']).toBeUndefined();
    expect(api.headers['x-frame-options']).toBe('DENY');
    expect(api.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(api.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(api.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(api.headers['strict-transport-security']).toBe('max-age=31536000');
    const previousHsts = process.env.TERRESSAMATION_HSTS_INCLUDE_SUBDOMAINS;
    process.env.TERRESSAMATION_HSTS_INCLUDE_SUBDOMAINS = '1';
    try {
      const withSubdomains = await request(app).get('/api/health');
      expect(withSubdomains.headers['strict-transport-security']).toBe(
        'max-age=31536000; includeSubDomains',
      );
    } finally {
      if (previousHsts === undefined) delete process.env.TERRESSAMATION_HSTS_INCLUDE_SUBDOMAINS;
      else process.env.TERRESSAMATION_HSTS_INCLUDE_SUBDOMAINS = previousHsts;
    }

    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-sec-static-'));
    try {
      fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>Terressamation</title>');
      const staticApp = createApp(store, { staticDir });
      const page = await request(staticApp).get('/');
      expect(page.status).toBe(200);
      expect(page.headers['content-security-policy']).toContain("default-src 'self'");
      expect(page.headers['content-security-policy']).toContain("script-src 'self'");
      expect(page.headers['content-security-policy']).toContain("font-src 'self' data:");
      expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(page.headers['content-security-policy']).not.toContain('unsafe-eval');
    } finally {
      fs.rmSync(staticDir, { recursive: true, force: true });
    }
  });

  it('rate limits the public chat endpoint', async () => {
    await createActiveWorkflow({
      name: 'Chatty',
      nodes: [
        {
          id: 'chat',
          type: 'trigger.chat',
          name: 'Chat',
          position: { x: 0, y: 0 },
          config: { path: 'chatty', title: 'Chatty', greeting: 'Hi' },
        },
      ],
      edges: [],
    });
    let lastStatus = 0;
    let retryAfter = '';
    for (let i = 0; i < 31; i += 1) {
      const res = await request(app).post('/api/chat/chatty').send({ message: 'hello' });
      lastStatus = res.status;
      if (res.status === 429) retryAfter = res.headers['retry-after'] ?? '';
    }
    expect(lastStatus).toBe(429);
    expect(Number(retryAfter)).toBeGreaterThan(0);
  });

  it('redacts sensitive webhook headers from saved run data', async () => {
    await createActiveWorkflow({
      name: 'Secret hook',
      nodes: [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'Hook',
          position: { x: 0, y: 0 },
          config: {
            path: 'secret-hook',
            method: 'POST',
            auth: 'header',
            authHeader: 'X-Custom-Secret',
            authToken: 'hook-secret-value-123',
          },
        },
        { id: 'set', type: 'core.set', name: 'Keep', position: { x: 240, y: 0 }, config: { fields: [{ name: 'seen', value: 'yes' }] } },
      ],
      edges: [{ id: 'e1', source: 'hook', target: 'set' }],
    });

    const res = await request(app)
      .post('/api/webhooks/secret-hook')
      .query({ token: 'query-secret-999', source: 'newsletter' })
      .set('X-Custom-Secret', 'hook-secret-value-123')
      .set('Authorization', 'Bearer should-not-be-saved')
      .set('X-Trace-Id', 'trace-77')
      .send({ hello: 'world' });
    expect(res.status).toBe(200);
    const executionId = res.body.executionId as string;
    const execution = await request(app).get(`/api/executions/${executionId}`).set(AUTH);
    expect(execution.status).toBe(200);
    const serialized = JSON.stringify(execution.body);
    expect(serialized).not.toContain('hook-secret-value-123');
    expect(serialized).not.toContain('should-not-be-saved');
    expect(serialized).not.toContain('query-secret-999');
    const trigger = execution.body.execution.steps.find((step: { nodeId: string }) => step.nodeId === 'hook');
    const headers = trigger.output.main[0].json.headers as Record<string, string>;
    expect(headers['x-custom-secret']).toBe('[redacted]');
    expect(headers.authorization).toBe('[redacted]');
    expect(headers['x-trace-id']).toBe('trace-77');
    const query = trigger.output.main[0].json.query as Record<string, string>;
    expect(query.token).toBe('[redacted]');
    expect(query.source).toBe('newsletter');
  });

  it('caps workflow node and edge counts', async () => {
    const nodes = Array.from({ length: 301 }, (_, i) => ({ id: `n${i}`, type: 'core.set', name: `N${i}` }));
    const tooManyNodes = await request(app).post('/api/workflows').set(AUTH).send({ name: 'Huge', workflow: { nodes, edges: [] } });
    expect(tooManyNodes.status).toBe(400);
    expect(tooManyNodes.body.error).toMatch(/300 nodes/);

    const edges = Array.from({ length: 601 }, (_, i) => ({ id: `e${i}`, source: 'a', target: 'b' }));
    const tooManyEdges = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({
        name: 'Huge edges',
        workflow: {
          nodes: [
            { id: 'a', type: 'core.set', name: 'A' },
            { id: 'b', type: 'core.set', name: 'B' },
          ],
          edges,
        },
      });
    expect(tooManyEdges.status).toBe(400);
    expect(tooManyEdges.body.error).toMatch(/600 connections/);
  });
});

describe('access key resolution', () => {
  it('generates and keeps a private key file in production, and honors env and open mode', () => {
    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-access-'));
    try {
      const dev = resolveAccessKey(fresh, false, {});
      expect(dev.accessKey).toBeUndefined();
      expect(dev.generated).toBe(false);

      const first = resolveAccessKey(fresh, true, {});
      expect(first.accessKey).toBeTruthy();
      expect(first.generated).toBe(true);
      expect(first.keyFile).toBe(path.join(fresh, 'access-key.txt'));
      const saved = fs.readFileSync(first.keyFile!, 'utf8').trim();
      expect(saved).toBe(first.accessKey);
      if (process.platform !== 'win32') {
        expect(fs.statSync(first.keyFile!).mode & 0o777).toBe(0o600);
      }

      const second = resolveAccessKey(fresh, true, {});
      expect(second.accessKey).toBe(first.accessKey);
      expect(second.generated).toBe(false);

      const fromEnv = resolveAccessKey(fresh, true, { TERRESSAMATION_ACCESS_KEY: 'env-supplied-key' });
      expect(fromEnv).toMatchObject({ accessKey: 'env-supplied-key', generated: false });

      const open = resolveAccessKey(fresh, true, { TERRESSAMATION_ALLOW_OPEN: 'true' });
      expect(open.accessKey).toBeUndefined();
    } finally {
      fs.rmSync(fresh, { recursive: true, force: true });
    }
  });
});

describe('prototype pollution guard', () => {
  it('drops __proto__, constructor, and prototype keys while resolving config', () => {
    const parsed = JSON.parse('{"safe":"{{ $json.name }}","__proto__":{"polluted":true},"constructor":"x","prototype":"y"}');
    const ctx = createExpressionContext({ json: { name: 'Ada' } });
    const resolved = resolveValue(parsed, ctx) as Record<string, unknown>;
    expect(resolved.safe).toBe('Ada');
    expect(Object.prototype.hasOwnProperty.call(resolved, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(resolved, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(resolved, 'prototype')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
