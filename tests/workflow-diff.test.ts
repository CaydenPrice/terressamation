import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend, BrowserRequestError } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { diffWorkflows, formatDiffValue } from '../src/lib/workflowDiff';
import type { Workflow, WorkflowNode } from '../shared/types';

const STUDIO_KEY = 'studio-test-key-version-diff-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };

function node(
  id: string,
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  return { id, type, name, position: { x: 0, y: 0 }, config, ...extra };
}

function flow(overrides: Partial<Workflow> = {}): Workflow {
  return {
    id: 'wf_diff',
    name: 'Diff flow',
    description: '',
    active: false,
    tags: [],
    settings: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes: [node('a', 'trigger.manual', 'Start')],
    edges: [],
    ...overrides,
  };
}

describe('diffWorkflows', () => {
  it('reports no changes for identical workflows and ignores node positions', () => {
    const before = flow({
      nodes: [node('a', 'trigger.manual', 'Start'), node('b', 'core.set', 'Set', { value: 'x' })],
      edges: [{ id: 'e1', source: 'a', target: 'b' }],
    });
    const after = flow({
      nodes: [
        { ...node('a', 'trigger.manual', 'Start'), position: { x: 300, y: 120 } },
        { ...node('b', 'core.set', 'Set', { value: 'x' }), position: { x: 700, y: 400 } },
      ],
      edges: [{ id: 'e2', source: 'a', target: 'b' }],
    });
    const diff = diffWorkflows(before, after);
    expect(diff.hasChanges).toBe(false);
    expect(diff.counts).toEqual({
      addedNodes: 0,
      removedNodes: 0,
      changedNodes: 0,
      addedEdges: 0,
      removedEdges: 0,
      changedFields: 0,
    });
    expect(diff.metadata).toEqual([]);
  });

  it('reports metadata and settings changes', () => {
    const diff = diffWorkflows(
      flow({ settings: { timezone: 'UTC', errorMode: 'stop' } }),
      flow({
        name: 'Renamed flow',
        description: 'New description',
        active: true,
        tags: ['sales', 'vip'],
        settings: { timezone: 'Europe/Berlin', errorMode: 'continue', errorWorkflowId: 'wf_err' },
      }),
    );
    const byKey = new Map(diff.metadata.map((change) => [change.key, change]));
    expect(diff.hasChanges).toBe(true);
    expect(byKey.get('name')).toMatchObject({ label: 'Workflow name', before: 'Diff flow', after: 'Renamed flow' });
    expect(byKey.get('description')).toMatchObject({ before: '', after: 'New description' });
    expect(byKey.get('active')).toMatchObject({ label: 'Status', before: false, after: true });
    expect(byKey.get('tags')?.after).toEqual(['sales', 'vip']);
    expect(byKey.get('settings.timezone')).toMatchObject({ label: 'Timezone', before: 'UTC', after: 'Europe/Berlin' });
    expect(byKey.get('settings.errorMode')).toMatchObject({ label: 'On error', before: 'stop', after: 'continue' });
    expect(byKey.get('settings.errorWorkflowId')).toMatchObject({ before: undefined, after: 'wf_err' });
    expect(diff.counts.changedFields).toBe(diff.metadata.length);
  });

  it('treats an empty timezone and a missing timezone as the same', () => {
    const diff = diffWorkflows(flow({ settings: { timezone: '' } }), flow({ settings: {} }));
    expect(diff.hasChanges).toBe(false);
  });

  it('reports added, removed, renamed, disabled, and edited steps', () => {
    const before = flow({
      nodes: [
        node('a', 'trigger.manual', 'Start'),
        node('b', 'core.set', 'Format reply', { field: 'reply', text: 'Hello', apiKey: 'OLD_SECRET' }),
        node('c', 'core.http', 'Old step', { url: 'https://example.com' }),
      ],
      edges: [{ id: 'e1', source: 'a', target: 'b' }],
    });
    const after = flow({
      nodes: [
        node('a', 'trigger.manual', 'Begin'),
        node('b', 'core.set', 'Format reply', { field: 'reply', text: 'Hi there', apiKey: 'NEW_SECRET' }, { disabled: true }),
        node('d', 'core.set', 'New step', { text: 'extra' }),
      ],
      edges: [{ id: 'e1', source: 'a', target: 'b' }],
    });
    const diff = diffWorkflows(before, after);
    expect(diff.addedNodes.map((entry) => entry.name)).toEqual(['New step']);
    expect(diff.removedNodes.map((entry) => entry.name)).toEqual(['Old step']);
    expect(diff.addedNodes[0].typeLabel).toBeTruthy();

    const start = diff.changedNodes.find((entry) => entry.id === 'a');
    expect(start?.renamed).toBe(true);
    expect(start?.previousName).toBe('Start');
    expect(start?.metaChanges).toEqual([
      { key: 'name', label: 'Step name', before: 'Start', after: 'Begin' },
    ]);

    const format = diff.changedNodes.find((entry) => entry.id === 'b');
    expect(format?.fieldChanges.map((entry) => entry.key)).toEqual(['text', 'apiKey']);
    const text = format?.fieldChanges.find((entry) => entry.key === 'text');
    expect(text).toMatchObject({ before: 'Hello', after: 'Hi there', hidden: false });
    const secret = format?.fieldChanges.find((entry) => entry.key === 'apiKey');
    expect(secret).toMatchObject({ before: '(hidden)', after: '(hidden)', hidden: true });
    expect(format?.metaChanges).toContainEqual({
      key: 'disabled',
      label: 'Disabled',
      before: false,
      after: true,
    });
    expect(diff.counts).toMatchObject({ addedNodes: 1, removedNodes: 1, changedNodes: 2 });
    expect(diff.counts.changedFields).toBe(
      diff.metadata.length +
        diff.changedNodes.reduce((total, entry) => total + entry.fieldChanges.length + entry.metaChanges.length, 0),
    );
  });

  it('hides secret-looking values for several key names', () => {
    const before = flow({
      nodes: [
        node('a', 'core.http', 'Call', {
          password: 'p1',
          token: 't1',
          authorization: 'Bearer one',
          privateKey: 'k1',
          credentialId: 'cred_1',
          url: 'https://example.com/1',
        }),
      ],
    });
    const after = flow({
      nodes: [
        node('a', 'core.http', 'Call', {
          password: 'p2',
          token: 't2',
          authorization: 'Bearer two',
          privateKey: 'k2',
          credentialId: 'cred_2',
          url: 'https://example.com/2',
        }),
      ],
    });
    const changes = diffWorkflows(before, after).changedNodes[0].fieldChanges;
    for (const key of ['password', 'token', 'authorization', 'privateKey', 'credentialId']) {
      expect(changes.find((entry) => entry.key === key)?.hidden, key).toBe(true);
    }
    expect(changes.find((entry) => entry.key === 'url')?.hidden).toBe(false);
  });

  it('reports node retry settings changes', () => {
    const before = flow({
      nodes: [node('a', 'core.http', 'Call', { url: 'https://example.com' }, { settings: { retryOnFail: true, maxTries: 2 } })],
    });
    const after = flow({
      nodes: [
        node(
          'a',
          'core.http',
          'Call',
          { url: 'https://example.com' },
          { settings: { retryOnFail: false, maxTries: 3, retryWaitMs: 500 } },
        ),
      ],
    });
    const changes = diffWorkflows(before, after).changedNodes[0].metaChanges;
    expect(changes.map((entry) => entry.key)).toEqual([
      'settings.maxTries',
      'settings.retryOnFail',
      'settings.retryWaitMs',
    ]);
    expect(changes.find((entry) => entry.key === 'settings.retryOnFail')?.label).toBe('Retry on fail');
  });

  it('compares connections by endpoints and handles, not edge ids', () => {
    const nodesBefore = [
      node('a', 'trigger.webhook', 'Hook'),
      node('b', 'core.set', 'Set'),
      node('c', 'core.http', 'Call'),
    ];
    const before = flow({
      nodes: nodesBefore,
      edges: [
        { id: 'e-old', source: 'a', target: 'b' },
        { id: 'e-keep', source: 'b', target: 'c', sourceHandle: 'true' },
      ],
    });
    const after = flow({
      nodes: nodesBefore,
      edges: [
        { id: 'e-new', source: 'a', target: 'b' },
        { id: 'e-extra', source: 'a', target: 'c' },
      ],
    });
    const diff = diffWorkflows(before, after);
    expect(diff.addedEdges).toHaveLength(1);
    expect(diff.addedEdges[0]).toMatchObject({ source: 'a', target: 'c', label: 'Hook → Call' });
    expect(diff.removedEdges).toHaveLength(1);
    expect(diff.removedEdges[0]).toMatchObject({ source: 'b', target: 'c', label: 'Set → Call (true)' });
    expect(diff.hasChanges).toBe(true);
  });

  it('keeps duplicate connections balanced', () => {
    const nodes = [node('a', 'trigger.manual', 'Start'), node('b', 'core.set', 'Set')];
    const before = flow({ nodes, edges: [{ id: 'e1', source: 'a', target: 'b' }] });
    const after = flow({
      nodes,
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'a', target: 'b' },
      ],
    });
    expect(diffWorkflows(before, after).addedEdges).toHaveLength(1);
    expect(diffWorkflows(after, before).removedEdges).toHaveLength(1);
  });

  it('handles sparse or partial workflow inputs', () => {
    const diff = diffWorkflows({}, { name: 'Only a name' });
    expect(diff.hasChanges).toBe(true);
    expect(diff.metadata.map((entry) => entry.key)).toEqual(['name']);
    expect(diff.counts).toMatchObject({ addedNodes: 0, removedNodes: 0, changedNodes: 0 });
  });
});

describe('formatDiffValue', () => {
  it('masks hidden values and labels empty values', () => {
    expect(formatDiffValue('top-secret', true)).toBe('(hidden)');
    expect(formatDiffValue(undefined)).toBe('(not set)');
    expect(formatDiffValue(null)).toBe('(not set)');
    expect(formatDiffValue('')).toBe('(not set)');
  });

  it('formats strings, primitives, objects, and long values', () => {
    expect(formatDiffValue('hello')).toBe('"hello"');
    expect(formatDiffValue('line\n"quote"')).toBe('"line\\n\\"quote\\""');
    expect(formatDiffValue(42)).toBe('42');
    expect(formatDiffValue(false)).toBe('false');
    expect(formatDiffValue({ a: 1, b: [true] })).toBe('{"a":1,"b":[true]}');
    const long = 'x'.repeat(200);
    const formatted = formatDiffValue(long);
    expect(formatted.endsWith('…')).toBe(true);
    expect(formatted.length).toBe(120);
  });
});

describe('version API', () => {
  let dir: string;
  let store: Store;
  let app: Express;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-version-diff-'));
    store = new Store(dir);
    app = createApp(store, { accessKey: STUDIO_KEY });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('returns a saved version by id on the server edition', async () => {
    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({ name: 'First name', workflow: { nodes: [node('a', 'trigger.manual', 'Start')], edges: [] } });
    expect(created.status).toBe(201);
    const id = created.body.workflow.id as string;

    const updated = await request(app)
      .put(`/api/workflows/${id}`)
      .set(AUTH)
      .send({ name: 'Second name' });
    expect(updated.status).toBe(200);

    const list = await request(app).get(`/api/workflows/${id}/versions`).set(AUTH);
    expect(list.status).toBe(200);
    expect(list.body.versions).toHaveLength(1);
    const versionId = list.body.versions[0].id as string;

    const detail = await request(app).get(`/api/workflows/${id}/versions/${versionId}`).set(AUTH);
    expect(detail.status).toBe(200);
    expect(detail.body.version.id).toBe(versionId);
    expect(detail.body.version.workflow.name).toBe('First name');
    expect(detail.body.version.workflow.nodes).toHaveLength(1);
    expect(detail.body.version.label).toBeTruthy();

    const missingVersion = await request(app).get(`/api/workflows/${id}/versions/ver_missing`).set(AUTH);
    expect(missingVersion.status).toBe(404);
    expect(missingVersion.body.error).toBe('Version not found.');

    const missingWorkflow = await request(app).get(`/api/workflows/wf_missing/versions/${versionId}`).set(AUTH);
    expect(missingWorkflow.status).toBe(404);
    expect(missingWorkflow.body.error).toBe('Workflow not found.');
  });

  it('requires studio auth for version content on the server edition', async () => {
    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({ name: 'Private', workflow: { nodes: [node('a', 'trigger.manual', 'Start')], edges: [] } });
    const id = created.body.workflow.id as string;
    await request(app).put(`/api/workflows/${id}`).set(AUTH).send({ name: 'Private 2' });
    const list = await request(app).get(`/api/workflows/${id}/versions`).set(AUTH);
    const versionId = list.body.versions[0].id as string;
    const res = await request(app).get(`/api/workflows/${id}/versions/${versionId}`);
    expect(res.status).toBe(401);
  });

  it('returns a saved version by id on the browser edition', async () => {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    const created = (await backend.request('POST', '/api/workflows', {
      name: 'Browser first',
      workflow: { nodes: [node('a', 'trigger.manual', 'Start')], edges: [] },
    })) as { workflow: Workflow };
    const id = created.workflow.id;

    await backend.request('PUT', `/api/workflows/${id}`, { name: 'Browser second' });
    const list = (await backend.request('GET', `/api/workflows/${id}/versions`)) as {
      versions: { id: string }[];
    };
    expect(list.versions).toHaveLength(1);
    const versionId = list.versions[0].id;

    const detail = (await backend.request('GET', `/api/workflows/${id}/versions/${versionId}`)) as {
      version: { id: string; workflow: Workflow };
    };
    expect(detail.version.id).toBe(versionId);
    expect(detail.version.workflow.name).toBe('Browser first');

    await expect(backend.request('GET', `/api/workflows/${id}/versions/ver_missing`)).rejects.toMatchObject({
      status: 404,
      message: 'Version not found.',
    });
    await expect(backend.request('GET', `/api/workflows/wf_missing/versions/${versionId}`)).rejects.toBeInstanceOf(
      BrowserRequestError,
    );
  });
});
