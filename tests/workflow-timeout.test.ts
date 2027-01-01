import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { Item, Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { runWorkflow } from '../server/engine';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { BrowserStore, memoryStorage } from '../src/lib/browser/store';

const STUDIO_KEY = 'studio-test-key-workflow-timeout-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };
const VALIDATION_MESSAGE =
  'settings.timeoutMs must be a whole number of milliseconds between 1,000 and 600,000, or 0 to clear.';

let sequence = 0;
let dir: string;
let store: Store;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-workflow-timeout-'));
  store = new Store(dir);
  app = createApp(store, { accessKey: STUDIO_KEY });
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
    ...extra,
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  settings: WorkflowSettings = {},
): Workflow {
  return {
    id: `wf_timeout_${sequence}`,
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

const hangingFetch = (() => new Promise<Response>(() => undefined)) as unknown as typeof fetch;

function firstJson(items: Item[]): Record<string, unknown> {
  expect(items.length).toBeGreaterThan(0);
  return items[0].json;
}

describe('workflow timeout in the engine', () => {
  it('leaves runs without a timeout unchanged and lets fast runs finish', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"value":7}' });
    const set = makeNode('core.set', 'Set', { fields: [{ name: 'double', value: '{{ $json.value * 2 }}' }] });
    const fast = await runWorkflow(makeWorkflow('Fast', [trigger, set], [link(trigger, set)], { timeoutMs: 5000 }));
    expect(fast.status).toBe('success');
    expect(firstJson(fast.output)).toEqual({ value: 7, double: 14 });
    expect(fast.error).toBeUndefined();

    const plain = await runWorkflow(makeWorkflow('Plain', [trigger, set], [link(trigger, set)]));
    expect(plain.status).toBe('success');
  });

  it('stops a hanging HTTP step at the deadline and skips later steps', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"go":true}' });
    const http = makeNode('core.http', 'Slow API', { method: 'GET', url: 'https://api.example.test/slow' });
    const later = makeNode('core.set', 'Later', { fields: [{ name: 'shouldRun', value: 'yes' }] });
    const workflow = makeWorkflow(
      'Hanging API',
      [trigger, http, later],
      [link(trigger, http), link(http, later)],
      { timeoutMs: 50 },
    );
    const started = Date.now();
    const execution = await runWorkflow(workflow, { fetchImpl: hangingFetch });
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(1000);
    expect(execution.status).toBe('error');
    expect(execution.error).toBe('Workflow timed out after 0.05 seconds.');
    expect(execution.steps.map((step) => step.nodeName)).toEqual(['Start', 'Slow API']);
    const slowStep = execution.steps.find((step) => step.nodeName === 'Slow API');
    expect(slowStep?.status).toBe('error');
    expect(slowStep?.error).toBe('Workflow timed out after 0.05 seconds.');
    expect(execution.steps.some((step) => step.nodeName === 'Later')).toBe(false);
  });

  it('does not let Continue on error swallow a workflow timeout', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const http = makeNode('core.http', 'Slow API', { method: 'GET', url: 'https://api.example.test/slow' });
    const later = makeNode('core.set', 'Later', { fields: [{ name: 'shouldRun', value: 'yes' }] });
    const workflow = makeWorkflow(
      'Continue timeout',
      [trigger, http, later],
      [link(trigger, http), link(http, later)],
      { errorMode: 'continue', timeoutMs: 40 },
    );
    const started = Date.now();
    const execution = await runWorkflow(workflow, { fetchImpl: hangingFetch });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(execution.status).toBe('error');
    expect(execution.error).toBe('Workflow timed out after 0.04 seconds.');
    expect(execution.steps.some((step) => step.nodeName === 'Later')).toBe(false);
    expect(execution.output).toEqual([]);
  });

  it('bounds retry waits by the deadline instead of sleeping through them', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const stop = makeNode(
      'core.stopError',
      'Stop',
      { message: 'retry me' },
      { settings: { retryOnFail: true, maxTries: 3, retryWaitMs: 5000 } },
    );
    const workflow = makeWorkflow('Retry timeout', [trigger, stop], [link(trigger, stop)], { timeoutMs: 60 });
    const started = Date.now();
    const execution = await runWorkflow(workflow);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(execution.status).toBe('error');
    expect(execution.error).toBe('Workflow timed out after 0.06 seconds.');
    const stopStep = execution.steps.find((step) => step.nodeName === 'Stop');
    expect(stopStep?.status).toBe('error');
    expect(stopStep?.attempts).toBe(1);
  });

  it('caps a Wait step at the remaining time and fails with the timeout message', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const wait = makeNode('core.wait', 'Hold', { seconds: 30 });
    const workflow = makeWorkflow('Wait timeout', [trigger, wait], [link(trigger, wait)], { timeoutMs: 60 });
    const waits: number[] = [];
    const started = Date.now();
    const execution = await runWorkflow(workflow, {
      sleep: async (ms) => {
        waits.push(ms);
        await new Promise((resolve) => setTimeout(resolve, ms));
      },
    });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(waits.length).toBe(1);
    expect(waits[0]).toBeGreaterThan(0);
    expect(waits[0]).toBeLessThanOrEqual(60);
    expect(execution.status).toBe('error');
    expect(execution.error).toBe('Workflow timed out after 0.06 seconds.');
  });

  it('bounds a sub-workflow by the parent deadline', async () => {
    const childTrigger = makeNode('trigger.manual', 'Child start', { samplePayload: '{}' });
    const childHttp = makeNode('core.http', 'Child slow API', { method: 'GET', url: 'https://api.example.test/slow' });
    const child = makeWorkflow('Child', [childTrigger, childHttp], [link(childTrigger, childHttp)]);
    const parentTrigger = makeNode('trigger.manual', 'Parent start', { samplePayload: '{"id":1}' });
    const sub = makeNode('core.subworkflow', 'Call child', { workflow: child.id, waitForResult: true });
    const parent = makeWorkflow('Parent', [parentTrigger, sub], [link(parentTrigger, sub)], { timeoutMs: 60 });
    const started = Date.now();
    const execution = await runWorkflow(parent, {
      fetchImpl: hangingFetch,
      resolveWorkflow: (key) => (key === child.id || key === 'Child' ? child : undefined),
    });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/^Workflow timed out after /);
  });

  it('clears its timer so a fast run inside a long timeout leaves no dangling timeout', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"ok":true}' });
    const workflow = makeWorkflow('Cleared', [trigger], [], { timeoutMs: 600000 });
    const execution = await runWorkflow(workflow);
    expect(execution.status).toBe('success');
    expect(execution.durationMs).toBeLessThan(1000);
    expect(firstJson(execution.output)).toEqual({ ok: true });
  });
});

describe('workflow timeout validation and storage', () => {
  const manualNode = {
    id: 'manual',
    type: 'trigger.manual',
    name: 'Manual',
    position: { x: 0, y: 0 },
    config: {},
  };

  it('validates, persists, and clears timeoutMs on the server edition', async () => {
    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({
        name: 'Timeout API flow',
        workflow: { nodes: [manualNode], edges: [], settings: { errorMode: 'stop', timeoutMs: 30000 } },
      });
    expect(created.status).toBe(201);
    const id = created.body.workflow.id as string;
    expect(created.body.workflow.settings.timeoutMs).toBe(30000);

    for (const bad of [500, 999, 600001, 1000.5, '5000', true]) {
      const res = await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ settings: { timeoutMs: bad } });
      expect(res.status, JSON.stringify({ bad, body: res.body })).toBe(400);
      expect(res.body.error).toBe(VALIDATION_MESSAGE);
    }

    const updated = await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ settings: { timeoutMs: 45000 } });
    expect(updated.status).toBe(200);
    expect(updated.body.workflow.settings.timeoutMs).toBe(45000);
    expect(new Store(dir).getWorkflow(id)?.settings.timeoutMs).toBe(45000);

    const clearedByZero = await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ settings: { timeoutMs: 0 } });
    expect(clearedByZero.status).toBe(200);
    expect(clearedByZero.body.workflow.settings.timeoutMs).toBeUndefined();
    expect(new Store(dir).getWorkflow(id)?.settings.timeoutMs).toBeUndefined();

    await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ settings: { timeoutMs: 60000 } });
    const clearedByNull = await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ settings: { timeoutMs: null } });
    expect(clearedByNull.status).toBe(200);
    expect(clearedByNull.body.workflow.settings.timeoutMs).toBeUndefined();
  });

  it('validates, persists, and clears timeoutMs on the browser edition', async () => {
    const storage = memoryStorage();
    new BrowserStore(storage);
    const backend = new BrowserBackend(storage);
    const created = (await backend.request('POST', '/api/workflows', {
      name: 'Browser timeout flow',
      workflow: { nodes: [manualNode], edges: [], settings: { errorMode: 'stop', timeoutMs: 1500 } },
    })) as { workflow: Workflow };
    const id = created.workflow.id;
    expect(created.workflow.settings?.timeoutMs).toBe(1500);

    for (const bad of [500, 999, 600001, 1000.5, '5000', true]) {
      await expect(
        backend.request('PUT', `/api/workflows/${id}`, { settings: { timeoutMs: bad } }),
      ).rejects.toMatchObject({ status: 400, message: VALIDATION_MESSAGE });
    }

    const updated = (await backend.request('PUT', `/api/workflows/${id}`, {
      settings: { timeoutMs: 3000 },
    })) as { workflow: Workflow };
    expect(updated.workflow.settings?.timeoutMs).toBe(3000);

    const reloaded = new BrowserBackend(storage);
    const stored = (await reloaded.request('GET', `/api/workflows/${id}`)) as { workflow: Workflow };
    expect(stored.workflow.settings?.timeoutMs).toBe(3000);

    const cleared = (await reloaded.request('PUT', `/api/workflows/${id}`, {
      settings: { timeoutMs: 0 },
    })) as { workflow: Workflow };
    expect(cleared.workflow.settings?.timeoutMs).toBeUndefined();

    const legacy = (await reloaded.request('POST', '/api/workflows', {
      name: 'Browser legacy timeout',
      workflow: { nodes: [manualNode], edges: [], settings: { timeoutMs: 50 } },
    })) as { workflow: Workflow };
    expect(legacy.workflow.settings?.timeoutMs).toBeUndefined();
  });

  it('documents the timeout setting in the Inspector and docs', () => {
    const inspector = fs.readFileSync(path.resolve('src/builder/Inspector.tsx'), 'utf8');
    expect(inspector).toContain('Workflow timeout');
    expect(inspector).toContain('timeoutMs: seconds * 1000');
    expect(inspector).toContain('timeoutMs: 0');
    expect(inspector).toContain('aria-invalid={timeoutInvalid}');
    expect(inspector).toContain('1 to 600 seconds');
    expect(inspector).toContain('type="number"');
    expect(inspector).toContain('min={1}');
    expect(inspector).toContain('max={600}');

    const features = fs.readFileSync(path.resolve('docs/FEATURES.md'), 'utf8');
    expect(features).toMatch(/\| Workflow timeout \| S \|/);
    const usage = fs.readFileSync(path.resolve('docs/USAGE.md'), 'utf8');
    expect(usage).toContain('Workflow timeout');
    expect(usage).toContain('Workflow timed out after');
  });
});
