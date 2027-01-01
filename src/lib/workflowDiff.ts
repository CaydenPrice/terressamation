import type {
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowSettings,
} from '../../shared/types';
import { getNodeType } from '../../shared/catalog';

const SECRET_KEY_RE = /(secret|token|password|passwd|api[_-]?key|authorization|private[_-]?key|credential)/i;
const MAX_DISPLAY_LENGTH = 120;

export interface FieldChange {
  key: string;
  label: string;
  before: unknown;
  after: unknown;
  /** True when the values may be secrets and must not be shown in the UI. */
  hidden?: boolean;
}

export interface DiffNode {
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  disabled: boolean;
}

export interface ChangedNode {
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  previousName?: string;
  renamed: boolean;
  fieldChanges: FieldChange[];
  metaChanges: FieldChange[];
}

export interface DiffEdge {
  id: string;
  source: string;
  target: string;
  sourceName: string;
  targetName: string;
  sourceHandle?: string;
  targetHandle?: string;
  label: string;
}

export interface WorkflowDiff {
  hasChanges: boolean;
  metadata: FieldChange[];
  addedNodes: DiffNode[];
  removedNodes: DiffNode[];
  changedNodes: ChangedNode[];
  addedEdges: DiffEdge[];
  removedEdges: DiffEdge[];
  counts: {
    addedNodes: number;
    removedNodes: number;
    changedNodes: number;
    addedEdges: number;
    removedEdges: number;
    changedFields: number;
  };
}

const SETTING_LABELS: Record<string, string> = {
  timezone: 'Timezone',
  errorMode: 'On error',
  errorWorkflowId: 'Error workflow',
  timeoutMs: 'Workflow timeout (ms)',
};

const REDACTED = '(hidden)';

const NODE_SETTING_LABELS: Record<string, string> = {
  onError: 'On error',
  retryOnFail: 'Retry on fail',
  maxTries: 'Max tries',
  retryWaitMs: 'Retry wait (ms)',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Stable string form with sorted object keys so key order never counts as a change. */
function canonical(value: unknown, depth = 0): string {
  if (depth > 32) return '"[deep]"';
  if (value === undefined || value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonical(entry, depth + 1)).join(',')}]`;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key], depth + 1)}`).join(',')}}`;
  }
  return JSON.stringify(String(value));
}

function sameValue(before: unknown, after: unknown): boolean {
  return canonical(before) === canonical(after);
}

function normalizeOptional(value: unknown): unknown {
  return value === '' ? undefined : value;
}

function nodeTypeLabel(type: string): string {
  return getNodeType(type)?.label ?? (type || 'Unknown step');
}

function nodeFieldLabel(node: WorkflowNode, key: string): string {
  const fields = getNodeType(node.type)?.fields ?? [];
  return fields.find((field) => field.key === key)?.label ?? key;
}

function toDiffNode(node: WorkflowNode): DiffNode {
  return {
    id: node.id,
    name: node.name || node.id,
    type: node.type,
    typeLabel: nodeTypeLabel(node.type),
    disabled: Boolean(node.disabled),
  };
}

function isSecretKey(key: string): boolean {
  return SECRET_KEY_RE.test(key);
}

/**
 * Replace secret-looking values with a marker, including nested header/query
 * keys, key-value row lists, JSON strings, and custom templates.
 */
function redactValue(
  value: unknown,
  keyName = '',
  depth = 0,
): { value: unknown; redacted: boolean } {
  if (depth > 24) return { value, redacted: false };
  if (keyName && isSecretKey(keyName) && value !== undefined && value !== null && value !== '') {
    return { value: REDACTED, redacted: true };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const nested = redactValue(JSON.parse(trimmed) as unknown, '', depth + 1);
        if (nested.redacted) return { value: JSON.stringify(nested.value), redacted: true };
      } catch {
        // Keep plain text as-is; it has no JSON structure to inspect.
      }
    }
    return { value, redacted: false };
  }
  if (Array.isArray(value)) {
    let redacted = false;
    const next = value.map((item) => {
      if (isRecord(item)) {
        const rowName = String(item.name ?? item.key ?? '').trim();
        if (rowName && isSecretKey(rowName) && 'value' in item && item.value !== undefined && item.value !== '') {
          redacted = true;
          return { ...item, value: REDACTED };
        }
      }
      const entry = redactValue(item, '', depth + 1);
      if (entry.redacted) redacted = true;
      return entry.value;
    });
    return { value: next, redacted };
  }
  if (isRecord(value)) {
    let redacted = false;
    const next: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value)) {
      const entry = redactValue(entryValue, key, depth + 1);
      if (entry.redacted) redacted = true;
      next[key] = entry.value;
    }
    return { value: next, redacted };
  }
  return { value, redacted: false };
}

function flattenSettings(settings: WorkflowSettings | undefined): Record<string, unknown> {
  const raw = isRecord(settings) ? settings : {};
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(raw).sort()) {
    const value = normalizeOptional(raw[key]);
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function flattenNodeSettings(settings: unknown): Record<string, unknown> {
  const raw = isRecord(settings) ? settings : {};
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(raw).sort()) {
    const value = raw[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function edgeKey(edge: Pick<WorkflowEdge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>): string {
  return [edge.source, edge.sourceHandle ?? '', edge.target, edge.targetHandle ?? ''].join('\u0000');
}

function edgeView(edge: WorkflowEdge, names: Map<string, string>): DiffEdge {
  const sourceName = names.get(edge.source) ?? edge.source;
  const targetName = names.get(edge.target) ?? edge.target;
  const sourceHandle = edge.sourceHandle || undefined;
  const targetHandle = edge.targetHandle || undefined;
  const handleLabel = sourceHandle ? ` (${sourceHandle})` : '';
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceName,
    targetName,
    sourceHandle,
    targetHandle,
    label: `${sourceName} → ${targetName}${handleLabel}`,
  };
}

function diffConfig(before: WorkflowNode, after: WorkflowNode): FieldChange[] {
  const beforeConfig = isRecord(before.config) ? before.config : {};
  const afterConfig = isRecord(after.config) ? after.config : {};
  const keys = Array.from(new Set([...Object.keys(beforeConfig), ...Object.keys(afterConfig)]));
  const changes: FieldChange[] = [];
  for (const key of keys) {
    const oldValue = beforeConfig[key];
    const newValue = afterConfig[key];
    if (sameValue(oldValue, newValue)) continue;
    const oldSafe = redactValue(oldValue, key);
    const newSafe = redactValue(newValue, key);
    changes.push({
      key,
      label: nodeFieldLabel(after, key) || nodeFieldLabel(before, key),
      before: oldSafe.value,
      after: newSafe.value,
      hidden: isSecretKey(key) || oldSafe.redacted || newSafe.redacted,
    });
  }
  return changes;
}

function diffNodeMeta(before: WorkflowNode, after: WorkflowNode): FieldChange[] {
  const changes: FieldChange[] = [];
  const push = (key: string, label: string, oldValue: unknown, newValue: unknown) => {
    if (sameValue(oldValue, newValue)) return;
    changes.push({ key, label, before: oldValue, after: newValue });
  };
  push('name', 'Step name', before.name ?? '', after.name ?? '');
  push('type', 'Step type', before.type ?? '', after.type ?? '');
  if (Boolean(before.disabled) !== Boolean(after.disabled)) {
    push('disabled', 'Disabled', Boolean(before.disabled), Boolean(after.disabled));
  }
  const oldNotes = normalizeOptional(before.notes) ?? '';
  const newNotes = normalizeOptional(after.notes) ?? '';
  if (oldNotes !== newNotes) push('notes', 'Notes', oldNotes, newNotes);
  if (!sameValue(before.customDef, after.customDef)) {
    changes.push({
      key: 'customDef',
      label: 'Custom node definition',
      before: REDACTED,
      after: REDACTED,
      hidden: true,
    });
  }
  const oldSettings = flattenNodeSettings(before.settings);
  const newSettings = flattenNodeSettings(after.settings);
  const settingKeys = Array.from(new Set([...Object.keys(oldSettings), ...Object.keys(newSettings)]));
  for (const key of settingKeys) {
    if (sameValue(oldSettings[key], newSettings[key])) continue;
    changes.push({
      key: `settings.${key}`,
      label: NODE_SETTING_LABELS[key] ?? `Setting: ${key}`,
      before: oldSettings[key],
      after: newSettings[key],
    });
  }
  return changes;
}

/**
 * Compare an earlier saved workflow with the current workflow.
 * Positions are ignored because moving a node does not change its behavior.
 * Secret-looking fields are flagged as hidden so callers can mask their values.
 */
export function diffWorkflows(beforeInput: Partial<Workflow>, afterInput: Partial<Workflow>): WorkflowDiff {
  const before = beforeInput ?? {};
  const after = afterInput ?? {};
  const beforeNodes = Array.isArray(before.nodes) ? before.nodes : [];
  const afterNodes = Array.isArray(after.nodes) ? after.nodes : [];
  const beforeEdges = Array.isArray(before.edges) ? before.edges : [];
  const afterEdges = Array.isArray(after.edges) ? after.edges : [];

  const metadata: FieldChange[] = [];
  const metaPush = (key: string, label: string, oldValue: unknown, newValue: unknown) => {
    if (sameValue(oldValue, newValue)) return;
    metadata.push({ key, label, before: oldValue, after: newValue });
  };
  metaPush('name', 'Workflow name', normalizeOptional(before.name) ?? '', normalizeOptional(after.name) ?? '');
  metaPush(
    'description',
    'Description',
    normalizeOptional(before.description) ?? '',
    normalizeOptional(after.description) ?? '',
  );
  metaPush('active', 'Status', Boolean(before.active), Boolean(after.active));
  metaPush('tags', 'Tags', Array.isArray(before.tags) ? before.tags : [], Array.isArray(after.tags) ? after.tags : []);

  const oldSettings = flattenSettings(before.settings);
  const newSettings = flattenSettings(after.settings);
  for (const key of Array.from(new Set([...Object.keys(oldSettings), ...Object.keys(newSettings)]))) {
    metaPush(
      `settings.${key}`,
      SETTING_LABELS[key] ?? `Setting: ${key}`,
      oldSettings[key],
      newSettings[key],
    );
  }

  const beforeById = new Map(beforeNodes.map((node) => [node.id, node]));
  const afterById = new Map(afterNodes.map((node) => [node.id, node]));

  const addedNodes = afterNodes.filter((node) => !beforeById.has(node.id)).map(toDiffNode);
  const removedNodes = beforeNodes.filter((node) => !afterById.has(node.id)).map(toDiffNode);
  const changedNodes: ChangedNode[] = [];
  for (const oldNode of beforeNodes) {
    const newNode = afterById.get(oldNode.id);
    if (!newNode) continue;
    const fieldChanges = diffConfig(oldNode, newNode);
    const metaChanges = diffNodeMeta(oldNode, newNode);
    if (fieldChanges.length === 0 && metaChanges.length === 0) continue;
    const renamed = (oldNode.name ?? '') !== (newNode.name ?? '');
    changedNodes.push({
      id: newNode.id,
      name: newNode.name || newNode.id,
      type: newNode.type,
      typeLabel: nodeTypeLabel(newNode.type),
      previousName: renamed ? oldNode.name || oldNode.id : undefined,
      renamed,
      fieldChanges,
      metaChanges,
    });
  }

  const afterNames = new Map(afterNodes.map((node) => [node.id, node.name || node.id]));
  const beforeNames = new Map(beforeNodes.map((node) => [node.id, node.name || node.id]));

  const remainingBefore = new Map<string, number>();
  for (const edge of beforeEdges) {
    const key = edgeKey(edge);
    remainingBefore.set(key, (remainingBefore.get(key) ?? 0) + 1);
  }
  const addedEdgeRaw: WorkflowEdge[] = [];
  for (const edge of afterEdges) {
    const key = edgeKey(edge);
    const left = remainingBefore.get(key) ?? 0;
    if (left > 0) remainingBefore.set(key, left - 1);
    else addedEdgeRaw.push(edge);
  }

  const remainingAfter = new Map<string, number>();
  for (const edge of afterEdges) {
    const key = edgeKey(edge);
    remainingAfter.set(key, (remainingAfter.get(key) ?? 0) + 1);
  }
  const removedEdgeRaw: WorkflowEdge[] = [];
  for (const edge of beforeEdges) {
    const key = edgeKey(edge);
    const left = remainingAfter.get(key) ?? 0;
    if (left > 0) remainingAfter.set(key, left - 1);
    else removedEdgeRaw.push(edge);
  }

  const addedEdges = addedEdgeRaw.map((edge) => edgeView(edge, afterNames));
  const removedEdges = removedEdgeRaw.map((edge) => edgeView(edge, beforeNames));

  const changedFields =
    metadata.length +
    changedNodes.reduce((total, node) => total + node.fieldChanges.length + node.metaChanges.length, 0);

  const counts = {
    addedNodes: addedNodes.length,
    removedNodes: removedNodes.length,
    changedNodes: changedNodes.length,
    addedEdges: addedEdges.length,
    removedEdges: removedEdges.length,
    changedFields,
  };

  return {
    hasChanges:
      metadata.length > 0 ||
      changedNodes.length > 0 ||
      addedNodes.length > 0 ||
      removedNodes.length > 0 ||
      addedEdges.length > 0 ||
      removedEdges.length > 0,
    metadata,
    addedNodes,
    removedNodes,
    changedNodes,
    addedEdges,
    removedEdges,
    counts,
  };
}

/** Format a diff value for display. Long values are trimmed and secrets are masked. */
export function formatDiffValue(value: unknown, hidden = false): string {
  if (hidden) return '(hidden)';
  if (value === undefined || value === null || value === '') return '(not set)';
  let text: string;
  if (typeof value === 'string') {
    const escaped = value
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n')
      .replace(/\t/g, '\\t');
    text = `"${escaped}"`;
  } else if (typeof value === 'number' || typeof value === 'boolean') {
    text = String(value);
  } else {
    try {
      const json = JSON.stringify(value);
      text = json === undefined ? String(value) : json;
    } catch {
      text = String(value);
    }
  }
  if (text.length > MAX_DISPLAY_LENGTH) {
    return `${text.slice(0, MAX_DISPLAY_LENGTH - 1)}…`;
  }
  return text;
}
