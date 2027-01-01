import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { TEMPLATES, getTemplate } from '../shared/templates';
import { TEMPLATE_GAP_X, templateInsertPayload, templateSummary } from '../src/builder/templateInsert';
import {
  TUTORIAL_PHONE_TOP,
  TUTORIAL_PHONE_ZOOM,
  getTutorialPhoneViewport,
  shouldUseTutorialPhoneView,
  tutorialStartNode,
} from '../src/builder/narrowTutorialView';

function baseWorkflow(nodes: WorkflowNode[] = [], edges: WorkflowEdge[] = []): Pick<Workflow, 'nodes' | 'edges'> {
  return { nodes, edges };
}

const leadTemplate = getTemplate('lead-qualifier')!;

describe('templateInsertPayload', () => {
  it('keeps template positions and ids when inserting into an empty workflow', () => {
    const payload = templateInsertPayload(leadTemplate, baseWorkflow());
    expect(payload.nodes).toHaveLength(leadTemplate.nodes.length);
    expect(payload.edges).toHaveLength(leadTemplate.edges.length);
    expect(payload.nodes.map((node) => node.id)).toEqual(leadTemplate.nodes.map((node) => node.id));
    expect(payload.nodes.map((node) => node.position)).toEqual(leadTemplate.nodes.map((node) => node.position));
    expect(payload.edges.map((edge) => ({ source: edge.source, target: edge.target }))).toEqual(
      leadTemplate.edges.map((edge) => ({ source: edge.source, target: edge.target })),
    );
  });

  it('places the template to the right of existing steps and does not mutate the workflow', () => {
    const existingNode: WorkflowNode = {
      id: 'existing-1',
      type: 'trigger.manual',
      name: 'Start',
      position: { x: 100, y: 80 },
      config: {},
    };
    const existingEdge: WorkflowEdge = {
      id: 'existing-edge',
      source: 'existing-1',
      target: 'existing-1',
      sourceHandle: 'main',
      targetHandle: 'main',
    };
    const workflow = baseWorkflow([existingNode], [existingEdge]);
    const before = structuredClone(workflow);
    const payload = templateInsertPayload(leadTemplate, workflow);

    expect(workflow).toEqual(before);
    expect(payload.nodes).toHaveLength(leadTemplate.nodes.length);
    const maxExistingX = Math.max(...workflow.nodes.map((node) => node.position.x));
    for (const node of payload.nodes) {
      expect(node.position.x).toBeGreaterThanOrEqual(maxExistingX + TEMPLATE_GAP_X);
      expect(Number.isFinite(node.position.y)).toBe(true);
    }
    const minExistingY = Math.min(...workflow.nodes.map((node) => node.position.y));
    expect(Math.min(...payload.nodes.map((node) => node.position.y))).toBe(minExistingY);
    expect(payload.nodes.every((node) => node.id !== 'existing-1')).toBe(true);
    expect(payload.edges.every((edge) => edge.id !== 'existing-edge')).toBe(true);
  });

  it('regenerates colliding node and edge ids and remaps edges to the new nodes', () => {
    const makeId = (prefix: string) => {
      makeId.count += 1;
      return `${prefix}-fresh-${makeId.count}`;
    };
    makeId.count = 0;
    const existingNodes: WorkflowNode[] = [
      {
        id: 'lead-trigger',
        type: 'trigger.manual',
        name: 'Existing',
        position: { x: 0, y: 0 },
        config: {},
      },
    ];
    const existingEdges: WorkflowEdge[] = [
      {
        id: 'lead-e1',
        source: 'lead-trigger',
        target: 'lead-trigger',
        sourceHandle: 'main',
        targetHandle: 'main',
      },
    ];
    const workflow = baseWorkflow(existingNodes, existingEdges);
    const existingIds = new Set(['lead-trigger', 'lead-e1']);
    const payload = templateInsertPayload(leadTemplate, workflow, { makeId });

    const nodeIds = payload.nodes.map((node) => node.id);
    const edgeIds = payload.edges.map((edge) => edge.id);
    expect(new Set([...nodeIds, ...edgeIds]).size).toBe(nodeIds.length + edgeIds.length);
    expect(nodeIds.some((id) => existingIds.has(id))).toBe(false);
    expect(edgeIds.some((id) => existingIds.has(id))).toBe(false);
    expect(nodeIds).toContain('node-fresh-1');
    expect(edgeIds.every((id) => id !== 'lead-e1')).toBe(true);
    expect(payload.edges).toHaveLength(leadTemplate.edges.length);
    for (const edge of payload.edges) {
      expect(nodeIds).toContain(edge.source);
      expect(nodeIds).toContain(edge.target);
    }
    // The old colliding id must not be referenced by the inserted edges.
    expect(payload.edges.some((edge) => edge.source === 'lead-trigger' || edge.target === 'lead-trigger')).toBe(false);
    expect(payload.edges.map((edge) => [edge.sourceHandle, edge.targetHandle])).toEqual(
      leadTemplate.edges.map((edge) => [edge.sourceHandle, edge.targetHandle]),
    );
  });

  it('deep-clones configs so inserted steps never share state with the template', () => {
    const payload = templateInsertPayload(leadTemplate, baseWorkflow());
    const templateNode = leadTemplate.nodes[0];
    const inserted = payload.nodes[0];
    inserted.config = { ...inserted.config, injected: 'changed' };
    inserted.position.x = 99999;
    expect(templateNode.config).not.toHaveProperty('injected');
    expect(templateNode.position.x).not.toBe(99999);
  });

  it('works for every built-in template with valid ids, edges, and positions', () => {
    for (const template of TEMPLATES) {
      const payload = templateInsertPayload(template, baseWorkflow());
      expect(payload.nodes.length, template.id).toBe(template.nodes.length);
      expect(payload.edges.length, template.id).toBe(template.edges.length);
      const nodeIds = new Set(payload.nodes.map((node) => node.id));
      expect(nodeIds.size, template.id).toBe(payload.nodes.length);
      expect(new Set(payload.edges.map((edge) => edge.id)).size, template.id).toBe(payload.edges.length);
      for (const edge of payload.edges) {
        expect(nodeIds.has(edge.source), `${template.id} edge source`).toBe(true);
        expect(nodeIds.has(edge.target), `${template.id} edge target`).toBe(true);
      }
      for (const node of payload.nodes) {
        expect(node.id).toBeTruthy();
        expect(node.name).toBeTruthy();
        expect(node.type).toBeTruthy();
        expect(Number.isFinite(node.position.x)).toBe(true);
        expect(Number.isFinite(node.position.y)).toBe(true);
      }
    }
  });
});

describe('templateSummary', () => {
  it('reports step, edge, and trigger counts and names', () => {
    const summary = templateSummary(leadTemplate);
    expect(summary.nodeCount).toBe(leadTemplate.nodes.length);
    expect(summary.edgeCount).toBe(leadTemplate.edges.length);
    expect(summary.steps).toEqual(leadTemplate.nodes.map((node) => node.name));
    expect(summary.triggers.length).toBeGreaterThan(0);
    expect(summary.triggers).toEqual(leadTemplate.nodes.filter((node) => node.type.startsWith('trigger.')).map((node) => node.name));
    expect(summary.noteCount).toBe(0);
  });

  it('counts runnable steps separately from sticky notes', () => {
    const tutorial = getTemplate('tutorial-first-workflow')!;
    const summary = templateSummary(tutorial);
    const flowNodes = tutorial.nodes.filter((node) => node.type !== 'core.note');
    const notes = tutorial.nodes.filter((node) => node.type === 'core.note');
    expect(summary.nodeCount).toBe(flowNodes.length);
    expect(summary.noteCount).toBe(notes.length);
    expect(summary.steps).toEqual(flowNodes.map((node) => node.name));
    expect(summary.steps).not.toContain('Start here note');
  });
});

describe('narrow tutorial start view', () => {
  it('applies only to tutorials on narrow screens', () => {
    expect(shouldUseTutorialPhoneView(384, true)).toBe(true);
    expect(shouldUseTutorialPhoneView(620, true)).toBe(true);
    expect(shouldUseTutorialPhoneView(621, true)).toBe(false);
    expect(shouldUseTutorialPhoneView(384, false)).toBe(false);
    expect(shouldUseTutorialPhoneView(1440, true)).toBe(false);
  });

  it('starts on the first note at a readable zoom', () => {
    for (const id of ['tutorial-first-workflow', 'tutorial-ai-and-share']) {
      const tutorial = getTemplate(id)!;
      const start = tutorialStartNode(tutorial.nodes);
      expect(start?.id, id).toBe(id === 'tutorial-first-workflow' ? 'tutorial-intro' : 'tutorial-ai-intro');
      const viewport = getTutorialPhoneViewport(start!.position);
      expect(viewport.zoom).toBe(TUTORIAL_PHONE_ZOOM);
      expect(TUTORIAL_PHONE_ZOOM).toBeGreaterThanOrEqual(0.72);
      expect(start!.position.x * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0);
      expect(start!.position.y * viewport.zoom + viewport.y).toBeCloseTo(TUTORIAL_PHONE_TOP, 5);
      expect(TUTORIAL_PHONE_TOP).toBeGreaterThanOrEqual(104);
    }
  });

  it('uses the tutorial start view only for the first fit', () => {
    const read = (file: string) => fs.readFileSync(path.resolve(file), 'utf8');
    const builder = read('src/builder/Builder.tsx');
    const canvas = read('src/builder/Canvas.tsx');
    expect(builder).toContain("tutorialMode={workflowMatchesTag(workflow, 'Tutorial')}");
    expect(canvas).toContain('startViewWithChrome(380)');
    expect(canvas).toContain('void fitWithChrome(320)');
    expect(canvas).toContain('if (!useTutorialView) return fitWithChrome(duration)');
  });
});

describe('templates drawer wiring', () => {
  const read = (file: string) => fs.readFileSync(path.resolve(file), 'utf8');

  it('TemplateDrawer is an accessible searchable dialog', () => {
    const source = read('src/builder/TemplateDrawer.tsx');
    expect(source).toContain('role="dialog"');
    expect(source).toContain('aria-modal="true"');
    expect(source).toContain('aria-labelledby="tpl-drawer-title"');
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain('aria-label="Search templates"');
    expect(source).toContain('aria-label={`Insert template ${template.name}`}');
    expect(source).toContain('Insert template');
    expect(source).toContain('TEMPLATES');
    expect(source).toContain('Inserted steps open in the inspector');
    expect(source).toContain('tpl-backdrop');
  });

  it('Builder inserts templates through one undoable insertNodes call and keeps clipboard shortcuts', () => {
    const source = read('src/builder/Builder.tsx');
    expect(source).toContain("import { TemplateDrawer } from './TemplateDrawer'");
    expect(source).toContain("import { templateInsertPayload } from './templateInsert'");
    expect(source).toContain('const inserted = insertNodes(payload.nodes, payload.edges)');
    expect(source).toContain('Inserted template');
    expect(source).toContain('setSelectedNodeIds(ids)');
    expect(source).toContain('onOpenTemplates={() => setTemplatesOpen(true)}');
    expect(source).toContain('fitSignal={fitSignal}');
    expect(source).toContain('setFitSignal((value) => value + 1)');
    expect(source).toContain('<TemplateDrawer');
    expect(source).toContain('onInsert={handleInsertTemplate}');
    expect(source).toContain("key === 'c'");
    expect(source).toContain("key === 'x'");
    expect(source).toContain("key === 'v'");
    expect(source).toContain("key === 'd'");
    expect(source).toContain('if (templatesOpen) return;');
  });

  it('Canvas and NodePalette expose Templates entry points', () => {
    const canvas = read('src/builder/Canvas.tsx');
    expect(canvas).toContain('onOpenTemplates');
    expect(canvas).toContain('tpl-open-btn');
    expect(canvas).toContain('<LayoutTemplate size={15}');
    expect(canvas).toContain('className="canvas-empty-btn" onClick={onOpenTemplates}');
    const palette = read('src/builder/NodePalette.tsx');
    expect(palette).toContain('onOpenTemplates: () => void');
    expect(palette).toContain('palette-tpl-btn');
    expect(palette).toContain('Browse workflow templates');
    expect(palette).toContain('<span>Templates</span>');
  });

  it('drawer styles include side panel, mobile sheet, focus rings, and reduced motion', () => {
    const css = read('src/builder/builder.css');
    expect(css).toContain('.tpl-backdrop');
    expect(css).toContain('.tpl-drawer {');
    expect(css).toContain('.tpl-insert-btn');
    expect(css).toContain('.tpl-open-btn');
    expect(css).toContain('border-radius: 22px 22px 0 0');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    const reducedMotion = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reducedMotion).toContain('.tpl-drawer');
    expect(css).toContain('outline: 2px solid var(--ink)');
  });
});
