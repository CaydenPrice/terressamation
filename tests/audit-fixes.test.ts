import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { diffWorkflows } from '../src/lib/workflowDiff';
import { lintWorkflow } from '../shared/lint';
import { getNodeType } from '../shared/catalog';
import { DEFAULT_HMAC_HEADER } from '../shared/webhook-auth';
import type { Workflow, WorkflowNode } from '../shared/types';

const STUDIO_KEY = 'studio-test-key-audit-fixes-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };
const HMAC_SECRET = 'audit-hmac-secret-value-123';

function hmacHex(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function node(id: string, type: string, name: string, config: Record<string, unknown>): WorkflowNode {
  return { id, type, name, position: { x: 0, y: 0 }, config };
}

let dir: string;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-audit-fixes-'));
  app = createApp(new Store(dir), { accessKey: STUDIO_KEY });
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('audit fixes', () => {
  it('hides nested secrets in version diffs and labels workflow timeout', () => {
    const beforeNode = node('a', 'core.http', 'Call', {
      url: 'https://example.com/old',
      headers: { Authorization: 'Bearer NESTED_OLD_SECRET', 'X-Trace': 'old' },
      fields: [{ name: 'api_key', value: 'OLD_ROW_SECRET' }],
      payload: JSON.stringify({ token: 'OLD_JSON_SECRET', ok: true }),
    });
    const afterNode = node('a', 'core.http', 'Call', {
      url: 'https://example.com/new',
      headers: { Authorization: 'Bearer NESTED_NEW_SECRET', 'X-Trace': 'new' },
      fields: [{ name: 'api_key', value: 'NEW_ROW_SECRET' }],
      payload: JSON.stringify({ token: 'NEW_JSON_SECRET', ok: true }),
    });
    (beforeNode as unknown as Record<string, unknown>).customDef = {
      name: 'Thing',
      template: { token: 'OLD_CUSTOM_SECRET' },
    };
    (afterNode as unknown as Record<string, unknown>).customDef = {
      name: 'Thing',
      template: { token: 'NEW_CUSTOM_SECRET' },
    };

    const diff = diffWorkflows(
      {
        nodes: [beforeNode],
        edges: [],
        settings: { timeoutMs: 30000 },
      },
      {
        nodes: [afterNode],
        edges: [],
        settings: { timeoutMs: 60000 },
      },
    );
    const serialized = JSON.stringify(diff);
    for (const secret of [
      'NESTED_OLD_SECRET',
      'NESTED_NEW_SECRET',
      'OLD_ROW_SECRET',
      'NEW_ROW_SECRET',
      'OLD_JSON_SECRET',
      'NEW_JSON_SECRET',
      'OLD_CUSTOM_SECRET',
      'NEW_CUSTOM_SECRET',
    ]) {
      expect(serialized).not.toContain(secret);
    }

    const fields = diff.changedNodes[0].fieldChanges;
    for (const key of ['headers', 'fields', 'payload']) {
      expect(fields.find((entry) => entry.key === key)?.hidden, key).toBe(true);
    }
    expect(diff.changedNodes[0].metaChanges.find((entry) => entry.key === 'customDef')).toMatchObject({
      hidden: true,
      before: '(hidden)',
      after: '(hidden)',
    });
    const timeout = diff.metadata.find((entry) => entry.key === 'settings.timeoutMs');
    expect(timeout).toMatchObject({ label: 'Workflow timeout (ms)', before: 30000, after: 60000 });
    expect(timeout?.hidden).toBeFalsy();
  });

  it('masks dedicated webhook secret fields and skips false linter warnings', () => {
    const def = getNodeType('trigger.webhook');
    for (const key of ['authToken', 'basicPassword', 'hmacSecret']) {
      expect(def?.fields.find((field) => field.key === key)?.secret, key).toBe(true);
    }
    const control = fs.readFileSync(path.resolve('src/builder/inspector/FieldControl.tsx'), 'utf8');
    expect(control).toContain('if (field.secret)');
    expect(control).toContain("type={shown ? 'text' : 'password'}");

    const workflow = {
      id: 'wf_lint_secret',
      name: 'Webhook lint',
      description: '',
      active: false,
      tags: [],
      nodes: [
        node('hook', 'trigger.webhook', 'Hook', {
          path: 'lint-hook',
          method: 'POST',
          auth: 'hmac',
          hmacSecret: 'dedicated-hmac-secret',
          basicUsername: 'alice',
          basicPassword: 'dedicated-basic-password',
          authToken: 'dedicated-token',
        }),
        node('mark', 'core.set', 'Mark', { fields: [{ name: 'seen', value: 'yes' }] }),
      ],
      edges: [{ id: 'e1', source: 'hook', sourceHandle: 'main', target: 'mark', targetHandle: 'main' }],
      settings: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as Workflow;
    const issues = lintWorkflow(workflow, {});
    expect(issues.filter((issue) => issue.code === 'possible-secret')).toEqual([]);

    const stray = structuredClone(workflow);
    stray.nodes[1].config = { fields: [{ name: 'note', value: 'sk-1234567890abcdefghijklmnop' }] };
    expect(lintWorkflow(stray, {}).some((issue) => issue.code === 'possible-secret')).toBe(true);
  });

  it('documents workflow timeoutMs in OpenAPI', () => {
    const spec = fs.readFileSync(path.resolve('public/openapi.yaml'), 'utf8');
    const settingsBlock = spec.slice(spec.indexOf('    WorkflowSettings:'), spec.indexOf('    WorkflowImport:'));
    expect(settingsBlock).toContain('timeoutMs:');
    expect(settingsBlock).toMatch(/minimum:\s*1000/);
    expect(settingsBlock).toMatch(/maximum:\s*600000/);
  });

  it('signs empty GET bodies the same way in server and browser editions', async () => {
    const config = { path: 'get-hmac-parity', method: 'GET', auth: 'hmac', hmacSecret: HMAC_SECRET };
    const nodes = [
      node('hook', 'trigger.webhook', 'Hook', config),
      node('mark', 'core.set', 'Mark', { fields: [{ name: 'seen', value: 'yes' }] }),
    ];
    const edges = [{ id: 'e1', source: 'hook', sourceHandle: 'main', target: 'mark', targetHandle: 'main' }];

    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({ name: 'GET HMAC parity', workflow: { nodes, edges } });
    expect(created.status).toBe(201);
    const activated = await request(app)
      .put(`/api/workflows/${created.body.workflow.id}`)
      .set(AUTH)
      .send({ active: true });
    expect(activated.status).toBe(200);

    const signature = hmacHex(HMAC_SECRET, '');
    const missing = await request(app).get('/api/webhooks/get-hmac-parity');
    expect(missing.status).toBe(401);
    const wrong = await request(app)
      .get('/api/webhooks/get-hmac-parity')
      .set(DEFAULT_HMAC_HEADER, `sha256=${hmacHex(HMAC_SECRET, '{}')}`);
    expect(wrong.status).toBe(401);
    const serverOk = await request(app)
      .get('/api/webhooks/get-hmac-parity')
      .set(DEFAULT_HMAC_HEADER, `sha256=${signature}`);
    expect(serverOk.status).toBe(200);
    expect(serverOk.body.ok).toBe(true);

    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    const browserCreated = (await backend.request('POST', '/api/workflows', {
      name: 'Browser GET HMAC parity',
      workflow: { nodes, edges },
    })) as { workflow: Workflow };
    await backend.request('PUT', `/api/workflows/${browserCreated.workflow.id}`, { active: true });

    await expect(
      backend.request('GET', '/api/webhooks/get-hmac-parity', undefined, {
        headers: { [DEFAULT_HMAC_HEADER]: `sha256=${hmacHex(HMAC_SECRET, '{}')}` },
      }),
    ).rejects.toMatchObject({ status: 401 });
    const browserOk = (await backend.request('GET', '/api/webhooks/get-hmac-parity', undefined, {
      headers: { [DEFAULT_HMAC_HEADER]: `sha256=${signature}` },
    })) as { ok: boolean };
    expect(browserOk.ok).toBe(true);
  });
});
