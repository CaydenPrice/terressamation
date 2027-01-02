import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';

const STUDIO_KEY = 'studio-server-security-key-123456';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };

let dir: string;
let store: Store;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-hardening-'));
  store = new Store(dir);
  app = createApp(store, { accessKey: STUDIO_KEY });
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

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

describe('trusted proxy and unlock rate limits', () => {
  it('ignores spoofed X-Forwarded-For when no proxy is configured', async () => {
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      const res = await request(app)
        .get('/api/session')
        .set('Authorization', `Bearer wrong-${attempt}`)
        .set('X-Forwarded-For', `203.0.113.${attempt}`);
      expect(res.status).toBe(401);
    }
    const limited = await request(app)
      .get('/api/session')
      .set('Authorization', 'Bearer wrong-9')
      .set('X-Forwarded-For', '203.0.113.99');
    expect(limited.status).toBe(429);
    const correct = await request(app).get('/api/session').set(AUTH).set('X-Forwarded-For', '203.0.113.99');
    expect(correct.status).toBe(200);
  });

  it('does not trust every proxy when TERRESSAMATION_TRUST_PROXY is "true"', async () => {
    const previous = process.env.TERRESSAMATION_TRUST_PROXY;
    process.env.TERRESSAMATION_TRUST_PROXY = 'true';
    try {
      const envApp = createApp(store, { accessKey: STUDIO_KEY });
      for (let attempt = 1; attempt <= 8; attempt += 1) {
        const res = await request(envApp)
          .get('/api/session')
          .set('Authorization', `Bearer wrong-${attempt}`)
          .set('X-Forwarded-For', `203.0.113.${attempt}`);
        expect(res.status).toBe(401);
      }
      const limited = await request(envApp)
        .get('/api/session')
        .set('Authorization', 'Bearer wrong-9')
        .set('X-Forwarded-For', '203.0.113.99');
      expect(limited.status).toBe(429);
    } finally {
      if (previous === undefined) delete process.env.TERRESSAMATION_TRUST_PROXY;
      else process.env.TERRESSAMATION_TRUST_PROXY = previous;
    }
  });

  it('uses per-client buckets when a trusted proxy is configured via env, and keeps the right key working', async () => {
    const previous = process.env.TERRESSAMATION_TRUST_PROXY;
    process.env.TERRESSAMATION_TRUST_PROXY = '1';
    try {
      const proxyApp = createApp(store, { accessKey: STUDIO_KEY });
      for (let attempt = 1; attempt <= 8; attempt += 1) {
        const res = await request(proxyApp)
          .get('/api/session')
          .set('Authorization', `Bearer wrong-${attempt}`)
          .set('X-Forwarded-For', '198.51.100.10');
        expect(res.status).toBe(401);
      }
      const blockedWrong = await request(proxyApp)
        .get('/api/session')
        .set('Authorization', 'Bearer wrong-9')
        .set('X-Forwarded-For', '198.51.100.10');
      expect(blockedWrong.status).toBe(429);

      // Another real client behind the same proxy keeps its own bucket.
      const otherClient = await request(proxyApp)
        .get('/api/session')
        .set('Authorization', 'Bearer wrong-1')
        .set('X-Forwarded-For', '198.51.100.20');
      expect(otherClient.status).toBe(401);

      // The correct key still unlocks from the limited client and clears its bucket.
      const correct = await request(proxyApp)
        .get('/api/session')
        .set(AUTH)
        .set('X-Forwarded-For', '198.51.100.10');
      expect(correct.status).toBe(200);
      const afterReset = await request(proxyApp)
        .get('/api/session')
        .set('Authorization', 'Bearer wrong-10')
        .set('X-Forwarded-For', '198.51.100.10');
      expect(afterReset.status).toBe(401);
    } finally {
      if (previous === undefined) delete process.env.TERRESSAMATION_TRUST_PROXY;
      else process.env.TERRESSAMATION_TRUST_PROXY = previous;
    }
  });
});

describe('origin checks', () => {
  it('rejects scheme mismatches and spoofed X-Forwarded-Host unless a trusted proxy is configured', async () => {
    const schemeMismatch = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .set('Host', 'studio.example')
      .set('Origin', 'https://studio.example')
      .send({ name: 'Scheme mismatch' });
    expect(schemeMismatch.status).toBe(403);

    const spoofed = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .set('Host', 'internal-upstream:3001')
      .set('Origin', 'https://studio.example')
      .set('X-Forwarded-Host', 'studio.example')
      .set('X-Forwarded-Proto', 'https')
      .send({ name: 'Spoofed forwarded host' });
    expect(spoofed.status).toBe(403);

    const proxyApp = createApp(store, { accessKey: STUDIO_KEY, trustProxy: 1 });
    const proxied = await request(proxyApp)
      .post('/api/workflows')
      .set(AUTH)
      .set('Host', 'internal-upstream:3001')
      .set('Origin', 'https://studio.example')
      .set('X-Forwarded-Host', 'studio.example')
      .set('X-Forwarded-Proto', 'https')
      .send({ name: 'Trusted proxy https' });
    expect(proxied.status).toBe(201);

    const proxiedEvil = await request(proxyApp)
      .post('/api/workflows')
      .set(AUTH)
      .set('Host', 'internal-upstream:3001')
      .set('Origin', 'https://evil.example')
      .set('X-Forwarded-Host', 'studio.example')
      .set('X-Forwarded-Proto', 'https')
      .send({ name: 'Trusted proxy evil' });
    expect(proxiedEvil.status).toBe(403);
  });
});

describe('public trigger protections', () => {
  it('returns generic error messages to anonymous webhook, form, and chat callers while keeping details in the studio run', async () => {
    const hookSecret = 'INTERNAL_WEBHOOK_TOKEN_tok_live_123 at db.internal';
    const formSecret = 'INTERNAL_FORM_SECRET tok_FORM_456';
    const chatSecret = 'INTERNAL_CHAT_SECRET tok_CHAT_789';
    const failingCode = (secret: string) => [
      {
        id: 'code',
        type: 'core.code',
        name: 'Fail',
        position: { x: 240, y: 0 },
        config: { code: `throw new Error(${JSON.stringify(secret)});` },
      },
    ];

    await createActiveWorkflow(
      'Leaky hook',
      [
        { id: 'hook', type: 'trigger.webhook', name: 'Hook', position: { x: 0, y: 0 }, config: { path: 'leak-hook', method: 'POST', auth: 'none' } },
        ...failingCode(hookSecret),
      ],
      [{ id: 'e1', source: 'hook', target: 'code' }],
    );
    await createActiveWorkflow(
      'Leaky form',
      [
        {
          id: 'form',
          type: 'trigger.form',
          name: 'Form',
          position: { x: 0, y: 0 },
          config: {
            path: 'leak-form',
            title: 'Leak form',
            fields: [{ name: 'message', label: 'Message', type: 'text', required: true }],
          },
        },
        ...failingCode(formSecret),
      ],
      [{ id: 'e1', source: 'form', target: 'code' }],
    );
    await createActiveWorkflow(
      'Leaky chat',
      [
        { id: 'chat', type: 'trigger.chat', name: 'Chat', position: { x: 0, y: 0 }, config: { path: 'leak-chat', title: 'Leak chat', greeting: 'Hi' } },
        ...failingCode(chatSecret),
      ],
      [{ id: 'e1', source: 'chat', target: 'code' }],
    );

    const hook = await request(app).post('/api/webhooks/leak-hook').send({ ping: true });
    expect(hook.status).toBe(500);
    expect(hook.body).toMatchObject({ ok: false, error: 'The webhook workflow failed.' });
    expect(typeof hook.body.executionId).toBe('string');
    expect(JSON.stringify(hook.body)).not.toContain('INTERNAL_WEBHOOK_TOKEN');
    expect(JSON.stringify(hook.body)).not.toContain('db.internal');

    const form = await request(app).post('/api/forms/leak-form').send({ message: 'hello' });
    expect(form.status).toBe(500);
    expect(form.body).toMatchObject({ ok: false, error: 'The form could not be processed.' });
    expect(typeof form.body.executionId).toBe('string');
    expect(JSON.stringify(form.body)).not.toContain('INTERNAL_FORM_SECRET');

    const chat = await request(app).post('/api/chat/leak-chat').send({ message: 'hello' });
    expect(chat.status).toBe(500);
    expect(chat.body).toMatchObject({ ok: false, error: 'The chat workflow failed.' });
    expect(typeof chat.body.executionId).toBe('string');
    expect(JSON.stringify(chat.body)).not.toContain('INTERNAL_CHAT_SECRET');

    // Studio callers can still see the real error in the saved run record.
    const hookRun = await request(app).get(`/api/executions/${hook.body.executionId}`).set(AUTH);
    expect(hookRun.status).toBe(200);
    expect(JSON.stringify(hookRun.body)).toContain('INTERNAL_WEBHOOK_TOKEN');
    const formRun = await request(app).get(`/api/executions/${form.body.executionId}`).set(AUTH);
    expect(JSON.stringify(formRun.body)).toContain('INTERNAL_FORM_SECRET');
    const chatRun = await request(app).get(`/api/executions/${chat.body.executionId}`).set(AUTH);
    expect(JSON.stringify(chatRun.body)).toContain('INTERNAL_CHAT_SECRET');
  });

  it('redacts common secret query and header names in saved webhook runs', async () => {
    await createActiveWorkflow(
      'Redaction',
      [
        { id: 'hook', type: 'trigger.webhook', name: 'Hook', position: { x: 0, y: 0 }, config: { path: 'redact-hook', method: 'GET', auth: 'none' } },
        { id: 'set', type: 'core.set', name: 'Keep', position: { x: 240, y: 0 }, config: { fields: [{ name: 'seen', value: 'yes' }] } },
      ],
      [{ id: 'e1', source: 'hook', target: 'set' }],
    );

    const res = await request(app)
      .get('/api/webhooks/redact-hook')
      .query({
        key: 'SECRET_KEY_1',
        api_key: 'SECRET_API_KEY_2',
        apikey: 'SECRET_APIKEY_3',
        access_key: 'SECRET_ACCESS_KEY_4',
        signature: 'SECRET_SIG_5',
        sig: 'SECRET_SIG_6',
        pwd: 'SECRET_PWD_7',
        passwd: 'SECRET_PASSWD_8',
        code: 'SECRET_CODE_9',
        credential: 'SECRET_CRED_10',
        source: 'newsletter',
        monkey: 'keep-me',
      })
      .set('X-Signature', 'HEADER_SIG_SECRET')
      .set('X-Access-Key', 'HEADER_ACCESS_SECRET')
      .set('X-Request-Code', 'HEADER_CODE_SECRET')
      .set('X-Trace-Id', 'trace-77');
    expect(res.status).toBe(200);
    const execution = await request(app).get(`/api/executions/${res.body.executionId}`).set(AUTH);
    expect(execution.status).toBe(200);
    const serialized = JSON.stringify(execution.body);
    for (const secret of [
      'SECRET_KEY_1',
      'SECRET_API_KEY_2',
      'SECRET_APIKEY_3',
      'SECRET_ACCESS_KEY_4',
      'SECRET_SIG_5',
      'SECRET_SIG_6',
      'SECRET_PWD_7',
      'SECRET_PASSWD_8',
      'SECRET_CODE_9',
      'SECRET_CRED_10',
      'HEADER_SIG_SECRET',
      'HEADER_ACCESS_SECRET',
      'HEADER_CODE_SECRET',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    const trigger = execution.body.execution.steps.find((step: { nodeId: string }) => step.nodeId === 'hook');
    const query = trigger.output.main[0].json.query as Record<string, string>;
    expect(query.key).toBe('[redacted]');
    expect(query.api_key).toBe('[redacted]');
    expect(query.apikey).toBe('[redacted]');
    expect(query.access_key).toBe('[redacted]');
    expect(query.signature).toBe('[redacted]');
    expect(query.sig).toBe('[redacted]');
    expect(query.pwd).toBe('[redacted]');
    expect(query.passwd).toBe('[redacted]');
    expect(query.code).toBe('[redacted]');
    expect(query.credential).toBe('[redacted]');
    expect(query.source).toBe('newsletter');
    expect(query.monkey).toBe('keep-me');
    const headers = trigger.output.main[0].json.headers as Record<string, string>;
    expect(headers['x-signature']).toBe('[redacted]');
    expect(headers['x-access-key']).toBe('[redacted]');
    expect(headers['x-request-code']).toBe('[redacted]');
    expect(headers['x-trace-id']).toBe('trace-77');
  });

  it('answers CORS preflight for public forms and chat', async () => {
    for (const url of ['/api/forms/anything', '/api/chat/anything']) {
      const preflight = await request(app)
        .options(url)
        .set('Origin', 'https://app.example')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type');
      expect(preflight.status).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe('*');
      expect(preflight.headers['access-control-allow-methods']).toMatch(/POST/);
    }
  });

  it('caps public trigger bodies at 512 KB while keeping 2 MB for studio requests', async () => {
    const big = 'a'.repeat(600 * 1024);
    for (const [url, payload] of [
      ['/api/webhooks/any', { blob: big }],
      ['/api/forms/any', { blob: big }],
      ['/api/chat/any', { message: big }],
    ] as const) {
      const response = await request(app).post(url).send(payload);
      expect(response.status).toBe(413);
      expect(response.body.error).toMatch(/512 KB/);
    }

    const studioMedium = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({ name: 'Larger studio request', description: 'd'.repeat(600 * 1024) });
    expect(studioMedium.status).toBe(201);
    expect(studioMedium.body.workflow.description).toHaveLength(600);

    const studioTooBig = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({ name: 'Huge studio request', description: 'd'.repeat(2 * 1024 * 1024 + 1000) });
    expect(studioTooBig.status).toBe(413);
    expect(studioTooBig.body.error).toMatch(/2 MB/);
  });
});

describe('workflow creation caps', () => {
  it('caps names, descriptions, tags, and node fields, and ignores client timestamps and ids', async () => {
    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({
        name: 'N'.repeat(500),
        description: 'D'.repeat(5000),
        workflow: {
          id: 'attacker-id',
          name: 'R'.repeat(500),
          description: 'E'.repeat(5000),
          createdAt: '1999-01-01T00:00:00.000Z',
          updatedAt: '1999-01-01T00:00:00.000Z',
          nodes: [
            {
              id: 'n1'.repeat(100),
              type: 'core.set',
              name: 'X'.repeat(500),
              notes: 'Y'.repeat(5000),
              position: { x: 0, y: 0 },
              config: { fields: [] },
            },
          ],
          edges: [],
          tags: Array.from({ length: 20 }, (_, index) => `tag-${index}`),
        },
      });
    expect(created.status).toBe(201);
    const workflow = created.body.workflow;
    expect(workflow.id).not.toBe('attacker-id');
    expect(workflow.name).toHaveLength(120);
    expect(workflow.description).toHaveLength(600);
    expect(workflow.tags).toHaveLength(12);
    expect(workflow.createdAt).not.toBe('1999-01-01T00:00:00.000Z');
    expect(workflow.updatedAt).not.toBe('1999-01-01T00:00:00.000Z');
    expect(Date.parse(workflow.createdAt)).toBeGreaterThan(Date.now() - 60_000);
    expect(workflow.nodes[0].name).toHaveLength(120);
    expect(workflow.nodes[0].notes).toHaveLength(2000);
    expect(workflow.nodes[0].id.length).toBeLessThanOrEqual(80);
  });

  it('caps saved connections at 50', async () => {
    for (let index = 0; index < 50; index += 1) {
      const res = await request(app)
        .post('/api/credentials')
        .set(AUTH)
        .send({ name: `Connection ${index}`, type: 'http', data: { headers: { 'X-Test': '1' } } });
      expect(res.status).toBe(201);
    }
    const tooMany = await request(app)
      .post('/api/credentials')
      .set(AUTH)
      .send({ name: 'Connection 51', type: 'http', data: { headers: { 'X-Test': '1' } } });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toMatch(/up to 50 saved connections/);
  });
});

describe('static SPA fallback stays narrow', () => {
  it('serves the shell for app routes and returns 404 for dotfiles, dot segments, and missing assets', async () => {
    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-spa-'));
    try {
      fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>Terressamation</title>');
      const staticApp = createApp(store, { staticDir });
      const appRoute = await request(staticApp).get('/workflows/anything');
      expect(appRoute.status).toBe(200);
      expect(appRoute.text).toContain('Terressamation');

      const probes = [
        '/.env',
        '/secret.key',
        '/workflows.json',
        '/.data/workflows.json',
        '/../.data/workflows.json',
        '/..%2f.data/workflows.json',
        '/%2e%2e/.data/workflows.json',
        '/assets/..%2f..%2f.data/workflows.json',
        '/assets/',
        '/server/index.ts',
        '/src/App.tsx',
        '/package.json',
        '/.git/config',
        '/USAGE.md',
        '/.well-known/security.txt',
        '/Dockerfile',
        '/Makefile',
        '/dockerfile',
      ];
      for (const probe of probes) {
        const res = await request(staticApp).get(probe);
        expect(res.status, probe).toBe(404);
        expect(res.text, probe).not.toContain('Terressamation');
      }
    } finally {
      fs.rmSync(staticDir, { recursive: true, force: true });
    }
  });

  it('serves .well-known/security.txt from the static build but keeps dotfiles private', async () => {
    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-sec-txt-'));
    try {
      fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>Terressamation</title>');
      fs.writeFileSync(path.join(staticDir, '.secret'), 'hidden');
      fs.mkdirSync(path.join(staticDir, '.well-known'));
      fs.writeFileSync(
        path.join(staticDir, '.well-known', 'security.txt'),
        'Contact: mailto:kidder797@gmail.com\nExpires: 2027-12-31T00:00:00.000Z\n',
      );
      const staticApp = createApp(store, { staticDir });
      const securityTxt = await request(staticApp).get('/.well-known/security.txt');
      expect(securityTxt.status).toBe(200);
      expect(securityTxt.headers['content-type']).toMatch(/text\/plain/);
      expect(securityTxt.text).toContain('Contact: mailto:kidder797@gmail.com');
      expect((await request(staticApp).get('/.secret')).status).toBe(404);
    } finally {
      fs.rmSync(staticDir, { recursive: true, force: true });
    }
  });
});

describe('data file permissions', () => {
  it('tightens older data files and the data folder to owner-only on POSIX systems', () => {
    if (process.platform === 'win32') return;
    const permissive = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-perms-'));
    try {
      const files = [
        'workflows.json',
        'executions.json',
        'credentials.json',
        'variables.json',
        'versions.json',
        'audit-log.json',
        'access-key.txt',
      ];
      for (const file of files) {
        const target = path.join(permissive, file);
        fs.writeFileSync(target, '{}', { encoding: 'utf8', mode: 0o644 });
        fs.chmodSync(target, 0o644);
      }
      fs.chmodSync(permissive, 0o755);

      new Store(permissive);

      expect(fs.statSync(permissive).mode & 0o777).toBe(0o700);
      for (const file of files) {
        expect(fs.statSync(path.join(permissive, file)).mode & 0o777).toBe(0o600);
      }
    } finally {
      fs.chmodSync(permissive, 0o700);
      fs.rmSync(permissive, { recursive: true, force: true });
    }
  });
});
