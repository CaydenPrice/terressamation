import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowTemplate } from '../../shared/types';
import { newId } from '../../shared/catalog';
import { instantiateTemplate } from '../../shared/templates';

/** Horizontal gap between the right-most existing step and the inserted template. */
export const TEMPLATE_GAP_X = 320;

export interface TemplateInsertPayload {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface TemplateInsertOptions {
  /** Id factory, injectable for deterministic tests. */
  makeId?: (prefix: string) => string;
}

export interface TemplateSummary {
  nodeCount: number;
  noteCount: number;
  edgeCount: number;
  triggers: string[];
  steps: string[];
}

/**
 * Prepare a template's steps for `insertNodes`. The template is cloned, given
 * fresh ids when its ids clash with the current workflow, and placed to the
 * right of the existing steps so nothing overlaps or gets replaced.
 */
export function templateInsertPayload(
  template: WorkflowTemplate,
  workflow: Pick<Workflow, 'nodes' | 'edges'>,
  options: TemplateInsertOptions = {},
): TemplateInsertPayload {
  const makeId = options.makeId ?? newId;
  const instantiated = instantiateTemplate(template);
  const existingNodeIds = new Set(workflow.nodes.map((node) => node.id));
  const usedNodeIds = new Set(existingNodeIds);
  const nodeIdMap = new Map<string, string>();
  const nodes: WorkflowNode[] = [];

  for (const node of instantiated.nodes) {
    let id = node.id;
    while (usedNodeIds.has(id)) id = makeId('node');
    usedNodeIds.add(id);
    nodeIdMap.set(node.id, id);
    nodes.push({
      ...node,
      id,
      config: { ...node.config },
      position: { ...node.position },
    });
  }

  const existingEdgeIds = new Set(workflow.edges.map((edge) => edge.id));
  const usedEdgeIds = new Set(existingEdgeIds);
  const edges: WorkflowEdge[] = [];
  for (const edge of instantiated.edges) {
    const source = nodeIdMap.get(edge.source);
    const target = nodeIdMap.get(edge.target);
    if (!source || !target) continue;
    let id = edge.id;
    while (usedEdgeIds.has(id)) id = makeId('edge');
    usedEdgeIds.add(id);
    edges.push({
      ...edge,
      id,
      source,
      target,
    });
  }

  if (workflow.nodes.length > 0 && nodes.length > 0) {
    const existingX = workflow.nodes.map((node) => node.position.x);
    const existingY = workflow.nodes.map((node) => node.position.y);
    const templateX = nodes.map((node) => node.position.x);
    const templateY = nodes.map((node) => node.position.y);
    const dx = Math.max(...existingX) + TEMPLATE_GAP_X - Math.min(...templateX);
    const dy = Math.min(...existingY) - Math.min(...templateY);
    for (const node of nodes) {
      node.position = {
        x: node.position.x + dx,
        y: node.position.y + dy,
      };
    }
  }

  return { nodes, edges };
}

/** Lightweight summary used by the templates drawer. */
export function templateSummary(template: WorkflowTemplate): TemplateSummary {
  const flowNodes = template.nodes.filter((node) => node.type !== 'core.note');
  return {
    nodeCount: flowNodes.length,
    noteCount: template.nodes.length - flowNodes.length,
    edgeCount: template.edges.length,
    triggers: template.nodes.filter((node) => node.type.startsWith('trigger.')).map((node) => node.name),
    steps: flowNodes.map((node) => node.name),
  };
}
