import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import {
  diffWorkflows,
  restoreDetail,
  restoreField,
  restoreNodeMeta,
  restoreStep,
  workflowSavePatch,
} from '../src/lib/workflowDiff';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';

function makeNode(
  id: string,
  overrides: Partial<WorkflowNode> = {},
): WorkflowNode {
  return {
    id,
    type: 'core.set',
    name: id,
    position: { x: 0, y: 0 },
    config: {},
    ...overrides,
  };
}

function makeWorkflow(overrides: Partial<Workflow> = {}): Workflow {
  return {
    id: 'wf_test',
    name: 'Test workflow',
    description: 'A test',
    active: false,
    tags: [],
    nodes: [],
    edges: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeEdge(id: string, source: string, target: string, extra: Partial<WorkflowEdge> = {}): WorkflowEdge {
  return { id, source, sourceHandle: 'main', target, targetHandle: 'main', ...extra };
}

describe('selective version restore helpers', () => {
  it('restores one config field, removes fields missing from the version, and clones values', () => {
    const version = makeWorkflow({
      nodes: [
        makeNode('a', {
          config: { text: 'old', extra: { nested: [1, 2] }, same: true },
        }),
      ],
    });
    const current = makeWorkflow({
      nodes: [
        makeNode('a', {
          config: { text: 'new', removed: 'gone', same: true },
        }),
      ],
    });

    const restoredText = restoreField(current, version, 'a', 'text');
    expect(restoredText.nodes[0].config).toEqual({
      text: 'old',
      removed: 'gone',
      same: true,
    });
    // The inputs are not mutated.
    expect(current.nodes[0].config.text).toBe('new');
    expect(version.nodes[0].config.text).toBe('old');

    const restoredExtra = restoreField(current, version, 'a', 'extra');
    expect(restoredExtra.nodes[0].config.extra).toEqual({ nested: [1, 2] });
    (restoredExtra.nodes[0].config.extra as { nested: number[] }).nested.push(3);
    expect((version.nodes[0].config.extra as { nested: number[] }).nested).toEqual([1, 2]);

    const restoredRemoved = restoreField(current, version, 'a', 'removed');
    expect('removed' in restoredRemoved.nodes[0].config).toBe(false);

    expect(restoreField(current, version, 'missing', 'text')).toBe(current);
    expect(restoreField(current, version, 'a', '__proto__')).toBe(current);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('restores step metadata and individual node settings without moving the step', () => {
    const customDef = {
      name: 'Custom',
      fields: [],
      method: 'GET',
      url: 'https://example.com',
      headers: [],
      query: [],
      bodyType: 'none',
      body: '',
      auth: 'none',
    } as unknown as WorkflowNode['customDef'];
    const version = makeWorkflow({
      nodes: [
        makeNode('a', {
          name: 'Old name',
          type: 'core.http',
          notes: 'old note',
          disabled: true,
          position: { x: 5, y: 5 },
          settings: { retryOnFail: true, maxTries: 2, onError: 'stop' },
          customDef,
        }),
      ],
    });
    const current = makeWorkflow({
      nodes: [
        makeNode('a', {
          name: 'New name',
          type: 'core.set',
          notes: 'new note',
          position: { x: 50, y: 60 },
          settings: { retryOnFail: false, maxTries: 5, retryWaitMs: 100 },
        }),
      ],
    });

    const name = restoreNodeMeta(current, version, 'a', 'name');
    expect(name.nodes[0]).toMatchObject({
      name: 'Old name',
      position: { x: 50, y: 60 },
      notes: 'new note',
    });
    expect(restoreNodeMeta(current, version, 'a', 'type').nodes[0].type).toBe('core.http');
    expect(restoreNodeMeta(current, version, 'a', 'notes').nodes[0].notes).toBe('old note');
    expect(restoreNodeMeta(current, version, 'a', 'disabled').nodes[0].disabled).toBe(true);
    expect(restoreNodeMeta(current, version, 'a', 'customDef').nodes[0].customDef).toEqual(customDef);

    const maxTries = restoreNodeMeta(current, version, 'a', 'settings.maxTries').nodes[0];
    expect(maxTries.settings).toEqual({ retryOnFail: false, maxTries: 2, retryWaitMs: 100 });

    const wholeSettings = restoreNodeMeta(current, version, 'a', 'settings').nodes[0];
    expect(wholeSettings.settings).toEqual({ retryOnFail: true, maxTries: 2, onError: 'stop' });

    const cleared = restoreNodeMeta(current, version, 'a', 'settings.retryWaitMs').nodes[0];
    expect(cleared.settings).toEqual({ retryOnFail: false, maxTries: 5 });
    expect(current.nodes[0].name).toBe('New name');
    expect(restoreNodeMeta(current, version, 'a', 'unknown')).toBe(current);
    expect(restoreNodeMeta(current, version, 'missing', 'name')).toBe(current);

    const emptyVersion = makeWorkflow({ nodes: [makeNode('a')] });
    const withoutOptional = restoreNodeMeta(current, emptyVersion, 'a', 'notes').nodes[0];
    expect(withoutOptional.notes).toBeUndefined();
    expect(restoreNodeMeta(current, emptyVersion, 'a', 'disabled').nodes[0].disabled).toBeUndefined();
    expect(restoreNodeMeta(current, emptyVersion, 'a', 'settings').nodes[0].settings).toBeUndefined();
  });

  it('restores workflow details and settings, including clearing removed settings', () => {
    const version = makeWorkflow({
      name: 'Old name',
      description: 'Old description',
      active: false,
      tags: ['old', 'tag'],
      settings: {
        timezone: 'UTC',
        errorMode: 'stop',
        errorWorkflowId: 'wf_old',
        timeoutMs: 30000,
      },
    });
    const current = makeWorkflow({
      name: 'New name',
      description: 'New description',
      active: true,
      tags: ['new'],
      settings: {
        timezone: 'Europe/Berlin',
        errorMode: 'continue',
        errorWorkflowId: 'wf_new',
        timeoutMs: 60000,
      },
    });

    expect(restoreDetail(current, version, 'name').name).toBe('Old name');
    expect(restoreDetail(current, version, 'description').description).toBe('Old description');
    expect(restoreDetail(current, version, 'active').active).toBe(false);
    const tags = restoreDetail(current, version, 'tags');
    expect(tags.tags).toEqual(['old', 'tag']);
    tags.tags.push('extra');
    expect(version.tags).toEqual(['old', 'tag']);
    expect(restoreDetail(current, version, 'settings.timezone').settings.timezone).toBe('UTC');
    expect(restoreDetail(current, version, 'settings.errorMode').settings.errorMode).toBe('stop');
    expect(restoreDetail(current, version, 'settings.errorWorkflowId').settings.errorWorkflowId).toBe('wf_old');
    expect(restoreDetail(current, version, 'settings.timeoutMs').settings.timeoutMs).toBe(30000);
    expect(current.name).toBe('New name');
    expect(restoreDetail(current, version, 'unknown')).toBe(current);

    const bareVersion = makeWorkflow({ settings: {} });
    const cleared = restoreDetail(current, bareVersion, 'settings.timezone');
    expect(cleared.settings.timezone).toBeUndefined();
    expect(cleared.settings.errorMode).toBe('continue');
    expect(cleared.settings.errorWorkflowId).toBe('wf_new');
    expect(cleared.settings.timeoutMs).toBe(60000);
    expect(restoreDetail(current, bareVersion, 'settings.timeoutMs').settings.timeoutMs).toBeUndefined();
    expect(restoreDetail(current, bareVersion, 'settings.errorMode').settings.errorMode).toBeUndefined();
  });

  it('builds a save patch that clears absent settings and preserves present ones', () => {
    const bare = makeWorkflow({
      name: 'Bare',
      description: '',
      tags: ['a'],
      active: true,
      nodes: [makeNode('a', { config: { x: '1' } })],
      edges: [makeEdge('e1', 'a', 'a')],
      settings: {},
    });
    const patch = workflowSavePatch(bare);
    expect(patch).toMatchObject({
      name: 'Bare',
      description: '',
      active: true,
      tags: ['a'],
      settings: { errorMode: 'stop', timezone: '', errorWorkflowId: '', timeoutMs: 0 },
      nodes: [{ id: 'a', config: { x: '1' } }],
      edges: [{ id: 'e1', source: 'a', target: 'a' }],
    });
    (patch.tags as string[]).push('b');
    expect(bare.tags).toEqual(['a']);

    const full = makeWorkflow({
      settings: {
        timezone: 'UTC',
        errorMode: 'continue',
        errorWorkflowId: 'wf_err',
        timeoutMs: 45000,
      },
    });
    expect(workflowSavePatch(full).settings).toEqual({
      errorMode: 'continue',
      timezone: 'UTC',
      errorWorkflowId: 'wf_err',
      timeoutMs: 45000,
    });
    expect(workflowSavePatch(makeWorkflow({ settings: { timeoutMs: 500 } })).settings?.timeoutMs).toBe(0);
  });

  it('restores changed, removed, and added steps with links handled safely', () => {
    const oldChanged = makeNode('a', {
      name: 'Old step',
      config: { text: 'old' },
      notes: 'note',
      settings: { retryOnFail: true, maxTries: 2 },
      position: { x: 10, y: 10 },
    });
    const currentChanged = makeNode('a', {
      name: 'New step',
      config: { text: 'new' },
      position: { x: 200, y: 240 },
    });
    const version = makeWorkflow({
      nodes: [
        oldChanged,
        makeNode('hook', { type: 'trigger.manual', name: 'Start' }),
        makeNode('removed', { name: 'Removed step', position: { x: 30, y: 40 } }),
        makeNode('mark', { name: 'Mark' }),
        makeNode('ghost', { name: 'Ghost' }),
      ],
      edges: [
        makeEdge('r1', 'hook', 'removed'),
        makeEdge('r2', 'removed', 'mark'),
        makeEdge('r3', 'removed', 'ghost'),
      ],
    });
    const current = makeWorkflow({
      nodes: [
        currentChanged,
        makeNode('hook', { type: 'trigger.manual', name: 'Start' }),
        makeNode('mark', { name: 'Mark' }),
        makeNode('added', { name: 'Added step' }),
      ],
      edges: [
        makeEdge('hook-a', 'hook', 'a'),
        makeEdge('a-mark', 'a', 'mark'),
        makeEdge('hook-removed-dangling', 'hook', 'removed'),
        makeEdge('added-in', 'mark', 'added'),
      ],
    });

    const changed = restoreStep(current, version, 'a');
    expect(changed.nodes[0]).toMatchObject({
      id: 'a',
      name: 'Old step',
      config: { text: 'old' },
      notes: 'note',
      settings: { retryOnFail: true, maxTries: 2 },
      position: { x: 200, y: 240 },
    });
    expect(current.nodes[0].name).toBe('New step');

    const addedBack = restoreStep(current, version, 'removed');
    const restoredNode = addedBack.nodes.find((node) => node.id === 'removed');
    expect(restoredNode).toMatchObject({ name: 'Removed step', position: { x: 30, y: 40 } });
    expect(addedBack.nodes.some((node) => node.id === 'ghost')).toBe(false);
    const restoredEdges = addedBack.edges.filter((edge) => edge.source === 'removed' || edge.target === 'removed');
    // hook -> removed already existed as a dangling edge, so it is not duplicated.
    expect(restoredEdges.map((edge) => [edge.source, edge.target])).toEqual([
      ['hook', 'removed'],
      ['removed', 'mark'],
    ]);
    expect(restoredEdges.some((edge) => edge.target === 'ghost')).toBe(false);

    const removedAdded = restoreStep(current, version, 'added');
    expect(removedAdded.nodes.some((node) => node.id === 'added')).toBe(false);
    expect(removedAdded.edges.some((edge) => edge.target === 'added')).toBe(false);
    expect(removedAdded.edges.some((edge) => edge.id === 'hook-a')).toBe(true);

    expect(restoreStep(current, version, 'missing')).toBe(current);
    expect(current.nodes.some((node) => node.id === 'removed')).toBe(false);
  });

  it('avoids edge id collisions when restoring a removed step', () => {
    const version = makeWorkflow({
      nodes: [makeNode('a'), makeNode('b'), makeNode('removed')],
      edges: [makeEdge('e1', 'a', 'removed')],
    });
    const current = makeWorkflow({
      nodes: [makeNode('a'), makeNode('b')],
      edges: [makeEdge('e1', 'a', 'b')],
    });
    const restored = restoreStep(current, version, 'removed');
    const restoredEdge = restored.edges.find((edge) => edge.target === 'removed');
    expect(restoredEdge?.source).toBe('a');
    expect(restoredEdge?.id).not.toBe('e1');
    expect(restored.edges.find((edge) => edge.id === 'e1')?.target).toBe('b');
  });

  it('keeps secret values hidden in diffs while selective restore returns the saved value', () => {
    const version = makeWorkflow({
      nodes: [makeNode('a', { config: { apiKey: 'REAL_OLD_SECRET', text: 'old' } })],
    });
    const current = makeWorkflow({
      nodes: [makeNode('a', { config: { apiKey: 'REAL_NEW_SECRET', text: 'new' } })],
    });
    const before = diffWorkflows(version, current);
    expect(before.changedNodes[0].fieldChanges.find((change) => change.key === 'apiKey')).toMatchObject({
      before: '(hidden)',
      after: '(hidden)',
      hidden: true,
    });
    expect(JSON.stringify(before)).not.toContain('REAL_OLD_SECRET');
    expect(JSON.stringify(before)).not.toContain('REAL_NEW_SECRET');

    const restored = restoreField(current, version, 'a', 'apiKey');
    expect(restored.nodes[0].config.apiKey).toBe('REAL_OLD_SECRET');
    const afterRestore = diffWorkflows(version, restored);
    expect(afterRestore.changedNodes[0].fieldChanges.map((change) => change.key)).toEqual(['text']);

    const restoredText = restoreField(restored, version, 'a', 'text');
    expect(diffWorkflows(version, restoredText).changedNodes).toEqual([]);
  });
});

describe('selective restore saves through both editions', () => {
  it('saves selective changes and clears removed settings on the server', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-partial-restore-'));
    try {
      const app = createApp(new Store(dir), { accessKey: 'studio-restore-key' });
      const auth = { Authorization: 'Bearer studio-restore-key' };
      const hook = makeNode('hook', { type: 'trigger.manual', name: 'Start' });
      const step = makeNode('step', { name: 'Step', config: { text: 'new' } });
      const created = await request(app)
        .post('/api/workflows')
        .set(auth)
        .send({
          name: 'Restore flow',
          workflow: {
            nodes: [hook, step],
            edges: [makeEdge('e1', 'hook', 'step')],
            settings: {
              timezone: 'Europe/Berlin',
              errorMode: 'continue',
              errorWorkflowId: 'wf_other',
              timeoutMs: 30000,
            },
          },
        });
      expect(created.status).toBe(201);
      const id = created.body.workflow.id as string;

      const version = makeWorkflow({
        nodes: [hook, makeNode('step', { name: 'Old step', config: { text: 'old' } })],
        edges: [makeEdge('e1', 'hook', 'step')],
        settings: {},
      });
      let next = restoreStep(created.body.workflow as Workflow, version, 'step');
      next = restoreDetail(next, version, 'settings.timezone');
      next = restoreDetail(next, version, 'settings.errorMode');
      next = restoreDetail(next, version, 'settings.errorWorkflowId');
      next = restoreDetail(next, version, 'settings.timeoutMs');

      const saved = await request(app).put(`/api/workflows/${id}`).set(auth).send(workflowSavePatch(next));
      expect(saved.status).toBe(200);
      expect(saved.body.workflow.nodes.find((node: WorkflowNode) => node.id === 'step')).toMatchObject({
        name: 'Old step',
        config: { text: 'old' },
      });
      expect(saved.body.workflow.settings).toEqual({ errorMode: 'stop' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('saves selective changes with the same clearing behavior in the browser edition', async () => {
    const backend = new BrowserBackend(memoryStorage());
    const hook = makeNode('hook', { type: 'trigger.manual', name: 'Start' });
    const step = makeNode('step', { name: 'Step', config: { text: 'new' } });
    const created = (await backend.request('POST', '/api/workflows', {
      name: 'Browser restore flow',
      workflow: {
        nodes: [hook, step],
        edges: [makeEdge('e1', 'hook', 'step')],
        settings: {
          timezone: 'Europe/Berlin',
          errorMode: 'continue',
          errorWorkflowId: 'wf_other',
          timeoutMs: 30000,
        },
      },
    })) as { workflow: Workflow };

    const version = makeWorkflow({
      nodes: [hook, makeNode('step', { name: 'Old step', config: { text: 'old' } })],
      edges: [makeEdge('e1', 'hook', 'step')],
      settings: {},
    });
    let next = restoreStep(created.workflow, version, 'step');
    next = restoreField(next, version, 'step', 'text');
    next = restoreDetail(next, version, 'settings.timezone');
    next = restoreDetail(next, version, 'settings.errorWorkflowId');
    next = restoreDetail(next, version, 'settings.timeoutMs');
    next = restoreDetail(next, version, 'settings.errorMode');

    const saved = (await backend.request(
      'PUT',
      `/api/workflows/${created.workflow.id}`,
      workflowSavePatch(next),
    )) as { workflow: Workflow };
    expect(saved.workflow.nodes.find((node) => node.id === 'step')).toMatchObject({
      name: 'Old step',
      config: { text: 'old' },
    });
    expect(saved.workflow.settings).toEqual({ errorMode: 'stop' });
  });
});

describe('selective restore UI wiring', () => {
  it('renders per-item restore controls with confirmation and error handling', () => {
    const modal = fs.readFileSync(path.resolve('src/builder/VersionDiffModal.tsx'), 'utf8');
    expect(modal).toContain('restoreDetail');
    expect(modal).toContain('restoreField');
    expect(modal).toContain('restoreNodeMeta');
    expect(modal).toContain('restoreStep');
    expect(modal).toContain('vd-restore-btn');
    expect(modal).toContain('Restore step');
    expect(modal).toContain('Remove step');
    expect(modal).toContain('Restore this version');
    expect(modal).toContain('Restore this version?');
    expect(modal).toContain('pendingSelection');
    expect(modal).toContain('applyError');
    expect(modal).toContain('applying');
    expect(modal).toContain('onApplySelection');
    expect(modal).toContain('Only this field changes');
    expect(modal).toContain('The value stays hidden on screen');
    expect(modal).toContain('restoreAriaLabel={`Restore field');
    expect(modal).toContain('aria-label={`Remove step');
    // Values shown in the diff still go through the redacting formatter only.
    expect(modal).toContain('formatDiffValue(change.before, change.hidden)');
    expect(modal).toContain('formatDiffValue(change.after, change.hidden)');
  });

  it('saves selective changes through the top bar and keeps whole-version restore', () => {
    const topbar = fs.readFileSync(path.resolve('src/builder/BuilderTopbar.tsx'), 'utf8');
    expect(topbar).toContain("workflowSavePatch } from '../lib/workflowDiff'");
    expect(topbar).toContain('api.saveWorkflow(workflow.id, workflowSavePatch(nextWorkflow))');
    expect(topbar).toContain('onApplySelection={applyFromDiff}');
    expect(topbar).toContain('onRestore={restoreFromDiff}');
    expect(topbar).toContain('applying={diffApplying}');
    expect(topbar).toContain('applyError={diffApplyError}');
    expect(topbar).toContain('await onRestored()');
    expect(topbar).toContain('toast(`${label} from “${diffVersion.name}”.`,');
    expect(topbar).toContain('setDiffApplyError(errorMessage(err))');
    expect(topbar).toContain('diffApplying');
    expect(topbar).toContain('onBeforeNavigate()');
  });
});
