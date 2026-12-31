import type { Execution, ExecutionSummary, Workflow, WorkflowInput, WorkflowNode } from '../../shared/types';
import { CATEGORY_META, getNodeType } from '../../shared/catalog';

export function toWorkflowInput(workflow: Workflow): WorkflowInput {
  return {
    name: workflow.name,
    description: workflow.description,
    nodes: workflow.nodes,
    edges: workflow.edges,
    active: workflow.active,
    tags: workflow.tags,
    settings: workflow.settings,
  };
}

export function countTriggers(workflow: Pick<Workflow, 'nodes'>): number {
  return workflow.nodes.filter((node) => getNodeType(node.type)?.trigger).length;
}

export function workflowTriggerLabel(workflow: Pick<Workflow, 'nodes'>): string {
  const trigger = workflow.nodes.find((node) => getNodeType(node.type)?.trigger);
  if (!trigger) return 'No trigger yet';
  return getNodeType(trigger.type)?.label ?? trigger.type;
}

export function nodeCategoryLabel(node: Pick<WorkflowNode, 'type'>): string {
  const def = getNodeType(node.type);
  return def ? CATEGORY_META[def.category].label.replace(/s$/, '') : 'Node';
}

export function edgeSignature(source: string, target: string, sourceHandle?: string | null, targetHandle?: string | null): string {
  return `${source}:${sourceHandle ?? 'main'}→${target}:${targetHandle ?? 'main'}`;
}

export function summarizeExecution(execution: Execution): ExecutionSummary {
  return {
    id: execution.id,
    workflowId: execution.workflowId,
    workflowName: execution.workflowName,
    mode: execution.mode,
    status: execution.status,
    startedAt: execution.startedAt,
    finishedAt: execution.finishedAt,
    durationMs: execution.durationMs,
    stepCount: execution.steps.length,
    error: execution.error,
  };
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function formatRelativeTime(iso: string, nowMs: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'Unknown time';
  const diff = Math.max(0, nowMs - then);
  const sec = Math.round(diff / 1000);
  if (sec < 45) return 'Just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown time';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

export function greeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? 'undefined';
  } catch {
    return String(value);
  }
}

export function truncate(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Compact weight for template mini-maps: normalised x/y in 0..1. */
export function normalizePositions(nodes: WorkflowNode[]): { node: WorkflowNode; x: number; y: number }[] {
  if (!nodes.length) return [];
  const xs = nodes.map((n) => n.position.x);
  const ys = nodes.map((n) => n.position.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  return nodes.map((node) => ({
    node,
    x: nodes.length === 1 ? 0.5 : (node.position.x - minX) / spanX,
    y: nodes.length === 1 ? 0.5 : (node.position.y - minY) / spanY,
  }));
}
