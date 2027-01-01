import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { seedStore } from '../server/seed';
import { getTemplate } from '../shared/templates';
import type { Express } from 'express';

let dir: string;
let store: Store;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-api-'));
  store = new Store(dir);
  app = createApp(store);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('health and workflow API', () => {
  it('reports health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, service: 'terressamation', version: '1.10.0' });
    expect(typeof res.body.time).toBe('string');
  });

  it('creates a blank workflow, reads it, updates it, duplicates it and deletes it', async () => {
    const empty = await request(app).get('/api/workflows');
    expect(empty.status).toBe(200);
    expect(empty.body.workflows).toEqual([]);

    const created = await request(app)
      .post('/api/workflows')
      .send({ name: 'My first flow', description: 'Hello' });
    expect(created.status).toBe(201);
    const workflow = created.body.workflow;
    expect(workflow.name).toBe('My first flow');
    expect(workflow.nodes).toHaveLength(1);
    expect(workflow.nodes[0].type).toBe('trigger.manual');
    expect(workflow.active).toBe(false);

    const got = await request(app).get(`/api/workflows/${workflow.id}`);
    expect(got.status).toBe(200);
    expect(got.body.workflow.id).toBe(workflow.id);

    const updated = await request(app)
      .put(`/api/workflows/${workflow.id}`)
      .send({ name: 'Renamed flow', active: true, settings: { errorMode: 'continue' } });
    expect(updated.status).toBe(200);
    expect(updated.body.workflow.name).toBe('Renamed flow');
    expect(updated.body.workflow.active).toBe(true);
    expect(updated.body.workflow.settings.errorMode).toBe('continue');

    const badName = await request(app).put(`/api/workflows/${workflow.id}`).send({ name: '   ' });
    expect(badName.status).toBe(400);
    expect(badName.body.error).toMatch(/name/i);

    const badNodes = await request(app).put(`/api/workflows/${workflow.id}`).send({ nodes: 'nope' });
    expect(badNodes.status).toBe(400);

    const badActive = await request(app).put(`/api/workflows/${workflow.id}`).send({ active: 'yes' });
    expect(badActive.status).toBe(400);

    const duplicated = await request(app).post(`/api/workflows/${workflow.id}/duplicate`);
    expect(duplicated.status).toBe(201);
    expect(duplicated.body.workflow.id).not.toBe(workflow.id);
    expect(duplicated.body.workflow.name).toBe('Renamed flow copy');
    expect(duplicated.body.workflow.active).toBe(false);

    const deleted = await request(app).delete(`/api/workflows/${workflow.id}`);
    expect(deleted.status).toBe(200);
    expect((await request(app).get(`/api/workflows/${workflow.id}`)).status).toBe(404);
    expect((await request(app).delete(`/api/workflows/${workflow.id}`)).status).toBe(404);
    expect((await request(app).post('/api/workflows/missing/duplicate')).status).toBe(404);
  });

  it('creates a workflow from a template and rejects an unknown template', async () => {
    const res = await request(app)
      .post('/api/workflows')
      .send({ templateId: 'support-triage', name: 'Triage (copy)' });
    expect(res.status).toBe(201);
    expect(res.body.workflow.name).toBe('Triage (copy)');
    expect(res.body.workflow.nodes.length).toBe(getTemplate('support-triage')!.nodes.length);
    expect(res.body.workflow.edges.length).toBe(getTemplate('support-triage')!.edges.length);
    expect(res.body.workflow.tags).toEqual(['Support']);

    const unknown = await request(app).post('/api/workflows').send({ templateId: 'does-not-exist' });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toMatch(/Unknown template/);
  });

  it('imports a supplied workflow as a new draft and drops broken edges', async () => {
    const res = await request(app)
      .post('/api/workflows')
      .send({
        workflow: {
          id: 'attacker-chosen-id',
          name: 'Imported flow',
          active: true,
          nodes: [
            { id: 'a', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} },
            { id: 'b', type: 'core.set', name: 'Set', position: { x: 300, y: 0 }, config: {} },
          ],
          edges: [
            { id: 'e1', source: 'a', target: 'b' },
            { id: 'e2', source: 'a', target: 'ghost' },
          ],
        },
      });
    expect(res.status).toBe(201);
    expect(res.body.workflow.id).not.toBe('attacker-chosen-id');
    expect(res.body.workflow.name).toBe('Imported flow');
    expect(res.body.workflow.active).toBe(false);
    expect(res.body.workflow.edges).toHaveLength(1);
    expect(res.body.workflow.edges[0].targetHandle).toBe('main');

    const invalid = await request(app)
      .post('/api/workflows')
      .send({ workflow: { nodes: [{ name: 'No type' }], edges: [] } });
    expect(invalid.status).toBe(400);
  });

  it('returns JSON errors for malformed bodies and unknown API routes', async () => {
    const parsed = await request(app)
      .post('/api/workflows')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(parsed.status).toBe(400);
    expect(parsed.body).toEqual({ error: 'Invalid JSON body.' });

    const unknown = await request(app).get('/api/nope');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBeTruthy();
  });
});

describe('credentials API', () => {
  it('creates, lists, tests (http), and deletes credentials without leaking secrets', async () => {
    const created = await request(app)
      .post('/api/credentials')
      .send({
        name: 'Production API',
        type: 'ai-openai',
        data: { apiKey: 'sk-live-secret-abcd', baseUrl: 'https://api.openai.com/v1' },
      });
    expect(created.status).toBe(201);
    expect(created.body.credential).toMatchObject({ name: 'Production API', type: 'ai-openai', hint: '••••abcd' });
    expect(JSON.stringify(created.body)).not.toContain('sk-live-secret');

    const list = await request(app).get('/api/credentials');
    expect(list.status).toBe(200);
    expect(list.body.credentials).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain('sk-live-secret');
    expect(fs.readFileSync(path.join(dir, 'credentials.json'), 'utf8')).not.toContain('sk-live-secret');

    const http = await request(app)
      .post('/api/credentials')
      .send({
        name: 'CRM headers',
        type: 'http',
        data: { headers: { Authorization: 'Bearer secret' } },
      });
    expect(http.status).toBe(201);
    expect(http.body.credential.hint).toBe('1 header');
    const tested = await request(app).post(`/api/credentials/${http.body.credential.id}/test`).send({});
    expect(tested.status).toBe(200);
    expect(tested.body.ok).toBe(true);
    expect(tested.body.message).toMatch(/Headers are attached/);

    const bad = await request(app).post('/api/credentials').send({ name: 'Bad', type: 'ai-openai', data: {} });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/API key/);

    expect((await request(app).delete(`/api/credentials/${created.body.credential.id}`)).status).toBe(200);
    expect((await request(app).delete(`/api/credentials/${created.body.credential.id}`)).status).toBe(404);
    expect((await request(app).post('/api/credentials/nope/test')).status).toBe(404);
  });
});

describe('runs and executions API', () => {
  it('runs the Lead Qualifier template with Demo AI and saves the execution', async () => {
    const created = await request(app).post('/api/workflows').send({ templateId: 'lead-qualifier' });
    const workflowId = created.body.workflow.id as string;

    const run = await request(app).post(`/api/workflows/${workflowId}/run`).send({});
    expect(run.status).toBe(200);
    const execution = run.body.execution;
    expect(execution.workflowId).toBe(workflowId);
    expect(execution.mode).toBe('manual');
    expect(execution.status).toBe('success');
    expect(execution.steps.length).toBeGreaterThanOrEqual(4);

    const output = execution.output[0].json;
    expect(output.status).toBe('qualified');
    expect(output.data).toMatchObject({ name: 'Maya Chen', company: 'Northwind Labs', budget: 24000 });
    expect(typeof output.reply).toBe('string');
    expect(output.reply.length).toBeGreaterThan(40);
    expect(output.reply).not.toMatch(/\[Name\]/);

    const list = await request(app).get(`/api/workflows/${workflowId}/executions`);
    expect(list.status).toBe(200);
    expect(list.body.executions).toHaveLength(1);
    expect(list.body.executions[0]).toMatchObject({ id: execution.id, status: 'success', mode: 'manual', stepCount: execution.steps.length });
    expect(list.body.executions[0].steps).toBeUndefined();

    const global = await request(app).get('/api/executions').query({ status: 'success', q: 'Maya' });
    expect(global.status).toBe(200);
    expect(global.body.executions.map((e: { id: string }) => e.id)).toContain(execution.id);

    const detail = await request(app).get(`/api/executions/${execution.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.execution.steps).toHaveLength(execution.steps.length);
    expect((await request(app).get('/api/executions/exec_missing')).status).toBe(404);

    expect((await request(app).post(`/api/workflows/${workflowId}/run`).send({ triggerData: [] })).status).toBe(400);
    expect((await request(app).post('/api/workflows/wf_missing/run').send({})).status).toBe(404);

    // Clear history for this workflow only.
    await request(app).post(`/api/workflows/${workflowId}/run`).send({});
    expect((await request(app).delete(`/api/workflows/${workflowId}/executions`)).status).toBe(200);
    expect((await request(app).get(`/api/workflows/${workflowId}/executions`)).body.executions).toHaveLength(0);
  });

  it('runs a simple custom workflow with trigger data', async () => {
    const created = await request(app)
      .post('/api/workflows')
      .send({
        name: 'Echo',
        workflow: {
          nodes: [
            { id: 'start', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} },
            {
              id: 'set',
              type: 'core.set',
              name: 'Greet',
              position: { x: 300, y: 0 },
              config: { fields: [{ name: 'greeting', value: 'Hello {{ $json.name }}' }], includeOtherFields: true },
            },
          ],
          edges: [{ id: 'e1', source: 'start', target: 'set' }],
        },
      });
    const workflowId = created.body.workflow.id as string;
    const run = await request(app)
      .post(`/api/workflows/${workflowId}/run`)
      .send({ triggerData: { name: 'Sam' } });
    expect(run.status).toBe(200);
    expect(run.body.execution.status).toBe('success');
    expect(run.body.execution.output[0].json).toMatchObject({ name: 'Sam', greeting: 'Hello Sam' });
  });
});

describe('webhooks', () => {
  it('only accepts requests for active workflows and validates method', async () => {
    const created = await request(app).post('/api/workflows').send({ templateId: 'support-triage' });
    const workflowId = created.body.workflow.id as string;
    const trigger = created.body.workflow.nodes.find((n: { type: string }) => n.type === 'trigger.webhook');
    const sample = JSON.parse(trigger.config.sampleBody);

    const draft = await request(app).post('/api/webhooks/support-triage').send(sample);
    expect(draft.status).toBe(404);
    expect(draft.body.error).toMatch(/No active workflow/);

    await request(app).put(`/api/workflows/${workflowId}`).send({ active: true });

    const options = await request(app).options('/api/webhooks/support-triage');
    expect(options.status).toBe(204);
    expect(options.headers['access-control-allow-origin']).toBe('*');

    const run = await request(app).post('/api/webhooks/support-triage').send(sample);
    expect(run.status).toBe(200);
    expect(run.body.ok).toBe(true);
    expect(run.body.workflow).toBe('Support Ticket Triage');
    expect(typeof run.body.executionId).toBe('string');
    expect(run.body.output[0].json.priority).toBe('P1');
    expect(run.body.output[0].json.status).toBe('escalated');
    expect(run.body.output[0].json.body).toMatchObject({ customer: 'Jordan Lee' });

    const wrongMethod = await request(app).put('/api/webhooks/support-triage').send(sample);
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.body.error).toMatch(/expects POST/);

    const noMatch = await request(app).post('/api/webhooks/unknown-hook').send({});
    expect(noMatch.status).toBe(404);
    expect((await request(app).get('/api/webhooks/')).status).toBe(400);

    const history = await request(app).get(`/api/workflows/${workflowId}/executions`);
    expect(history.body.executions[0].mode).toBe('webhook');
  });

  it('supports webhook paths with multiple segments and ANY method', async () => {
    const created = await request(app)
      .post('/api/workflows')
      .send({
        name: 'Multi webhook',
        workflow: {
          active: true,
          nodes: [
            {
              id: 'hook',
              type: 'trigger.webhook',
              name: 'Hook',
              position: { x: 0, y: 0 },
              config: { path: 'team/tickets', method: 'ANY' },
            },
            { id: 'set', type: 'core.set', name: 'Set', position: { x: 300, y: 0 }, config: {} },
          ],
          edges: [{ id: 'e1', source: 'hook', target: 'set' }],
        },
      });
    const workflowId = created.body.workflow.id as string;
    await request(app).put(`/api/workflows/${workflowId}`).send({ active: true });

    const get = await request(app).get('/api/webhooks/team/tickets?source=test');
    expect(get.status).toBe(200);
    expect(get.body.ok).toBe(true);
    const execution = await request(app).get(`/api/executions/${get.body.executionId}`);
    expect(execution.body.execution.status).toBe('success');
    const triggerStep = execution.body.execution.steps.find((s: { nodeId: string }) => s.nodeId === 'hook');
    expect(triggerStep.output.main[0].json.method).toBe('GET');
    expect(triggerStep.output.main[0].json.query).toMatchObject({ source: 'test' });
  });
});

describe('static serving and seeding', () => {
  it('serves the built SPA for non-API GET requests only when the directory exists', async () => {
    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-static-'));
    try {
      fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>Terressamation test</title>');
      const staticApp = createApp(store, { staticDir });
      const page = await request(staticApp).get('/workflows/anything');
      expect(page.status).toBe(200);
      expect(page.text).toContain('Terressamation test');
      const api404 = await request(staticApp).get('/api/not-real');
      expect(api404.status).toBe(404);
      expect(api404.headers['content-type']).toMatch(/json/);
    } finally {
      fs.rmSync(staticDir, { recursive: true, force: true });
    }
  });

  it('seeds example workflows and real demo runs only on an empty store', async () => {
    const seeded = await seedStore(store);
    expect(seeded).toBe(true);
    const workflows = store.listWorkflows();
    expect(workflows).toHaveLength(3);
    expect(workflows.map((w) => w.name).sort()).toEqual(['AI Lead Qualifier', 'Daily Signal', 'Support Ticket Triage']);
    const support = workflows.find((w) => w.name === 'Support Ticket Triage')!;
    expect(support.active).toBe(true);
    const executions = store.listExecutions({ limit: 20 });
    expect(executions.length).toBe(2);
    expect(executions.some((e) => e.workflowId === support.id && e.mode === 'webhook')).toBe(true);

    const again = await seedStore(store);
    expect(again).toBe(false);
    expect(store.listWorkflows()).toHaveLength(3);
    expect(store.listExecutions({ limit: 20 })).toHaveLength(2);
  });
});
