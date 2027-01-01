import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { runWorkflow } from '../server/engine';
import { BrowserBackend } from '../src/lib/browser/backend';
import { BrowserStore, memoryStorage } from '../src/lib/browser/store';
import { getNodeType } from '../shared/catalog';
import {
  PINNED_MAX_BYTES,
  PINNED_MAX_ITEMS,
  clonePinnedItems,
  isNodePinned,
  normalizePinnedData,
  validatePinnedData,
} from '../shared/pin-data';
import {
  exportN8nJson,
  exportTerressamationJson,
  importWorkflowJson,
} from '../src/lib/n8n';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';

let sequence = 0;

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 240, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
    ...extra,
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return {
    id: `e${sequence}`,
    source: source.id,
    target: target.id,
    sourceHandle: 'main',
    targetHandle: 'main',
  };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: `wf_pin_${sequence}`,
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

function pinned(value: Record<string, unknown>): Item[] {
  return [{ json: value }];
}

describe('pinned data helpers', () => {
  it('validates and clones JSON items, including an empty list', () => {
    const empty = validatePinnedData([]);
    expect(empty).toEqual({ ok: true, value: [] });
    const input = [{ json: { value: 'pinned', nested: { count: 2 }, list: [1, 'two'] } }];
    const result = validatePinnedData(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(input);
    expect(result.value[0]).not.toBe(input[0]);
    input[0].json.value = 'changed';
    expect(result.value[0].json.value).toBe('pinned');
    expect(clonePinnedItems(input)).toEqual([{ json: { value: 'changed', nested: { count: 2 }, list: [1, 'two'] } }]);
  });

  it('rejects bad shapes, too many items, oversized data, loops, and strips dangerous keys', () => {
    expect(validatePinnedData('nope')).toEqual({ ok: false, error: 'Pinned data must be a list of output items.' });
    expect(validatePinnedData([{ value: 1 }])).toMatchObject({ ok: false });
    expect(validatePinnedData([{ json: [] }])).toMatchObject({ ok: false });
    expect(validatePinnedData(Array.from({ length: PINNED_MAX_ITEMS + 1 }, () => ({ json: {} })))).toEqual({
      ok: false,
      error: `Pinned data can hold at most ${PINNED_MAX_ITEMS} items.`,
    });
    const big = validatePinnedData([{ json: { text: 'x'.repeat(PINNED_MAX_BYTES + 1) } }]);
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.error).toContain('too large');
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(validatePinnedData([{ json: loop }])).toMatchObject({ ok: false, error: 'Pinned data cannot contain loops.' });
    expect(validatePinnedData([{ json: { bad: Number.NaN } }])).toMatchObject({ ok: false });

    const parsed = JSON.parse('{"safe":1,"__proto__":{"polluted":true},"constructor":"x","nested":{"__proto__":{"a":1},"ok":2}}');
    const cleaned = validatePinnedData([{ json: parsed }]);
    expect(cleaned.ok).toBe(true);
    if (!cleaned.ok) return;
    const json = cleaned.value[0].json;
    expect(json.safe).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(json, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(json, 'constructor')).toBe(false);
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    expect((json.nested as Record<string, unknown>).ok).toBe(2);
  });

  it('normalizes invalid values to undefined and reports pin state', () => {
    expect(normalizePinnedData(undefined)).toBeUndefined();
    expect(normalizePinnedData([{ nope: true }])).toBeUndefined();
    expect(normalizePinnedData(pinned({ ok: true }))).toEqual(pinned({ ok: true }));
    expect(isNodePinned({ pinnedData: [] })).toBe(true);
    expect(isNodePinned({ pinnedData: undefined })).toBe(false);
    expect(isNodePinned(null)).toBe(false);
  });
});

describe('engine pinned data behavior', () => {
  it('uses pinned data in manual and test runs, skips the real node, and passes items downstream', async () => {
    const code = makeNode(
      'core.code',
      'Expensive call',
      { code: "throw new Error('The real node ran');" },
      { pinnedData: pinned({ value: 'pinned-value', count: 3 }) },
    );
    const trigger = makeNode('trigger.manual', 'Start');
    const after = makeNode('core.set', 'Format', {
      fields: [{ name: 'label', value: '{{ $json.value }}:{{ $json.count }}' }],
      includeOtherFields: true,
    });
    const workflow = makeWorkflow('Pinned manual', [trigger, code, after], [link(trigger, code), link(code, after)]);

    const execution = await runWorkflow(workflow, { mode: 'manual' });
    expect(execution.status).toBe('success');
    const step = execution.steps.find((entry) => entry.nodeId === code.id)!;
    expect(step.status).toBe('success');
    expect(step.pinned).toBe(true);
    expect(step.output.main).toEqual([{ json: { value: 'pinned-value', count: 3 } }]);
    expect(step.logs).toContain('Used pinned data; this node did not run.');
    expect(execution.output[0].json).toMatchObject({ value: 'pinned-value', count: 3, label: 'pinned-value:3' });

    const testRun = await runWorkflow(workflow, { mode: 'test' });
    expect(testRun.status).toBe('success');
    expect(testRun.steps.find((entry) => entry.nodeId === code.id)?.pinned).toBe(true);

    // Unpinned, the same node fails, which proves the manual run above did not execute it.
    const unpinned = makeWorkflow(
      'Unpinned manual',
      [{ ...code, pinnedData: undefined }, trigger, after],
      [link(trigger, { ...code, pinnedData: undefined }), link(code, after)],
    );
    const failed = await runWorkflow(unpinned, { mode: 'manual' });
    expect(failed.status).toBe('error');
    expect(failed.error).toContain('The real node ran');
  });

  it('can pin a trigger output for manual runs', async () => {
    const trigger = makeNode(
      'trigger.manual',
      'Start',
      { samplePayload: '{"source":"sample"}' },
      { pinnedData: pinned({ source: 'pinned-trigger' }) },
    );
    const after = makeNode('core.set', 'Copy', {
      fields: [{ name: 'seen', value: '{{ $json.source }}' }],
      includeOtherFields: false,
    });
    const workflow = makeWorkflow('Pinned trigger', [trigger, after], [link(trigger, after)]);
    const execution = await runWorkflow(workflow, { mode: 'manual' });
    expect(execution.status).toBe('success');
    expect(execution.steps[0].pinned).toBe(true);
    expect(execution.output).toEqual([{ json: { seen: 'pinned-trigger' } }]);
  });

  it('ignores pinned data in live webhook runs and runs the real node', async () => {
    const trigger = makeNode('trigger.webhook', 'Hook', { path: 'pin-live', method: 'POST', auth: 'none' });
    const set = makeNode(
      'core.set',
      'Live value',
      { fields: [{ name: 'value', value: 'live' }], includeOtherFields: false },
      { pinnedData: pinned({ value: 'pinned' }) },
    );
    const workflow = makeWorkflow('Live ignores pin', [trigger, set], [link(trigger, set)]);
    const execution = await runWorkflow(workflow, {
      mode: 'webhook',
      triggerData: { body: {}, query: {}, headers: {}, method: 'POST' },
    });
    expect(execution.status).toBe('success');
    const step = execution.steps.find((entry) => entry.nodeId === set.id)!;
    expect(step.pinned).toBeUndefined();
    expect(execution.output).toEqual([{ json: { value: 'live' } }]);
  });

  it('ignores invalid or oversized pinned data and executes the node', async () => {
    const code = makeNode(
      'core.code',
      'Real code',
      { code: "throw new Error('Real node ran with bad pin');" },
      { pinnedData: [{ json: { ok: true } }, { notJson: true }] as unknown as Item[] },
    );
    const trigger = makeNode('trigger.manual', 'Start');
    const workflow = makeWorkflow('Bad pin', [trigger, code], [link(trigger, code)]);
    const execution = await runWorkflow(workflow, { mode: 'manual' });
    expect(execution.status).toBe('error');
    expect(execution.error).toContain('Real node ran with bad pin');
  });
});

describe('pinned data persistence', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-pin-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('server store and workflow API keep valid pinned data and drop invalid data', async () => {
    const store = new Store(dir);
    const trigger = makeNode('trigger.manual', 'Start');
    const set = makeNode('core.set', 'Mocked', {}, { pinnedData: pinned({ value: 'pinned' }) });
    const workflow = store.createWorkflow({
      name: 'Server pin',
      nodes: [trigger, set],
      edges: [link(trigger, set)],
      settings: { errorMode: 'stop' },
    });
    expect(workflow.nodes[1].pinnedData).toEqual(pinned({ value: 'pinned' }));

    const reloaded = new Store(dir);
    expect(reloaded.getWorkflow(workflow.id)?.nodes[1].pinnedData).toEqual(pinned({ value: 'pinned' }));
    const raw = fs.readFileSync(path.join(dir, 'workflows.json'), 'utf8');
    expect(raw).toContain('"pinnedData"');
    expect(raw).toContain('pinned');

    const renamed = store.saveWorkflow(workflow.id, { name: 'Server pin renamed' });
    expect(renamed?.nodes[1].pinnedData).toEqual(pinned({ value: 'pinned' }));
    const versions = store.listVersions(workflow.id);
    expect(versions.length).toBeGreaterThan(0);
    expect(store.getVersion(workflow.id, versions[0].id)?.workflow.nodes[1].pinnedData).toEqual(
      pinned({ value: 'pinned' }),
    );
    const copy = store.duplicateWorkflow(workflow.id);
    expect(copy?.nodes.find((node) => node.name === 'Mocked')?.pinnedData).toEqual(pinned({ value: 'pinned' }));

    const app: Express = createApp(store, { accessKey: 'studio-test-key-pin-data-123' });
    const auth = { Authorization: 'Bearer studio-test-key-pin-data-123' };
    const put = await request(app)
      .put(`/api/workflows/${workflow.id}`)
      .set(auth)
      .send({ nodes: [{ ...set, pinnedData: pinned({ value: 'updated' }) }, trigger] });
    expect(put.status).toBe(200);
    expect(put.body.workflow.nodes[0].pinnedData).toEqual(pinned({ value: 'updated' }));

    const bad = await request(app)
      .put(`/api/workflows/${workflow.id}`)
      .set(auth)
      .send({ nodes: [{ ...set, pinnedData: [{ nope: true }] }, trigger] });
    expect(bad.status).toBe(200);
    expect(bad.body.workflow.nodes[0].pinnedData).toBeUndefined();

    const huge = await request(app)
      .put(`/api/workflows/${workflow.id}`)
      .set(auth)
      .send({ nodes: [{ ...set, pinnedData: [{ json: { text: 'x'.repeat(PINNED_MAX_BYTES + 10) } }] }, trigger] });
    expect(huge.status).toBe(200);
    expect(huge.body.workflow.nodes[0].pinnedData).toBeUndefined();
  });

  it('browser store and browser backend preserve pinned data across reloads', async () => {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    const trigger = makeNode('trigger.manual', 'Start');
    const set = makeNode('core.set', 'Mocked', {}, { pinnedData: pinned({ value: 'local-pin' }) });
    const created = (await backend.request('POST', '/api/workflows', {
      name: 'Browser pin',
      workflow: { nodes: [trigger, set], edges: [link(trigger, set)] },
    })) as { workflow: Workflow };
    expect(created.workflow.nodes[1].pinnedData).toEqual(pinned({ value: 'local-pin' }));

    const updated = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, {
      nodes: [{ ...set, pinnedData: pinned({ value: 'local-updated' }) }, trigger],
    })) as { workflow: Workflow };
    expect(updated.workflow.nodes[0].pinnedData).toEqual(pinned({ value: 'local-updated' }));

    const second = new BrowserBackend(storage);
    const fetched = (await second.request('GET', `/api/workflows/${created.workflow.id}`)) as { workflow: Workflow };
    expect(fetched.workflow.nodes.find((node) => node.id === set.id)?.pinnedData).toEqual(
      pinned({ value: 'local-updated' }),
    );

    const store = new BrowserStore(storage);
    expect(store.getWorkflow(created.workflow.id)?.nodes[0].pinnedData).toEqual(pinned({ value: 'local-updated' }));
  });
});

describe('pinned data exports and imports', () => {
  it('n8n export maps pinned data to top-level pinData and round-trips through metadata', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const set = makeNode(
      'core.set',
      'Mocked',
      { fields: [{ name: 'value', value: 'real' }], includeOtherFields: false },
      { pinnedData: pinned({ value: 'pinned' }) },
    );
    const workflow = makeWorkflow('n8n pins', [trigger, set], [link(trigger, set)]);
    const exported = JSON.parse(exportN8nJson(workflow));
    expect(exported.pinData.Mocked).toEqual([{ json: { value: 'pinned' } }]);
    const imported = importWorkflowJson(JSON.stringify(exported));
    expect(imported.source).toBe('n8n');
    const importedSet = imported.workflow.nodes?.find((node) => node.name === 'Mocked');
    expect(importedSet?.pinnedData).toEqual([{ json: { value: 'pinned' } }]);

    // An n8n file with pinData but no Terressamation metadata still imports the pins.
    const rawN8n = {
      name: 'Native n8n pins',
      nodes: [
        { id: '1', name: 'When clicking', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
        { id: '2', name: 'HTTP Mock', type: 'n8n-nodes-base.httpRequest', typeVersion: 4, position: [200, 0], parameters: { url: 'https://example.com' } },
      ],
      connections: { 'When clicking': { main: [[{ node: 'HTTP Mock', type: 'main', index: 0 }]] } },
      pinData: { 'HTTP Mock': [{ json: { answer: 42 } }] },
    };
    const native = importWorkflowJson(JSON.stringify(rawN8n));
    expect(native.workflow.nodes?.find((node) => node.name === 'HTTP Mock')?.pinnedData).toEqual([
      { json: { answer: 42 } },
    ]);
  });

  it('scrubs secret-named fields inside pinned data on exports', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const set = makeNode(
      'core.set',
      'Mocked',
      { fields: [{ name: 'value', value: 'real' }] },
      {
        pinnedData: [
          {
            json: {
              value: 'keep-me',
              token: 'PIN_SECRET_TOKEN',
              password: 'PIN_SECRET_PASSWORD',
              nested: { apiKey: 'PIN_SECRET_KEY', note: 'keep-note' },
            },
          },
        ],
      },
    );
    const workflow = makeWorkflow('Secrets in pins', [trigger, set], [link(trigger, set)]);
    const terressamation = exportTerressamationJson(workflow);
    expect(terressamation).not.toContain('PIN_SECRET_TOKEN');
    expect(terressamation).not.toContain('PIN_SECRET_PASSWORD');
    expect(terressamation).not.toContain('PIN_SECRET_KEY');
    const parsed = JSON.parse(terressamation);
    const exportedSet = parsed.workflow.nodes.find((node: WorkflowNode) => node.name === 'Mocked');
    expect(exportedSet.pinnedData[0].json.value).toBe('keep-me');
    expect(exportedSet.pinnedData[0].json.nested.note).toBe('keep-note');

    const n8n = exportN8nJson(workflow);
    expect(n8n).not.toContain('PIN_SECRET_TOKEN');
    expect(n8n).not.toContain('PIN_SECRET_PASSWORD');
    expect(n8n).not.toContain('PIN_SECRET_KEY');
    expect(JSON.parse(n8n).pinData.Mocked[0].json.value).toBe('keep-me');

    const imported = importWorkflowJson(terressamation);
    const importedSet = imported.workflow.nodes?.find((node) => node.name === 'Mocked');
    expect(importedSet?.pinnedData?.[0].json).toMatchObject({ value: 'keep-me', nested: { note: 'keep-note' } });
  });

  it('Terressamation export and import keep pinned data with fresh node ids', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const set = makeNode('core.set', 'Mocked', {}, { pinnedData: pinned({ answer: 7 }) });
    const workflow = makeWorkflow('Roundtrip pin', [trigger, set], [link(trigger, set)]);
    const imported = importWorkflowJson(exportTerressamationJson(workflow));
    const importedSet = imported.workflow.nodes?.find((node) => node.name === 'Mocked');
    expect(importedSet?.pinnedData).toEqual([{ json: { answer: 7 } }]);
    expect(importedSet?.id).not.toBe(set.id);
  });
});

describe('pin data UI wiring', () => {
  it('Run panel has pin/unpin controls, a pinned banner, and pinned step notes', async () => {
    const panel = fs.readFileSync(path.join(process.cwd(), 'src/builder/RunPanel.tsx'), 'utf8');
    expect(panel).toContain('Pin output');
    expect(panel).toContain('Unpin');
    expect(panel).toContain('pin-banner');
    expect(panel).toContain('use pinned test data');
    expect(panel).toContain('Live webhooks, forms, chats, and schedules ignore it.');
    expect(panel).toContain('Used pinned data; this node did not run.');
    expect(panel).toContain('onPinNode');
    expect(panel).toContain('step.pinned');
    expect(panel).not.toContain('dangerouslySetInnerHTML');

    const builder = fs.readFileSync(path.join(process.cwd(), 'src/builder/Builder.tsx'), 'utf8');
    expect(builder).toContain('handlePinNode');
    expect(builder).toContain('validatePinnedData');
    expect(builder).toContain('onPinNode={handlePinNode}');
    expect(builder).toContain('Manual tests use it; live runs ignore it.');

    const types = fs.readFileSync(path.join(process.cwd(), 'src/builder/types.ts'), 'utf8');
    expect(types).toContain('onPinNode?: (nodeId: string, items: Item[] | null) => void;');

    const css = fs.readFileSync(path.join(process.cwd(), 'src/styles/pin-data.css'), 'utf8');
    expect(css).toContain('.pin-banner');
    expect(css).toContain('.pin-btn');
    expect(css).toContain('focus-visible');
    expect(css).toContain('prefers-reduced-motion');
  });
});

describe('pin data isolation across sub-workflows and API v1', () => {
  it('a live parent sub-workflow run ignores pinned child data while a manual parent uses it', async () => {
    const childTrigger = makeNode('trigger.manual', 'Child start');
    const childSet = makeNode(
      'core.set',
      'Child value',
      { fields: [{ name: 'value', value: 'live' }], includeOtherFields: false },
      { pinnedData: pinned({ value: 'pinned' }) },
    );
    const child = makeWorkflow('Pinned child', [childTrigger, childSet], [link(childTrigger, childSet)]);

    const parentTrigger = makeNode('trigger.webhook', 'Parent hook', { path: 'pin-parent', method: 'POST', auth: 'none' });
    const sub = makeNode('core.subworkflow', 'Call child', { workflow: child.name, waitForResult: true });
    const parent = makeWorkflow('Live parent', [parentTrigger, sub], [link(parentTrigger, sub)]);
    const resolveWorkflow = (key: string) => (key === child.name || key === child.id ? child : undefined);

    const live = await runWorkflow(parent, {
      mode: 'webhook',
      triggerData: { body: {}, query: {}, headers: {}, method: 'POST' },
      resolveWorkflow,
    });
    expect(live.status).toBe('success');
    expect(live.output).toEqual([{ json: { value: 'live' } }]);

    const manual = await runWorkflow(parent, { mode: 'manual', triggerData: {}, resolveWorkflow });
    expect(manual.status).toBe('success');
    expect(manual.output).toEqual([{ json: { value: 'pinned' } }]);
  });

  it('server and browser API v1 runs ignore pinned data while studio manual runs use it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-pin-api-'));
    try {
      const store = new Store(dir);
      const trigger = makeNode('trigger.manual', 'Start');
      const set = makeNode(
        'core.set',
        'Mocked',
        { fields: [{ name: 'value', value: 'live' }], includeOtherFields: false },
        { pinnedData: pinned({ value: 'pinned' }) },
      );
      const workflow = store.createWorkflow({
        name: 'API pin isolation',
        nodes: [trigger, set],
        edges: [link(trigger, set)],
        settings: { errorMode: 'stop' },
      });
      const app: Express = createApp(store, { accessKey: 'studio-api-pin-key-123' });
      const auth = { Authorization: 'Bearer studio-api-pin-key-123' };
      const createdKey = await request(app)
        .post('/api/api-keys')
        .set(auth)
        .send({ name: 'Pin runner', scopes: ['read', 'run', 'write'] });
      expect(createdKey.status).toBe(201);
      const apiAuth = { Authorization: `Bearer ${createdKey.body.key as string}` };

      const v1Run = await request(app).post(`/api/v1/workflows/${workflow.id}/run`).set(apiAuth).send({});
      expect(v1Run.status).toBe(200);
      expect(v1Run.body.execution.status).toBe('success');
      expect(v1Run.body.execution.output).toEqual([{ json: { value: 'live' } }]);
      expect(v1Run.body.execution.steps.find((step: { nodeId: string }) => step.nodeId === set.id)?.pinned).toBeUndefined();

      const manual = await request(app).post(`/api/workflows/${workflow.id}/run`).set(auth).send({});
      expect(manual.status).toBe(200);
      expect(manual.body.execution.output).toEqual([{ json: { value: 'pinned' } }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    const trigger = makeNode('trigger.manual', 'Start');
    const set = makeNode(
      'core.set',
      'Mocked',
      { fields: [{ name: 'value', value: 'live' }], includeOtherFields: false },
      { pinnedData: pinned({ value: 'pinned' }) },
    );
    const created = (await backend.request('POST', '/api/workflows', {
      name: 'Local API pin isolation',
      workflow: { nodes: [trigger, set], edges: [link(trigger, set)] },
    })) as { workflow: Workflow };
    const key = (await backend.request('POST', '/api/api-keys', {
      name: 'Local pin runner',
      scopes: ['read', 'run', 'write'],
    })) as { key: string };
    const v1 = (await backend.request(
      'POST',
      `/api/v1/workflows/${created.workflow.id}/run`,
      {},
      { headers: { Authorization: `Bearer ${key.key}` } },
    )) as { execution: { status: string; output: unknown; steps: { nodeId: string; pinned?: boolean }[] } };
    expect(v1.execution.status).toBe('success');
    expect(v1.execution.output).toEqual([{ json: { value: 'live' } }]);
    expect(v1.execution.steps.find((step) => step.nodeId === set.id)?.pinned).toBeUndefined();
    const manual = (await backend.request('POST', `/api/workflows/${created.workflow.id}/run`, {})) as {
      execution: { output: unknown };
    };
    expect(manual.execution.output).toEqual([{ json: { value: 'pinned' } }]);
  });
});
