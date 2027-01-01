import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WorkflowEdge, WorkflowNode } from '../shared/types';
import {
  copySelection,
  duplicateSelection,
  instantiateClipboard,
  DUPLICATE_OFFSET,
  PASTE_OFFSET_STEP,
} from '../src/builder/clipboard';

function node(id: string, x: number, y: number, extra: Partial<WorkflowNode> = {}): WorkflowNode {
  return {
    id,
    type: 'core.set',
    name: `Step ${id}`,
    position: { x, y },
    config: { fields: [{ name: 'value', value: `from-${id}` }] },
    ...extra,
  };
}

function edge(id: string, source: string, target: string, sourceHandle = 'main', targetHandle = 'main'): WorkflowEdge {
  return { id, source, target, sourceHandle, targetHandle };
}

function idFactory() {
  let counter = 0;
  return (prefix: 'node' | 'edge') => {
    counter += 1;
    return `${prefix}_new_${counter}`;
  };
}

const nodes = [
  node('a', 100, 100),
  node('b', 260, 100, { name: 'Second step', config: { fields: [{ name: 'value', value: 42 }] } }),
  node('c', 420, 100),
];
const edges = [
  edge('e_ab', 'a', 'b', 'main', 'in'),
  edge('e_bc', 'b', 'c'),
  edge('e_ac', 'a', 'c', 'alt', 'main'),
];

describe('builder clipboard helpers', () => {
  it('copies selected nodes and only edges between selected nodes', () => {
    const payload = copySelection(nodes, edges, ['a', 'b']);
    expect(payload.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(payload.edges).toEqual([edge('e_ab', 'a', 'b', 'main', 'in')]);
    // Edges to nodes outside the selection are not copied.
    expect(payload.edges.some((e) => e.id === 'e_bc' || e.id === 'e_ac')).toBe(false);
  });

  it('deep-clones copied nodes and edges so later edits do not touch the source', () => {
    const payload = copySelection(nodes, edges, ['a', 'b']);
    const first = payload.nodes[0];
    first.position.x = 999;
    (first.config.fields as Array<{ name: string; value: unknown }>)[0].value = 'changed';
    payload.edges[0].sourceHandle = 'tampered';
    expect(nodes[0].position.x).toBe(100);
    expect((nodes[0].config.fields as Array<{ value: unknown }>)[0].value).toBe('from-a');
    expect(edges[0].sourceHandle).toBe('main');
  });

  it('returns an empty payload when nothing or an unknown id is selected', () => {
    expect(copySelection(nodes, edges, [])).toEqual({ nodes: [], edges: [] });
    expect(copySelection(nodes, edges, ['missing'])).toEqual({ nodes: [], edges: [] });
  });

  it('creates fresh ids, remaps internal edges, keeps handles, and offsets positions', () => {
    const payload = copySelection(nodes, edges, ['a', 'b']);
    const pasted = instantiateClipboard(payload, ['a', 'b', 'c', 'e_ab', 'e_bc', 'e_ac'], { x: 40, y: 60 }, idFactory());
    expect(pasted.nodes.map((n) => n.id)).toEqual(['node_new_1', 'node_new_2']);
    expect(pasted.nodes.map((n) => n.position)).toEqual([
      { x: 140, y: 160 },
      { x: 300, y: 160 },
    ]);
    expect(pasted.nodes[1].name).toBe('Second step');
    expect(pasted.nodes[1].config).toEqual({ fields: [{ name: 'value', value: 42 }] });
    expect(pasted.edges).toHaveLength(1);
    expect(pasted.edges[0]).toMatchObject({
      id: 'edge_new_3',
      source: 'node_new_1',
      target: 'node_new_2',
      sourceHandle: 'main',
      targetHandle: 'in',
    });
    // Original nodes and edges are untouched.
    expect(nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(edges.map((e) => e.id)).toEqual(['e_ab', 'e_bc', 'e_ac']);
  });

  it('never reuses an existing or duplicate generated id', () => {
    const payload = copySelection(nodes, edges, ['b']);
    const sequence = ['dup', 'dup', 'dup', 'dup', 'dup'];
    let i = 0;
    const colliding = () => sequence[Math.min(i++, sequence.length - 1)];
    const pasted = instantiateClipboard(payload, ['dup', 'dup_1'], { x: 10, y: 10 }, colliding as never);
    expect(pasted.nodes).toHaveLength(1);
    expect(pasted.nodes[0].id).toBe('dup_2');
  });

  it('duplicates a single node at +40,+40 and keeps internal edges', () => {
    const duplicated = duplicateSelection(nodes, edges, ['a', 'b'], DUPLICATE_OFFSET, { makeId: idFactory() });
    expect(duplicated.nodes.map((n) => n.id)).toEqual(['node_new_1', 'node_new_2']);
    expect(duplicated.nodes.map((n) => n.position)).toEqual([
      { x: 140, y: 140 },
      { x: 300, y: 140 },
    ]);
    expect(duplicated.edges).toHaveLength(1);
    expect(duplicated.edges[0]).toMatchObject({
      source: 'node_new_1',
      target: 'node_new_2',
      sourceHandle: 'main',
      targetHandle: 'in',
    });

    const single = duplicateSelection(nodes, edges, ['c'], undefined, { makeId: idFactory() });
    expect(single.nodes).toHaveLength(1);
    expect(single.nodes[0].position).toEqual({ x: 460, y: 140 });
    expect(single.edges).toEqual([]);
  });

  it('produces separate ids and increasing offsets for repeated pastes', () => {
    const copied = copySelection(nodes, edges, ['a', 'b']);
    const makeId = idFactory();
    const existing = new Set(['a', 'b', 'c', 'e_ab', 'e_bc', 'e_ac']);
    const first = instantiateClipboard(copied, existing, PASTE_OFFSET_STEP, makeId);
    for (const n of first.nodes) existing.add(n.id);
    for (const e of first.edges) existing.add(e.id);
    const secondOffset = { x: PASTE_OFFSET_STEP.x * 2, y: PASTE_OFFSET_STEP.y * 2 };
    const second = instantiateClipboard(copied, existing, secondOffset, makeId);
    expect(second.nodes[0].position).toEqual({ x: 100 + PASTE_OFFSET_STEP.x * 2, y: 100 + PASTE_OFFSET_STEP.y * 2 });
    const allIds = [...first.nodes, ...second.nodes].map((n) => n.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(first.nodes[0].id).not.toBe(second.nodes[0].id);
  });

  it('returns empty output for an empty selection in duplicateSelection', () => {
    expect(duplicateSelection(nodes, edges, [])).toEqual({ nodes: [], edges: [] });
  });
});

describe('builder editor and shortcut wiring', () => {
  const read = (file: string) => fs.readFileSync(file, 'utf8');

  it('wires multi-select, box selection, and multi-node drag positions in Canvas', () => {
    const canvas = read('src/builder/Canvas.tsx');
    expect(canvas).toContain('selectedNodeIds: string[]');
    expect(canvas).toContain('onSelectionChange');
    expect(canvas).toContain("multiSelectionKeyCode={['Shift', 'Meta', 'Control']}");
    expect(canvas).toContain('selectionKeyCode="Shift"');
    expect(canvas).toContain('selected: selectedNodeIds.includes(node.id)');
    expect(canvas).toContain('draggedNodes');
    expect(canvas).toContain('selectedNodeIds.length > 1');
  });

  it('handles copy, cut, paste, duplicate, and bulk delete shortcuts in Builder', () => {
    const builder = read('src/builder/Builder.tsx');
    for (const marker of [
      "key === 'c'",
      "key === 'x'",
      "key === 'v'",
      "key === 'd'",
      'copySelected(false)',
      'copySelected(true)',
      'pasteClipboard()',
      'duplicateSelected()',
      'deleteSelected()',
      'handleCanvasSelectionChange',
      'Copy selected steps',
      'Cut selected steps',
      'Paste steps',
      'Duplicate selected steps',
      'Select multiple steps',
      'Box select steps',
    ]) {
      expect(builder, marker).toContain(marker);
    }
    expect(builder).toContain('insertNodes(next.nodes, next.edges)');
    expect(builder).toContain('deleteNodes(selectedNodeIds)');
  });

  it('adds one-step bulk insert and delete actions to the editor hook', () => {
    const editor = read('src/builder/useEditor.ts');
    expect(editor).toContain('insertNodes: (nodes: WorkflowNode[], edges: WorkflowEdge[])');
    expect(editor).toContain('deleteNodes: (nodeIds: string[]) => number');
    expect(editor).toContain('const insertNodes = useCallback(');
    expect(editor).toContain('const deleteNodes = useCallback(');
    const insertBlock = editor.slice(editor.indexOf('const insertNodes = useCallback('), editor.indexOf('const deleteNodes = useCallback('));
    expect(insertBlock).toContain('recordHistory();');
    expect(insertBlock).toContain('setWorkflow({ ...wf, nodes: [...wf.nodes, ...nodes], edges: [...wf.edges, ...edges] });');
    const deleteBlock = editor.slice(editor.indexOf('const deleteNodes = useCallback('), editor.indexOf('const deleteNode = useCallback('));
    expect(deleteBlock).toContain('recordHistory();');
    expect(deleteBlock).toContain('edges: wf.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target))');
  });
});
