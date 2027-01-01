import type { WorkflowEdge, WorkflowNode } from '../../shared/types';
import { newId } from '../../shared/catalog';

export interface ClipboardPayload {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface ClipboardOffset {
  x: number;
  y: number;
}

export type ClipboardIdFactory = (prefix: 'node' | 'edge') => string;

export const DUPLICATE_OFFSET: ClipboardOffset = { x: 40, y: 40 };
export const PASTE_OFFSET_STEP: ClipboardOffset = { x: 40, y: 40 };

function defaultIdFactory(prefix: 'node' | 'edge'): string {
  return newId(prefix);
}

/** Deep-clone a JSON-safe value so copied nodes do not share config objects with the source. */
export function cloneValue<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Copy only the selected nodes and the edges that connect two selected nodes.
 * Edges that point outside the selection are left behind, so the pasted copy is
 * a self-contained graph. The returned payload is deep-cloned.
 */
export function copySelection(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  selectedNodeIds: Iterable<string>,
): ClipboardPayload {
  const selected = new Set(selectedNodeIds);
  const pickedNodes = nodes.filter((node) => selected.has(node.id));
  const pickedIds = new Set(pickedNodes.map((node) => node.id));
  const pickedEdges = edges.filter((edge) => pickedIds.has(edge.source) && pickedIds.has(edge.target));
  return { nodes: cloneValue(pickedNodes), edges: cloneValue(pickedEdges) };
}

function allocateId(prefix: 'node' | 'edge', makeId: ClipboardIdFactory, used: Set<string>): string {
  const base = makeId(prefix);
  let candidate = base;
  let suffix = 1;
  while (!candidate || used.has(candidate)) {
    candidate = `${base || prefix}_${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Turn a clipboard payload into fresh nodes and edges with new IDs, remapped
 * internal connections, and positions shifted by `offset`. Generated IDs never
 * collide with `existingIds` or with each other.
 */
export function instantiateClipboard(
  payload: ClipboardPayload,
  existingIds: Iterable<string>,
  offset: ClipboardOffset,
  makeId: ClipboardIdFactory = defaultIdFactory,
): ClipboardPayload {
  const used = new Set(existingIds);
  const nodeIdMap = new Map<string, string>();
  const nodes: WorkflowNode[] = [];

  for (const sourceNode of payload.nodes) {
    const newIdValue = allocateId('node', makeId, used);
    nodeIdMap.set(sourceNode.id, newIdValue);
    const cloned = cloneValue(sourceNode);
    nodes.push({
      ...cloned,
      id: newIdValue,
      position: { x: cloned.position.x + offset.x, y: cloned.position.y + offset.y },
    });
  }

  const edges: WorkflowEdge[] = [];
  for (const sourceEdge of payload.edges) {
    const source = nodeIdMap.get(sourceEdge.source);
    const target = nodeIdMap.get(sourceEdge.target);
    if (!source || !target) continue;
    const cloned = cloneValue(sourceEdge);
    edges.push({
      ...cloned,
      id: allocateId('edge', makeId, used),
      source,
      target,
    });
  }

  return { nodes, edges };
}

/**
 * Copy and paste selected nodes in one step, shifted by `offset`.
 * By default the existing IDs are taken from `nodes` and `edges`; callers can
 * pass a combined ID set for a whole workflow.
 */
export function duplicateSelection(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  selectedNodeIds: Iterable<string>,
  offset: ClipboardOffset = DUPLICATE_OFFSET,
  options: { existingIds?: Iterable<string>; makeId?: ClipboardIdFactory } = {},
): ClipboardPayload {
  const payload = copySelection(nodes, edges, selectedNodeIds);
  if (payload.nodes.length === 0) return { nodes: [], edges: [] };
  const existing = options.existingIds ?? [...nodes.map((node) => node.id), ...edges.map((edge) => edge.id)];
  return instantiateClipboard(payload, existing, offset, options.makeId);
}
