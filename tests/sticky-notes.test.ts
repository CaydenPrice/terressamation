import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { NODE_TYPES, createNode, getNodeType } from '../shared/catalog';
import { getNodeDoc } from '../shared/node-docs';
import { lintWorkflow } from '../shared/lint';
import { runWorkflow } from '../server/engine';
import {
  exportN8nJson,
  importWorkflowJson,
  toN8nWorkflow,
} from '../src/lib/n8n';

function wf(nodes: WorkflowNode[], edges: WorkflowEdge[] = []): Workflow {
  return {
    id: 'wf_sticky',
    name: 'Sticky test',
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

function edge(id: string, source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  return { id, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function note(config: Record<string, unknown> = {}): WorkflowNode {
  return createNode('core.note', { x: 80, y: 320 }, { id: 'note1', name: 'Release note', config });
}

describe('Sticky Note catalog and docs', () => {
  it('defines a core sticky note with text and color fields', () => {
    const def = getNodeType('core.note');
    expect(def).toMatchObject({
      type: 'core.note',
      label: 'Sticky Note',
      category: 'core',
      icon: 'NotebookPen',
    });
    expect(def?.trigger).toBeFalsy();
    expect(def?.fields.map((field) => field.key)).toEqual(['text', 'color']);
    expect(def?.defaults).toEqual({ text: '', color: 'yellow' });
    expect(NODE_TYPES.some((entry) => entry.type === 'core.note')).toBe(true);

    const doc = getNodeDoc('core.note');
    expect(doc?.name).toBe('Sticky Note');
    expect(doc?.fields?.map((field) => field.key)).toEqual(['text', 'color']);
    expect(doc?.outputs).toContain('do not run');
    const nodesDoc = fs.readFileSync(new URL('../docs/NODES.md', import.meta.url), 'utf8');
    const features = fs.readFileSync(new URL('../docs/FEATURES.md', import.meta.url), 'utf8');
    const usage = fs.readFileSync(new URL('../docs/USAGE.md', import.meta.url), 'utf8');
    expect(nodesDoc).toContain('### Sticky Note');
    expect(nodesDoc).toContain('`core.note`');
    expect(features).toMatch(/\| Sticky notes \/ canvas annotations \| S \|/);
    expect(usage).toContain('Sticky Note');
  });

  it('renders as a pastel note card with no handles', () => {
    const flow = fs.readFileSync(new URL('../src/builder/FlowNode.tsx', import.meta.url), 'utf8');
    const css = fs.readFileSync(new URL('../src/builder/builder.css', import.meta.url), 'utf8');
    expect(flow).toContain("if (node.type === 'core.note')");
    expect(flow).toContain('flow-note--${noteColor}');
    expect(flow).toContain('role="note"');
    expect(flow).toContain('Write a note in the Inspector.');
    // The note branch returns before the generic step card and its Handle elements.
    const start = flow.indexOf("if (node.type === 'core.note')");
    const genericCard = flow.indexOf("'flow-node',\n        `accent-", start);
    const branch = flow.slice(start, genericCard);
    expect(branch.length).toBeGreaterThan(100);
    expect(branch).not.toContain('<Handle');
    for (const color of ['yellow', 'pink', 'blue', 'green']) {
      expect(css).toContain(`.flow-node.flow-note--${color}`);
    }
    expect(css).toContain('.flow-note-text');
    expect(css).toContain('.flow-note-fold');
  });
});

describe('Sticky Note execution and lint behavior', () => {
  it('never runs notes and excludes them from execution steps', async () => {
    const trigger = createNode('trigger.manual', { x: 0, y: 0 }, { id: 'trigger', name: 'Start', config: { samplePayload: '{"name":"Ada"}' } });
    const set = createNode('core.set', { x: 280, y: 0 }, {
      id: 'set',
      name: 'Set greeting',
      config: { fields: [{ name: 'greeting', value: 'Hi {{ $json.name }}' }] },
    });
    const sticky = note({ text: 'Remember to test this branch', color: 'blue' });
    // Edge touching a note must be ignored even if crafted in JSON.
    const execution = await runWorkflow(wf([trigger, sticky, set], [edge('e1', trigger, set), edge('e2', sticky, set)]));
    expect(execution.status).toBe('success');
    expect(execution.steps.map((step) => step.nodeId)).toEqual(['trigger', 'set']);
    expect(execution.steps.some((step) => step.nodeType === 'core.note')).toBe(false);
    expect(execution.output[0]?.json).toMatchObject({ name: 'Ada', greeting: 'Hi Ada' });
  });

  it('ignores notes when picking a start node and rejects note-only workflows', async () => {
    const trigger = createNode('trigger.manual', { x: 0, y: 0 }, { id: 'trigger', name: 'Start' });
    const sticky = note();
    const fallback = await runWorkflow(wf([sticky, trigger]));
    expect(fallback.status).toBe('success');
    const fromNote = await runWorkflow(wf([sticky, trigger]), { startNodeId: sticky.id });
    expect(fromNote.status).toBe('success');
    expect(fromNote.steps.map((step) => step.nodeId)).toEqual(['trigger']);

    const notesOnly = await runWorkflow(wf([sticky]));
    expect(notesOnly.status).toBe('error');
    expect(notesOnly.error).toContain('no runnable steps');
    expect(notesOnly.steps).toEqual([]);
  });

  it('keeps Checks clean for workflows with notes and errors on notes-only workflows', () => {
    const trigger = createNode('trigger.manual', { x: 0, y: 0 }, { id: 'trigger', name: 'Start' });
    const set = createNode('core.set', { x: 280, y: 0 }, { id: 'set', name: 'Set', config: { fields: [] } });
    const sticky = note({ text: 'sk-1234567890abcdefghijklmnop' });
    const issues = lintWorkflow(wf([trigger, set, sticky], [edge('e1', trigger, set)]));
    expect(issues.filter((issue) => issue.nodeId === sticky.id)).toEqual([]);
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(issues.filter((issue) => issue.code === 'possible-secret')).toEqual([]);

    const notesOnlyIssues = lintWorkflow(wf([sticky]));
    expect(notesOnlyIssues).toHaveLength(1);
    expect(notesOnlyIssues[0]).toMatchObject({
      code: 'empty-workflow',
      severity: 'error',
    });
    expect(notesOnlyIssues[0].message).toContain('Sticky notes do not run');

    // The original empty-workflow message stays the same for truly empty workflows.
    const empty = lintWorkflow(wf([]));
    expect(empty[0]?.message).toBe('Workflow has no steps. Add a trigger and at least one step.');
  });
});

describe('Sticky Note n8n export and import', () => {
  it('exports to an n8n sticky note and imports the text and color back', () => {
    const trigger = createNode('trigger.manual', { x: 0, y: 0 }, { id: 'trigger', name: 'Start' });
    const sticky = note({ text: 'Line one\nLine two', color: 'blue' });
    const workflow = wf([trigger, sticky]);
    const n8n = toN8nWorkflow(workflow);
    const exported = n8n.nodes.find((entry) => entry.name === 'Release note');
    expect(exported?.type).toBe('n8n-nodes-base.stickyNote');
    expect(exported?.parameters).toMatchObject({
      content: 'Line one\nLine two',
      color: 3,
      width: 280,
      height: 180,
    });
    expect(n8n.connections['Release note']).toBeUndefined();
    expect(n8n.connections['Start']).toBeUndefined();

    const roundTrip = importWorkflowJson(exportN8nJson(workflow));
    const imported = roundTrip.workflow.nodes?.find((node) => node.type === 'core.note');
    expect(imported?.config).toMatchObject({ text: 'Line one\nLine two', color: 'blue' });
  });

  it('imports a plain n8n stickyNote without Terressamation metadata', () => {
    const raw = JSON.stringify({
      name: 'Plain n8n',
      nodes: [
        {
          parameters: { content: 'Call the API owner first', height: 200, width: 260, color: 4 },
          id: 'a1',
          name: 'Ops note',
          type: 'n8n-nodes-base.stickyNote',
          typeVersion: 1,
          position: [100, 100],
        },
      ],
      connections: {},
      settings: { executionOrder: 'v1' },
    });
    const imported = importWorkflowJson(raw);
    expect(imported.source).toBe('n8n');
    const sticky = imported.workflow.nodes?.find((node) => node.type === 'core.note');
    expect(sticky).toBeTruthy();
    expect(sticky?.name).toBe('Ops note');
    expect(sticky?.config).toMatchObject({ text: 'Call the API owner first', color: 'green' });
  });
});
