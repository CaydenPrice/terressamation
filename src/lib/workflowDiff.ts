import type {
  Workflow,
  WorkflowEdge,
  WorkflowInput,
  WorkflowNode,
  WorkflowSettings,
} from '../../shared/types';
import { getNodeType, newId } from '../../shared/catalog';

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
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const NODE_META_KEYS = new Set(['name', 'type', 'disabled', 'notes', 'customDef', 'settings']);
const WORKFLOW_DETAIL_KEYS = new Set(['name', 'description', 'active', 'tags']);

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

/* -------------------------- Selective restore --------------------------- */

function cloneValue<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (value === null || typeof value !== 'object') return value;
  const objectValue = value as object;
  if (seen.has(objectValue)) return seen.get(objectValue) as T;
  if (Array.isArray(value)) {
    const next: unknown[] = [];
    seen.set(objectValue, next);
    for (const item of value) next.push(cloneValue(item, seen));
    return next as T;
  }
  const next: Record<string, unknown> = {};
  seen.set(objectValue, next);
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(key)) continue;
    next[key] = cloneValue(entry, seen);
  }
  return next as T;
}

function cloneWorkflow(workflow: Workflow): Workflow {
  return {
    ...workflow,
    name: workflow.name ?? '',
    description: workflow.description ?? '',
    nodes: (Array.isArray(workflow.nodes) ? workflow.nodes : []).map((node) => cloneValue(node)),
    edges: (Array.isArray(workflow.edges) ? workflow.edges : []).map((edge) => cloneValue(edge)),
    tags: Array.isArray(workflow.tags) ? [...workflow.tags] : [],
    settings: isRecord(workflow.settings) ? cloneValue(workflow.settings) : {},
  };
}

function findNode(workflow: Workflow, nodeId: string): WorkflowNode | undefined {
  return (Array.isArray(workflow.nodes) ? workflow.nodes : []).find((node) => node.id === nodeId);
}

/**
 * Restore one config field on a step from an earlier version. If the field did
 * not exist in that version, it is removed from the current config. Position
 * and all other fields stay as they are now.
 */
export function restoreField(current: Workflow, version: Workflow, nodeId: string, key: string): Workflow {
  if (!key || UNSAFE_KEYS.has(key)) return current;
  const oldNode = findNode(version, nodeId);
  const currentNode = findNode(current, nodeId);
  if (!oldNode || !currentNode) return current;
  const next = cloneWorkflow(current);
  const target = findNode(next, nodeId);
  if (!target) return current;
  const oldConfig = isRecord(oldNode.config) ? oldNode.config : {};
  const nextConfig: Record<string, unknown> = isRecord(target.config) ? cloneValue(target.config) : {};
  if (Object.prototype.hasOwnProperty.call(oldConfig, key) && oldConfig[key] !== undefined) {
    nextConfig[key] = cloneValue(oldConfig[key]);
  } else {
    delete nextConfig[key];
  }
  target.config = nextConfig;
  return next;
}

/**
 * Restore one metadata property on a step (name, type, disabled, notes,
 * customDef, whole settings, or a single `settings.<key>` value). Position is
 * not changed.
 */
export function restoreNodeMeta(
  current: Workflow,
  version: Workflow,
  nodeId: string,
  key: string,
): Workflow {
  if (!key || UNSAFE_KEYS.has(key)) return current;
  const isSetting = key.startsWith('settings.');
  const settingKey = isSetting ? key.slice('settings.'.length) : '';
  if (isSetting ? !settingKey || UNSAFE_KEYS.has(settingKey) : !NODE_META_KEYS.has(key)) return current;
  const oldNode = findNode(version, nodeId);
  const currentNode = findNode(current, nodeId);
  if (!oldNode || !currentNode) return current;
  const next = cloneWorkflow(current);
  const target = findNode(next, nodeId);
  if (!target) return current;

  if (isSetting) {
    const oldSettings = isRecord(oldNode.settings) ? oldNode.settings : {};
    const nextSettings: Record<string, unknown> = isRecord(target.settings) ? cloneValue(target.settings) : {};
    if (Object.prototype.hasOwnProperty.call(oldSettings, settingKey) && oldSettings[settingKey] !== undefined) {
      nextSettings[settingKey] = cloneValue(oldSettings[settingKey]);
    } else {
      delete nextSettings[settingKey];
    }
    if (Object.keys(nextSettings).length > 0) target.settings = nextSettings as WorkflowNode['settings'];
    else delete target.settings;
    return next;
  }

  switch (key) {
    case 'name':
      target.name = typeof oldNode.name === 'string' && oldNode.name ? oldNode.name : oldNode.id || target.name;
      break;
    case 'type':
      if (typeof oldNode.type === 'string' && oldNode.type) target.type = oldNode.type;
      break;
    case 'disabled':
      if (oldNode.disabled) target.disabled = true;
      else delete target.disabled;
      break;
    case 'notes':
      if (typeof oldNode.notes === 'string' && oldNode.notes.length > 0) target.notes = oldNode.notes;
      else delete target.notes;
      break;
    case 'customDef':
      if (oldNode.customDef !== undefined) target.customDef = cloneValue(oldNode.customDef);
      else delete target.customDef;
      break;
    case 'settings':
      if (isRecord(oldNode.settings) && Object.keys(oldNode.settings).length > 0) {
        target.settings = cloneValue(oldNode.settings) as WorkflowNode['settings'];
      } else {
        delete target.settings;
      }
      break;
  }
  return next;
}

/** Restore one workflow detail or setting (`settings.timezone`, etc.). */
export function restoreDetail(current: Workflow, version: Workflow, key: string): Workflow {
  if (!key || UNSAFE_KEYS.has(key)) return current;
  const isSetting = key.startsWith('settings.');
  const settingKey = isSetting ? key.slice('settings.'.length) : '';
  if (isSetting ? !settingKey || UNSAFE_KEYS.has(settingKey) : !WORKFLOW_DETAIL_KEYS.has(key)) {
    return current;
  }
  const next = cloneWorkflow(current);
  if (isSetting) {
    const oldSettings = isRecord(version.settings) ? version.settings : {};
    const nextSettings: Record<string, unknown> = isRecord(next.settings) ? cloneValue(next.settings) : {};
    if (Object.prototype.hasOwnProperty.call(oldSettings, settingKey) && oldSettings[settingKey] !== undefined) {
      nextSettings[settingKey] = cloneValue(oldSettings[settingKey]);
    } else {
      delete nextSettings[settingKey];
    }
    next.settings = nextSettings as WorkflowSettings;
    return next;
  }
  switch (key) {
    case 'name':
      next.name = typeof version.name === 'string' ? version.name : '';
      break;
    case 'description':
      next.description = typeof version.description === 'string' ? version.description : '';
      break;
    case 'active':
      next.active = Boolean(version.active);
      break;
    case 'tags':
      next.tags = Array.isArray(version.tags) ? cloneValue([...version.tags]) : [];
      break;
  }
  return next;
}

/**
 * Restore a whole step. A step that exists in the version is replaced from the
 * saved copy (the current canvas position is kept). A removed step comes back
 * with saved links whose two ends exist. A step added since the version is
 * removed along with its links.
 */
export function restoreStep(current: Workflow, version: Workflow, nodeId: string): Workflow {
  if (!nodeId) return current;
  const currentNodes = Array.isArray(current.nodes) ? current.nodes : [];
  const versionNode = findNode(version, nodeId);
  const currentIndex = currentNodes.findIndex((node) => node.id === nodeId);
  if (!versionNode && currentIndex < 0) return current;
  const next = cloneWorkflow(current);

  if (versionNode) {
    const restoredNode = cloneValue(versionNode);
    if (currentIndex >= 0) {
      const currentPosition = next.nodes[currentIndex]?.position;
      if (currentPosition) restoredNode.position = cloneValue(currentPosition);
      next.nodes[currentIndex] = restoredNode;
    } else {
      next.nodes.push(restoredNode);
      const nodeIds = new Set(next.nodes.map((node) => node.id));
      const seenEdges = new Set(next.edges.map((edge) => edgeKey(edge)));
      const usedEdgeIds = new Set(next.edges.map((edge) => edge.id));
      for (const oldEdge of Array.isArray(version.edges) ? version.edges : []) {
        if (oldEdge.source !== nodeId && oldEdge.target !== nodeId) continue;
        if (!nodeIds.has(oldEdge.source) || !nodeIds.has(oldEdge.target)) continue;
        const key = edgeKey(oldEdge);
        if (seenEdges.has(key)) continue;
        const edge = cloneValue(oldEdge);
        if (usedEdgeIds.has(edge.id)) edge.id = newId('edge');
        usedEdgeIds.add(edge.id);
        seenEdges.add(key);
        next.edges.push(edge);
      }
    }
  } else {
    next.nodes = next.nodes.filter((node) => node.id !== nodeId);
    next.edges = next.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId);
  }
  return next;
}

/**
 * Build the save patch used after a selective restore. Empty timezone, error
 * workflow, and zero timeout are sent explicitly so the store clears them
 * instead of keeping the old values.
 */
export function workflowSavePatch(workflow: Workflow): Partial<WorkflowInput> {
  const rawSettings = isRecord(workflow.settings) ? workflow.settings : {};
  const timezone = typeof rawSettings.timezone === 'string' ? rawSettings.timezone.trim() : '';
  const errorWorkflowId =
    typeof rawSettings.errorWorkflowId === 'string' ? rawSettings.errorWorkflowId.trim() : '';
  const timeoutValue = rawSettings.timeoutMs;
  const timeoutMs =
    typeof timeoutValue === 'number' && Number.isFinite(timeoutValue) && timeoutValue >= 1000 && timeoutValue <= 600000
      ? timeoutValue
      : 0;
  return {
    name: workflow.name ?? '',
    description: workflow.description ?? '',
    active: Boolean(workflow.active),
    tags: Array.isArray(workflow.tags) ? [...workflow.tags] : [],
    settings: {
      errorMode: rawSettings.errorMode === 'continue' ? 'continue' : 'stop',
      timezone,
      errorWorkflowId,
      timeoutMs,
    },
    nodes: cloneValue(Array.isArray(workflow.nodes) ? workflow.nodes : []),
    edges: cloneValue(Array.isArray(workflow.edges) ? workflow.edges : []),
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
