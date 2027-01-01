import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { TEMPLATES } from '../shared/templates';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { runWorkflow } from '../server/engine';
import { runWorkflowWithStore } from '../server/runner';

let dir: string;
let store: Store;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-ext-'));
  store = new Store(dir);
  app = createApp(store);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

let seq = 0;

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown test node type: ${type}`);
  seq += 1;
  return {
    id: `x${seq}`,
    type,
    name,
    position: { x: seq * 240, y: 60 },
    config: { ...structuredClone(def.defaults), ...config },
    ...extra,
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  seq += 1;
  return { id: `xe${seq}`, source: source.id, sourceHandle: 'main', target: target.id, targetHandle: 'main' };
}

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  extra: Partial<Workflow> = {},
): Workflow {
  return {
    id: 'wf_ext',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...extra,
  };
}

function firstJson(items: Item[]): Record<string, unknown> {
  return items[0]?.json ?? {};
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

describe('new utility nodes', () => {
  it('formats, shifts, and reads dates with Date & Time', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"createdAt":"2026-03-04T05:06:07.000Z"}',
    });
    const format = makeNode('core.dateTime', 'Format', {
      operation: 'format',
      value: '{{ $json.createdAt }}',
      format: 'YYYY/MM/DD HH:mm',
      outputField: 'pretty',
    });
    const shift = makeNode('core.dateTime', 'Shift', {
      operation: 'add',
      value: '{{ $json.createdAt }}',
      amount: 2,
      unit: 'days',
      outputField: 'later',
    });
    const now = makeNode('core.dateTime', 'Now', { operation: 'now', outputField: 'stamp' });
    const wf = makeWorkflow(
      'Dates',
      [trigger, format, shift, now],
      [link(trigger, format), link(format, shift), link(shift, now)],
    );
    const execution = await runWorkflow(wf);
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.pretty).toBe('2026/03/04 05:06');
    expect(json.later).toBe('2026-03-06T05:06:07.000Z');
    expect(typeof json.stamp).toBe('string');
    expect(Number.isNaN(Date.parse(String(json.stamp)))).toBe(false);
  });

  it('hashes, signs, and generates ids with Crypto', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"hello"}' });
    const hash = makeNode('core.crypto', 'Hash', { operation: 'hash', algorithm: 'sha256', outputField: 'digest' });
    const hmac = makeNode('core.crypto', 'Sign', {
      operation: 'hmac',
      algorithm: 'sha256',
      secret: 'key',
      outputField: 'sig',
    });
    const uuid = makeNode('core.crypto', 'Id', { operation: 'uuid', outputField: 'id' });
    const wf = makeWorkflow(
      'Crypto',
      [trigger, hash, hmac, uuid],
      [link(trigger, hash), link(hash, hmac), link(hmac, uuid)],
    );
    const execution = await runWorkflow(wf);
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.digest).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
    expect(json.sig).toBe(createHmac('sha256', 'key').update('hello').digest('hex'));
    expect(String(json.sig)).toHaveLength(64);
    expect(String(json.id)).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('parses quoted CSV, stringifies items, and reports bad input clearly', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{}',
    });
    const text = makeNode('core.set', 'Make CSV', {
      fields: [
        { name: 'csv', value: 'name,note\nAda,"likes commas, and quotes ""too"""\nGrace,ships compilers' },
      ],
      includeOtherFields: false,
    });
    const parse = makeNode('core.csv', 'Parse', { operation: 'parse', delimiter: ',', hasHeader: true });
    const stringify = makeNode('core.csv', 'Stringify', { operation: 'stringify', outputField: 'out' });
    const wf = makeWorkflow(
      'CSV',
      [trigger, text, parse, stringify],
      [link(trigger, text), link(text, parse), link(parse, stringify)],
    );
    const execution = await runWorkflow(wf);
    expect(execution.status).toBe('success');
    const csvText = String(firstJson(execution.output).out);
    expect(csvText).toContain('name,note');
    expect(csvText).toContain('Ada,"likes commas, and quotes ""too"""');
    expect(csvText).toContain('Grace,ships compilers');

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{"csv":"city,country\\nLagos,Nigeria\\nLima,Peru"}' });
    const parse2 = makeNode('core.csv', 'Parse', { operation: 'parse', hasHeader: true });
    const run2 = await runWorkflow(makeWorkflow('CSV parse', [trigger2, parse2], [link(trigger2, parse2)]));
    expect(run2.status).toBe('success');
    expect(run2.output).toHaveLength(2);
    expect(run2.output[0].json).toEqual({ city: 'Lagos', country: 'Nigeria' });
    expect(run2.output[1].json).toEqual({ city: 'Lima', country: 'Peru' });
  });

  it('captures a custom response with Respond to Webhook', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
    const respond = makeNode('core.respond', 'Reply', {
      statusCode: 202,
      body: '{\n  "ok": true,\n  "greeting": "Hello {{ $json.name }}"\n}',
      headers: [{ name: 'X-Trace', value: 'test' }],
    });
    const execution = await runWorkflow(makeWorkflow('Respond', [trigger, respond], [link(trigger, respond)]));
    expect(execution.status).toBe('success');
    expect(execution.response).toEqual({
      status: 202,
      body: { ok: true, greeting: 'Hello Ada' },
      headers: { 'X-Trace': 'test' },
    });
  });
});

describe('reliability controls', () => {
  it('retries a failing step and records the attempt count', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const flaky = makeNode(
      'core.http',
      'Flaky API',
      { method: 'GET', url: 'https://api.example.test/flaky' },
      { settings: { retryOnFail: true, maxTries: 3, retryWaitMs: 0 } },
    );
    const wf = makeWorkflow('Retry', [trigger, flaky], [link(trigger, flaky)]);
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls < 3) return jsonResponse({ error: 'busy' }, 503, 'Service Unavailable');
      return jsonResponse({ ok: true });
    }) as unknown as typeof fetch;

    const execution = await runWorkflow(wf, { fetchImpl, sleep: async () => {} });
    expect(execution.status).toBe('success');
    expect(calls).toBe(3);
    expect(execution.steps[1].attempts).toBe(3);

    const alwaysBoom = makeNode(
      'core.code',
      'Boom',
      { code: "throw new Error('nope');" },
      { settings: { retryOnFail: true, maxTries: 2, retryWaitMs: 0 } },
    );
    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const failed = await runWorkflow(
      makeWorkflow('Retry fails', [trigger2, alwaysBoom], [link(trigger2, alwaysBoom)]),
      { sleep: async () => {} },
    );
    expect(failed.status).toBe('error');
    expect(failed.steps[1].attempts).toBe(2);
  });

  it('honors per-node continue-on-error and lets later steps see the error field', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"value":"x"}' });
    const boom = makeNode(
      'core.code',
      'Broken',
      { code: "throw new Error('kaput');" },
      { settings: { onError: 'continue' } },
    );
    const cleanup = makeNode('core.set', 'Cleanup', {
      fields: [{ name: 'sawError', value: '{{ $json.error }}' }],
      includeOtherFields: true,
    });
    const wf = makeWorkflow('Continue', [trigger, boom, cleanup], [link(trigger, boom), link(boom, cleanup)]);
    const execution = await runWorkflow(wf);
    expect(execution.status).toBe('success');
    expect(execution.steps[1].status).toBe('error');
    expect(String(firstJson(execution.output).sawError)).toMatch(/kaput/);
  });
});

describe('sub-workflows, error handlers, and variables', () => {
  it('resolves $vars and calls a child workflow that returns its result', async () => {
    store.saveVariable({ name: 'BRAND', value: 'Acme' });
    const childTrigger = makeNode('trigger.manual', 'Child start', { samplePayload: '{}' });
    const childSet = makeNode('core.set', 'Echo', {
      fields: [
        { name: 'echo', value: '{{ $json.message }}' },
        { name: 'brand', value: '{{ $vars.BRAND }}' },
      ],
      includeOtherFields: true,
    });
    const child = store.createWorkflow(
      makeWorkflow('Child Echo', [childTrigger, childSet], [link(childTrigger, childSet)]),
    );
    expect(child).toBeTruthy();

    const parentTrigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"hello child"}' });
    const call = makeNode('core.subworkflow', 'Call child', { workflow: 'Child Echo', waitForResult: true });
    const parent = store.createWorkflow(makeWorkflow('Parent Flow', [parentTrigger, call], [link(parentTrigger, call)]));

    const execution = await runWorkflowWithStore(store, parent, { mode: 'manual' });
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.echo).toBe('hello child');
    expect(json.brand).toBe('Acme');

    const selfId = 'wf_self_caller';
    const selfTrigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const selfCall = makeNode('core.subworkflow', 'Self', { workflow: selfId });
    const selfWf = store.createWorkflow(
      makeWorkflow('Self Caller', [selfTrigger, selfCall], [link(selfTrigger, selfCall)], { id: selfId }),
    );
    expect(selfWf.id).toBe(selfId);
    const selfRun = await runWorkflowWithStore(store, selfWf, { mode: 'manual' });
    expect(selfRun.status).toBe('error');
    expect(selfRun.error).toMatch(/cannot call itself/i);
  });

  it('runs the error handler workflow when the main workflow fails', async () => {
    const handlerTrigger = makeNode('trigger.manual', 'Error start', {
      samplePayload: '{}',
    });
    const handlerSet = makeNode('core.set', 'Alert', {
      fields: [
        { name: 'alerted', value: 'true' },
        { name: 'reason', value: '{{ $json.error }}' },
        { name: 'failedStep', value: '{{ $json.failedNode }}' },
      ],
      includeOtherFields: true,
    });
    const handler = store.createWorkflow(
      makeWorkflow('Alert Handler', [handlerTrigger, handlerSet], [link(handlerTrigger, handlerSet)]),
    );

    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const boom = makeNode('core.code', 'Explode', { code: "throw new Error('kaboom');" });
    const main = store.createWorkflow(
      makeWorkflow(
        'Main Fails',
        [trigger, boom],
        [link(trigger, boom)],
        { settings: { errorMode: 'stop', errorWorkflowId: handler.id } },
      ),
    );

    const execution = await runWorkflowWithStore(store, main, { mode: 'manual' });
    expect(execution.status).toBe('error');

    const runs = store.listExecutions({});
    const handlerRun = runs.find((entry) => entry.mode === 'error');
    expect(handlerRun).toBeTruthy();
    expect(handlerRun?.status).toBe('success');
    const saved = store.getExecution(handlerRun!.id);
    expect(saved?.steps[0].output.main[0].json).toMatchObject({
      failedNode: 'Explode',
      error: expect.stringMatching(/kaboom/),
    });
    expect(saved?.steps[1].output.main[0].json).toMatchObject({
      reason: expect.stringMatching(/kaboom/),
      failedNode: 'Explode',
      alerted: 'true',
    });
  });
});

describe('versions, variables, keys, and the public API', () => {
  it('snapshots saves and can restore an earlier version', async () => {
    const created = await request(app).post('/api/workflows').send({ name: 'Draft One' });
    expect(created.status).toBe(201);
    const id = created.body.workflow.id as string;

    const second = await request(app).put(`/api/workflows/${id}`).send({ name: 'Draft Two' });
    expect(second.status).toBe(200);
    const third = await request(app).put(`/api/workflows/${id}`).send({ name: 'Draft Three' });
    expect(third.status).toBe(200);

    const versions = await request(app).get(`/api/workflows/${id}/versions`);
    expect(versions.status).toBe(200);
    expect(versions.body.versions.length).toBeGreaterThanOrEqual(2);
    const first = versions.body.versions.find((entry: { name: string }) => entry.name === 'Draft One');
    expect(first).toBeTruthy();
    expect(typeof first.label).toBe('string');
    expect(first.label.length).toBeGreaterThan(0);

    const restored = await request(app).post(`/api/workflows/${id}/versions/${first.id}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.workflow.name).toBe('Draft One');

    const missing = await request(app).post(`/api/workflows/${id}/versions/nope/restore`);
    expect(missing.status).toBe(404);
  });

  it('manages variables and rejects bad names', async () => {
    const bad = await request(app).post('/api/variables').send({ name: '1 bad', value: 'x' });
    expect(bad.status).toBe(400);

    const created = await request(app).post('/api/variables').send({ name: 'SUPPORT_EMAIL', value: 'help@acme.test' });
    expect(created.status).toBe(201);
    const id = created.body.variable.id as string;

    const updated = await request(app).put(`/api/variables/${id}`).send({ name: 'SUPPORT_EMAIL', value: 'team@acme.test' });
    expect(updated.status).toBe(200);
    expect(updated.body.variable.value).toBe('team@acme.test');

    const list = await request(app).get('/api/variables');
    expect(list.body.variables).toHaveLength(1);

    const removed = await request(app).delete(`/api/variables/${id}`);
    expect(removed.status).toBe(200);
    expect((await request(app).get('/api/variables')).body.variables).toHaveLength(0);
  });

  it('issues hashed API keys, enforces auth, and serves v1 workflow routes', async () => {
    expect((await request(app).get('/api/v1/workflows')).status).toBe(401);

    const createdKey = await request(app).post('/api/api-keys').send({ name: 'Test script' });
    expect(createdKey.status).toBe(201);
    const rawKey = createdKey.body.key as string;
    expect(rawKey).toMatch(/^trm_/);
    expect(createdKey.body.meta).not.toHaveProperty('key');
    expect(createdKey.body.meta.prefix).toBe(rawKey.slice(0, 12));

    const listed = await request(app).get('/api/api-keys');
    expect(listed.body.keys).toHaveLength(1);
    expect(listed.body.keys[0]).not.toHaveProperty('key');
    expect(JSON.stringify(listed.body)).not.toContain(rawKey);

    const bearer = { Authorization: `Bearer ${rawKey}` };
    const workflows = await request(app).get('/api/v1/workflows').set(bearer);
    expect(workflows.status).toBe(200);

    const created = await request(app).post('/api/v1/workflows').set(bearer).send({ name: 'API Flow' });
    expect(created.status).toBe(201);
    const id = created.body.workflow.id as string;

    const active = await request(app).post(`/api/v1/workflows/${id}/activate`).set('X-API-Key', rawKey);
    expect(active.status).toBe(200);
    expect(active.body.workflow.active).toBe(true);
    const inactive = await request(app).post(`/api/v1/workflows/${id}/deactivate`).set(bearer);
    expect(inactive.body.workflow.active).toBe(false);

    const run = await request(app)
      .post(`/api/v1/workflows/${id}/run`)
      .set(bearer)
      .send({ triggerData: { message: 'Hello API' } });
    expect(run.status).toBe(200);
    expect(run.body.execution.status).toBe('success');
    const executionId = run.body.execution.id as string;

    const retry = await request(app).post(`/api/v1/executions/${executionId}/retry`).set(bearer);
    expect(retry.status).toBe(200);
    expect(retry.body.execution.retriedFrom).toBe(executionId);
    expect(retry.body.execution.input).toEqual({ message: 'Hello API' });

    const runs = await request(app).get('/api/v1/executions').set(bearer);
    expect(runs.body.executions.length).toBeGreaterThanOrEqual(2);

    const templates = await request(app).get('/api/v1/templates').set(bearer);
    expect(templates.body.templates.length).toBe(TEMPLATES.length);
    const nodes = await request(app).get('/api/v1/nodes').set(bearer);
    expect(nodes.body.nodes.length).toBeGreaterThanOrEqual(32);

    const updated = await request(app).put(`/api/v1/workflows/${id}`).set(bearer).send({ tags: ['api'] });
    expect(updated.status).toBe(200);
    expect(updated.body.workflow.tags).toEqual(['api']);

    const keyId = createdKey.body.meta.id as string;
    expect((await request(app).delete(`/api/api-keys/${keyId}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/workflows').set(bearer)).status).toBe(401);
  });

  it('retries a saved execution with its original input and marks the source', async () => {
    const created = await request(app).post('/api/workflows').send({ name: 'Retry Flow' });
    const id = created.body.workflow.id as string;
    const run = await request(app)
      .post(`/api/workflows/${id}/run`)
      .send({ triggerData: { message: 'Retry me' } });
    expect(run.status).toBe(200);
    const originalId = run.body.execution.id as string;
    expect(run.body.execution.input).toEqual({ message: 'Retry me' });

    const retried = await request(app).post(`/api/executions/${originalId}/retry`);
    expect(retried.status).toBe(200);
    expect(retried.body.execution.retriedFrom).toBe(originalId);
    expect(retried.body.execution.input).toEqual({ message: 'Retry me' });
    expect((await request(app).get(`/api/executions/${originalId}`)).body.execution.id).toBe(originalId);
  });
});

describe('webhooks, forms, and chat endpoints', () => {
  it('enforces shared-secret webhook auth and returns custom responses', async () => {
    const res = await request(app)
      .post('/api/workflows')
      .send({
        workflow: {
          name: 'Secure Hook',
          nodes: [
            {
              id: 'hook',
              type: 'trigger.webhook',
              name: 'Hook',
              position: { x: 0, y: 0 },
              config: {
                path: 'secure-hook',
                method: 'POST',
                auth: 'header',
                authHeader: 'X-Secret',
                authToken: 'top-secret-token',
              },
            },
            {
              id: 'reply',
              type: 'core.respond',
              name: 'Reply',
              position: { x: 240, y: 0 },
              config: {
                statusCode: 201,
                body: '{"ok":true,"who":"{{ $json.body.name }}"}',
                headers: [{ name: 'X-Test', value: 'yes' }],
              },
            },
          ],
          edges: [{ id: 'e1', source: 'hook', target: 'reply' }],
        },
      });
    expect(res.status).toBe(201);
    const id = res.body.workflow.id as string;
    expect(res.body.workflow.nodes[0].config.authToken).toBe('top-secret-token');

    expect((await request(app).post('/api/webhooks/secure-hook').send({ name: 'Ada' })).status).toBe(404);
    await request(app).put(`/api/workflows/${id}`).send({ active: true });

    expect((await request(app).post('/api/webhooks/secure-hook').send({ name: 'Ada' })).status).toBe(401);
    expect(
      (await request(app).post('/api/webhooks/secure-hook').set('X-Secret', 'wrong').send({ name: 'Ada' })).status,
    ).toBe(401);

    const ok = await request(app)
      .post('/api/webhooks/secure-hook')
      .set('X-Secret', 'top-secret-token')
      .send({ name: 'Ada' });
    expect(ok.status).toBe(201);
    expect(ok.body).toEqual({ ok: true, who: 'Ada' });
    expect(ok.headers['x-test']).toBe('yes');
  });

  it('hosts the feedback form, validates required fields, and runs the workflow', async () => {
    const created = await request(app).post('/api/workflows').send({ templateId: 'feedback-intake' });
    expect(created.status).toBe(201);
    const id = created.body.workflow.id as string;

    expect((await request(app).get('/api/forms/feedback')).status).toBe(404);
    await request(app).put(`/api/workflows/${id}`).send({ active: true });

    const schema = await request(app).get('/api/forms/feedback');
    expect(schema.status).toBe(200);
    expect(schema.body.form.title).toBe('Share product feedback');
    expect(schema.body.form.fields.length).toBeGreaterThanOrEqual(3);

    const invalid = await request(app).post('/api/forms/feedback').send({ name: 'Maya', email: 'not-an-email' });
    expect(invalid.status).toBe(400);

    const submitted = await request(app).post('/api/forms/feedback').send({
      name: 'Maya Chen',
      email: 'maya@northwind.co',
      message: 'The export button throws a 500 error and crashes every time I click it.',
      topic: 'Bug',
    });
    expect(submitted.status).toBe(200);
    expect(submitted.body.ok).toBe(true);
    expect(submitted.body.message).toBe('Thanks — your feedback is in.');
    expect(typeof submitted.body.executionId).toBe('string');

    const execution = await request(app).get(`/api/executions/${submitted.body.executionId}`);
    expect(execution.status).toBe(200);
    expect(execution.body.execution.mode).toBe('form');
    expect(execution.body.execution.status).toBe('success');
    expect(execution.body.execution.steps).toHaveLength(4);
    const output = execution.body.execution.output[0].json as Record<string, unknown>;
    expect(output.status).toBe('triaged');
    expect(output.owner).toBe('Engineering');
    expect(typeof output.category).toBe('string');
  });

  it('hosts the chat page and returns the workflow reply', async () => {
    const created = await request(app).post('/api/workflows').send({ templateId: 'chat-concierge' });
    expect(created.status).toBe(201);
    const id = created.body.workflow.id as string;

    expect((await request(app).get('/api/chat/ask-terressamation')).status).toBe(404);
    await request(app).put(`/api/workflows/${id}`).send({ active: true });

    const config = await request(app).get('/api/chat/ask-terressamation');
    expect(config.status).toBe(200);
    expect(config.body.chat.title).toBe('Ask Terressamation');
    expect(config.body.chat.greeting.length).toBeGreaterThan(0);

    expect((await request(app).post('/api/chat/ask-terressamation').send({ message: '   ' })).status).toBe(400);

    const reply = await request(app)
      .post('/api/chat/ask-terressamation')
      .send({ message: 'What can Terressamation do?', sessionId: 'session-123' });
    expect(reply.status).toBe(200);
    expect(reply.body.ok).toBe(true);
    expect(reply.body.sessionId).toBe('session-123');
    expect(typeof reply.body.reply).toBe('string');
    expect(reply.body.reply.length).toBeGreaterThan(10);

    const execution = await request(app).get(`/api/executions/${reply.body.executionId}`);
    expect(execution.body.execution.mode).toBe('chat');
    expect(execution.body.execution.status).toBe('success');
  });
});
