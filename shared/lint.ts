import { getNodeDefFor } from './catalog';
import { isValidCronExpression, isValidTimeZone } from './schedule';
import type { FieldDef, Workflow, WorkflowNode } from './types';

export type LintSeverity = 'error' | 'warning' | 'info';

export interface LintIssue {
  id: string;
  severity: LintSeverity;
  code: string;
  message: string;
  nodeId?: string;
  nodeName?: string;
  hint?: string;
}

export interface LintSummary {
  errors: number;
  warnings: number;
  infos: number;
  total: number;
}

export interface LintOptions {
  /** Other saved workflows. Used to find Live workflows that share a public trigger path. */
  otherWorkflows?: Workflow[];
}

const SEVERITY_RANK: Record<LintSeverity, number> = { error: 0, warning: 1, info: 2 };

const PUBLIC_TRIGGER_LABELS: Record<string, string> = {
  'trigger.webhook': 'Webhook',
  'trigger.form': 'Form',
  'trigger.chat': 'Chat',
};

/** Node types that normally finish a run, so they are not flagged as dead ends. */
const ENDPOINT_TYPES = new Set(['core.respond', 'action.slack', 'action.discord']);

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/,
];

/** Config keys that hold a dedicated connection or auth setting, not a stray secret. */
const SAFE_SECRET_KEYS = new Set([
  'credentialid',
  'connectionid',
  'authtoken',
  'authheader',
  'basicusername',
  'basicpassword',
  'hmacsecret',
  'hmacheader',
  'secret',
]);

const SENSITIVE_KEY_PATTERN =
  /(api[-_]?key|apikey|auth[-_]?token|access[-_]?token|refresh[-_]?token|private[-_]?key|client[-_]?secret|token|secret|password|passwd|pwd|webhook[-_]?url|authorization|cookie)/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeDefFor(node: WorkflowNode) {
  try {
    return getNodeDefFor(node);
  } catch {
    return undefined;
  }
}

function isTriggerNode(node: WorkflowNode): boolean {
  const type = typeof node.type === 'string' ? node.type : '';
  if (type.startsWith('trigger.')) return true;
  return Boolean(safeDefFor(node)?.trigger);
}

/** Sticky notes are canvas annotations, not runnable steps. */
function isNoteNode(node: WorkflowNode): boolean {
  return node.type === 'core.note';
}

function normalizePath(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
}

function webhookMethod(node: WorkflowNode): string {
  return String(node.config?.method ?? 'POST')
    .trim()
    .toUpperCase();
}

function methodsOverlap(a: string, b: string): boolean {
  return a === 'ANY' || b === 'ANY' || a === b;
}

function pathIsValid(kind: string, path: string): boolean {
  if (!path) return false;
  if (kind === 'trigger.webhook') {
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(path)) return false;
    const segments = path.split('/');
    return segments.every((segment) => Boolean(segment) && segment !== '.' && segment !== '..');
  }
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(path);
}

function isEmptyFieldValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (isRecord(value)) return Object.keys(value).length === 0;
  return false;
}

function looseEquals(candidate: unknown, expected: unknown): boolean {
  if (candidate === expected) return true;
  if (candidate === undefined || candidate === null) return false;
  if (typeof candidate === 'object' || typeof expected === 'object') return false;
  return String(candidate) === String(expected);
}

function isFieldVisible(field: FieldDef, config: Record<string, unknown>): boolean {
  const rule = field.showIf;
  if (!rule) return true;
  const current = config[rule.key];
  if (rule.equals && rule.equals.length > 0 && !rule.equals.some((value) => looseEquals(current, value))) {
    return false;
  }
  if (rule.notEquals && rule.notEquals.some((value) => looseEquals(current, value))) {
    return false;
  }
  return true;
}

function isSensitiveKeyName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  if (!lower || SAFE_SECRET_KEYS.has(lower)) return false;
  if (lower.endsWith('env') || lower.endsWith('fieldname') || lower.endsWith('placeholder')) return false;
  return SENSITIVE_KEY_PATTERN.test(lower);
}

/** Find the first likely plain-text secret in a node config. Returns a short label or null. */
function findPossibleSecret(node: WorkflowNode): string | null {
  const seen = new WeakSet<object>();
  const visit = (value: unknown, label: string, depth: number): string | null => {
    if (depth > 8 || value === null || value === undefined) return null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      const isLiteral = trimmed.length > 0 && !trimmed.includes('{{') && trimmed !== '[redacted]';
      if (isLiteral) {
        for (const pattern of SECRET_PATTERNS) {
          if (pattern.test(trimmed)) return label || 'a field';
        }
      }
      // JSON text stored in headers/query/body strings (for example a custom API node).
      if (
        label &&
        /(headers?|query|body|params)$/i.test(label) &&
        (trimmed.startsWith('{') || trimmed.startsWith('['))
      ) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          const nested = visit(parsed, label, depth + 1);
          if (nested) return nested;
        } catch {
          // Not JSON: leave it as plain text.
        }
      }
      return null;
    }
    if (Array.isArray(value)) {
      if (seen.has(value)) return null;
      seen.add(value);
      for (const item of value) {
        if (isRecord(item)) {
          const rowName = String(item.name ?? item.key ?? '').trim();
          const rowValue = item.value;
          if (
            rowName &&
            isSensitiveKeyName(rowName) &&
            typeof rowValue === 'string' &&
            rowValue.trim().length >= 3 &&
            !rowValue.includes('{{') &&
            rowValue.trim() !== '[redacted]'
          ) {
            return `${label}.${rowName}`.replace(/^\./, '');
          }
        }
        const nested = visit(item, label, depth + 1);
        if (nested) return nested;
      }
      return null;
    }
    if (isRecord(value)) {
      if (seen.has(value)) return null;
      seen.add(value);
      for (const [key, child] of Object.entries(value)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        const childLabel = label ? `${label}.${key}` : key;
        if (
          typeof child === 'string' &&
          isSensitiveKeyName(key) &&
          child.trim().length >= 6 &&
          !child.includes('{{') &&
          child.trim() !== '[redacted]'
        ) {
          return childLabel;
        }
        if (isSensitiveKeyName(key) && typeof child === 'number' && String(child).length >= 8) {
          return childLabel;
        }
        const nested = visit(child, childLabel, depth + 1);
        if (nested) return nested;
      }
      return null;
    }
    return null;
  };

  return visit(node.config ?? {}, '', 0) ?? (node.customDef ? visit(node.customDef, 'customDef', 0) : null);
}

interface PathTrigger {
  node: WorkflowNode;
  kind: string;
  path: string;
  method: string;
}

/**
 * Check a workflow before running or publishing it. Pure and browser-safe.
 * Errors block a clean publish (the UI asks for confirmation), warnings need
 * attention, and notes are suggestions.
 */
export function lintWorkflow(workflow: Workflow, options: LintOptions = {}): LintIssue[] {
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  const edges = Array.isArray(workflow.edges) ? workflow.edges : [];
  const executableNodes = nodes.filter((node) => !isNoteNode(node));
  const order = new Map(nodes.map((node, index) => [node.id, index]));

  const collected = new Map<string, { issue: LintIssue; order: number; seq: number }>();
  let seq = 0;
  const add = (issue: LintIssue) => {
    if (collected.has(issue.id)) return;
    collected.set(issue.id, {
      issue,
      order: issue.nodeId ? order.get(issue.nodeId) ?? -1 : -1,
      seq: seq++,
    });
  };

  if (nodes.length === 0) {
    return [
      {
        id: 'empty-workflow',
        severity: 'error',
        code: 'empty-workflow',
        message: 'Workflow has no steps. Add a trigger and at least one step.',
        hint: 'Use the node library, or pick a template to start with a working flow.',
      },
    ];
  }

  if (executableNodes.length === 0) {
    return [
      {
        id: 'empty-workflow',
        severity: 'error',
        code: 'empty-workflow',
        message: 'Workflow has no runnable steps. Sticky notes do not run.',
        hint: 'Add a trigger and an action, or remove the sticky notes.',
      },
    ];
  }

  const triggers = executableNodes.filter((node) => isTriggerNode(node));
  const triggerIds = new Set(triggers.map((node) => node.id));

  // Trigger presence and state.
  if (triggers.length === 0) {
    add({
      id: 'no-trigger',
      severity: 'warning',
      code: 'no-trigger',
      message: workflow.active
        ? 'This workflow is Live but has no trigger. It can only run manually.'
        : 'No trigger found. This workflow can only run manually.',
      hint: 'Add a Manual, Webhook, Schedule, Form, or Chat trigger if the workflow should start on its own.',
    });
  }

  for (const node of triggers) {
    if (!node.disabled) continue;
    add({
      id: `disabled-trigger:${node.id}`,
      severity: 'warning',
      code: 'disabled-trigger',
      message: `Trigger “${node.name}” is disabled and will not start the workflow.`,
      nodeId: node.id,
      nodeName: node.name,
      hint: 'Enable it in the inspector, or remove it if it is not needed.',
    });
  }
  if (workflow.active && triggers.length > 0 && triggers.every((node) => node.disabled)) {
    add({
      id: 'all-triggers-disabled',
      severity: 'warning',
      code: 'all-triggers-disabled',
      message: 'This workflow is Live, but every trigger is disabled. Nothing will start it.',
      hint: 'Enable at least one trigger, or move the workflow back to Draft.',
    });
  }

  // Public trigger paths: missing, invalid, duplicates inside the flow, and clashes with other Live flows.
  const seenPaths: PathTrigger[] = [];
  for (const node of executableNodes) {
    const label = PUBLIC_TRIGGER_LABELS[node.type];
    if (!label || node.disabled) continue;
    const path = normalizePath(node.config?.path);
    if (!path) {
      add({
        id: `missing-path:${node.id}`,
        severity: 'error',
        code: 'missing-path',
        message: `${label} trigger “${node.name}” has no path.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: `Add a ${label.toLowerCase()} path in the inspector before publishing.`,
      });
      continue;
    }
    if (!pathIsValid(node.type, path)) {
      add({
        id: `invalid-path:${node.id}`,
        severity: 'error',
        code: 'invalid-path',
        message: `${label} path “${path}” has characters that do not work in a URL.`,
        nodeId: node.id,
        nodeName: node.name,
        hint:
          node.type === 'trigger.webhook'
            ? 'Use letters, digits, dots, dashes, underscores, or single slashes.'
            : 'Use letters, digits, dots, dashes, or underscores only.',
      });
      continue;
    }
    const method = node.type === 'trigger.webhook' ? webhookMethod(node) : '';
    const current: PathTrigger = { node, kind: node.type, path, method };

    for (const earlier of seenPaths) {
      if (earlier.kind !== current.kind || earlier.path !== current.path) continue;
      if (current.kind === 'trigger.webhook' && !methodsOverlap(earlier.method, current.method)) continue;
      add({
        id: `duplicate-path:${node.id}:${earlier.node.id}`,
        severity: 'error',
        code: 'duplicate-path',
        message: `${label} path “/${path}” is used twice in this workflow (also on “${earlier.node.name}”).`,
        nodeId: node.id,
        nodeName: node.name,
        hint: 'Give each trigger its own path so requests reach the right workflow.',
      });
      break;
    }
    seenPaths.push(current);

    if (workflow.active) {
      for (const other of options.otherWorkflows ?? []) {
        if (!other || other.id === workflow.id || !other.active) continue;
        for (const otherNode of other.nodes ?? []) {
          if (otherNode.type !== node.type || otherNode.disabled) continue;
          const otherPath = normalizePath(otherNode.config?.path);
          if (otherPath !== path) continue;
          if (
            node.type === 'trigger.webhook' &&
            !methodsOverlap(method, webhookMethod(otherNode))
          ) {
            continue;
          }
          add({
            id: `live-duplicate-path:${node.id}:${other.id}:${otherNode.id}`,
            severity: 'error',
            code: 'live-duplicate-path',
            message: `${label} path “/${path}” is already used by Live workflow “${other.name || 'Untitled workflow'}”.`,
            nodeId: node.id,
            nodeName: node.name,
            hint: 'Two Live workflows cannot share this path. Change one path or move one workflow to Draft.',
          });
        }
      }
    }
  }

  // Revoked public links still look Live, so warn before callers hit HTTP 410.
  for (const node of triggers) {
    if (node.disabled) continue;
    const label = PUBLIC_TRIGGER_LABELS[node.type];
    if (!label || node.config?.revoked !== true) continue;
    add({
      id: `revoked-trigger:${node.id}`,
      severity: 'warning',
      code: 'revoked-trigger',
      message: `${label} link for “${node.name}” is revoked, so callers get HTTP 410.`,
      nodeId: node.id,
      nodeName: node.name,
      hint: 'Restore the link or rotate it to a new path in the inspector when it should accept requests again.',
    });
  }

  // Duplicate step names make $('Name') read the wrong step.
  const seenNames = new Map<string, string>();
  for (const node of executableNodes) {
    const name = String(node.name ?? '').trim();
    if (!name) continue;
    const earlierId = seenNames.get(name);
    if (earlierId) {
      add({
        id: `duplicate-name:${node.id}:${earlierId}`,
        severity: 'warning',
        code: 'duplicate-name',
        message: `Step name “${name}” is used by more than one step.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: "Give each step a unique name, because $('Name') can only read one step with that name.",
      });
    } else {
      seenNames.set(name, node.id);
    }
  }

  // Schedule settings that never run or run at the wrong time.
  for (const node of executableNodes) {
    if (node.disabled || node.type !== 'trigger.schedule') continue;
    const config = isRecord(node.config) ? node.config : {};
    const frequency = String(config.frequency ?? 'minutes');
    if (frequency === 'cron' && !isValidCronExpression(config.cronExpression)) {
      add({
        id: `invalid-schedule:${node.id}`,
        severity: 'error',
        code: 'invalid-schedule',
        message: `Schedule “${node.name}” has an invalid cron expression, so it will never run.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: 'Use 5 fields (minute hour day month weekday) like 0 9 * * 1-5, or 6 fields with seconds at the front.',
      });
    }
    if (frequency === 'daily') {
      const raw = String(config.atTime ?? '09:00').trim();
      const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
      const valid = Boolean(match) && Number(match?.[1]) <= 23 && Number(match?.[2]) <= 59;
      if (!valid) {
        add({
          id: `invalid-schedule:${node.id}`,
          severity: 'error',
          code: 'invalid-schedule',
          message: `Schedule “${node.name}” has an invalid daily time “${raw}”.`,
          nodeId: node.id,
          nodeName: node.name,
          hint: 'Use 24-hour time like 09:00 or 17:30.',
        });
      }
    }
    if (frequency === 'minutes' || frequency === 'hours') {
      const interval = Number(config.interval ?? 15);
      if (!Number.isFinite(interval) || interval < 1) {
        add({
          id: `invalid-schedule:${node.id}`,
          severity: 'warning',
          code: 'invalid-schedule',
          message: `Schedule “${node.name}” has an interval below 1, so it runs every 15 minutes instead.`,
          nodeId: node.id,
          nodeName: node.name,
          hint: 'Set the interval to 1 or more.',
        });
      }
    }
  }
  const workflowZone =
    typeof workflow.settings?.timezone === 'string' ? workflow.settings.timezone.trim() : '';
  if (workflowZone && !isValidTimeZone(workflowZone)) {
    add({
      id: 'invalid-timezone',
      severity: 'warning',
      code: 'invalid-timezone',
      message: `Workflow timezone “${workflowZone}” is not valid. Schedules and date steps use local time instead.`,
      hint: 'Use an IANA timezone name such as UTC, Europe/Paris, or America/New_York.',
    });
  }

  // Lookup Table must hold a JSON object or the step fails at run time.
  for (const node of executableNodes) {
    if (node.disabled || node.type !== 'logic.lookup') continue;
    const config = isRecord(node.config) ? node.config : {};
    const raw = config.table;
    let problem: string | null = null;
    let table: unknown = raw;
    if (typeof raw === 'string') {
      if (!raw.trim()) {
        problem = 'is empty';
      } else {
        try {
          table = JSON.parse(raw);
        } catch {
          problem = 'is not valid JSON';
        }
      }
    } else if (raw === undefined || raw === null) {
      problem = 'is empty';
    }
    if (!problem && !isRecord(table)) {
      problem = 'must be a JSON object like {"US": "United States"}';
    }
    if (problem) {
      add({
        id: `invalid-lookup:${node.id}`,
        severity: 'error',
        code: 'invalid-lookup',
        message: `Lookup Table in “${node.name}” ${problem}.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: 'Use a JSON object that maps each value to a result, like {"active": "Customer"}.',
      });
    }
  }

  // Error output settings: triggers cannot use one, and a chosen error path must have a handler.
  for (const node of executableNodes) {
    if (node.disabled || node.settings?.onError !== 'errorOutput') continue;
    if (isTriggerNode(node)) {
      add({
        id: `trigger-error-output:${node.id}`,
        severity: 'warning',
        code: 'trigger-error-output',
        message: `Trigger “${node.name}” cannot use an error output.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: 'Set If this step fails to Stop or Continue on the trigger, or move error handling to a step after the trigger.',
      });
      continue;
    }
    const def = safeDefFor(node);
    if (!def || !Array.isArray(def.outputs) || def.outputs.length === 0) continue;
    const hasErrorEdge = edges.some(
      (edge) =>
        edge &&
        edge.source === node.id &&
        edge.sourceHandle === 'error' &&
        typeof edge.target === 'string' &&
        edge.target !== node.id,
    );
    if (!hasErrorEdge) {
      add({
        id: `error-output-unconnected:${node.id}`,
        severity: 'warning',
        code: 'error-output-unconnected',
        message: `Step “${node.name}” sends failures to its error output, but nothing is connected to the Error port.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: 'Connect the Error port on the canvas to a step that should run when this step fails, or choose a different If this step fails setting.',
      });
    }
  }

  // Required fields.
  for (const node of executableNodes) {
    if (node.disabled) continue;
    const def = safeDefFor(node);
    if (!def) continue;
    const config = isRecord(node.config) ? node.config : {};
    for (const field of def.fields ?? []) {
      if (!field.required) continue;
      if (PUBLIC_TRIGGER_LABELS[node.type] && field.key === 'path') continue;
      if (!isFieldVisible(field, config)) continue;
      if (!isEmptyFieldValue(config[field.key])) continue;
      add({
        id: `missing-field:${node.id}:${field.key}`,
        severity: 'error',
        code: 'missing-field',
        message: `Step “${node.name}” is missing ${field.label}.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: field.help || `Fill in ${field.label} in the inspector.`,
      });
    }
  }

  // Reachability and dead ends.
  const adjacency = new Map<string, string[]>();
  const outgoing = new Set<string>();
  for (const edge of edges) {
    if (!edge || typeof edge.source !== 'string' || typeof edge.target !== 'string') continue;
    outgoing.add(edge.source);
    const list = adjacency.get(edge.source) ?? [];
    list.push(edge.target);
    adjacency.set(edge.source, list);
  }

  let reachable = new Set<string>();
  if (triggers.length > 0) {
    const queue = triggers.map((node) => node.id);
    const visited = new Set<string>(queue);
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const next of adjacency.get(current) ?? []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    reachable = visited;

    if (executableNodes.length > 1) {
      for (const node of executableNodes) {
        if (triggerIds.has(node.id) || node.disabled) continue;
        if (reachable.has(node.id)) continue;
        add({
          id: `orphan-node:${node.id}`,
          severity: 'warning',
          code: 'orphan-node',
          message: `Step “${node.name}” is not connected to a trigger.`,
          nodeId: node.id,
          nodeName: node.name,
          hint: 'Connect it to the flow, or remove it if it is not needed.',
        });
      }
    }

    for (const node of executableNodes) {
      if (triggerIds.has(node.id) || node.disabled) continue;
      if (!reachable.has(node.id)) continue;
      if (ENDPOINT_TYPES.has(node.type)) continue;
      const def = safeDefFor(node);
      if (!def || !Array.isArray(def.outputs) || def.outputs.length === 0) continue;
      if (outgoing.has(node.id)) continue;
      add({
        id: `dead-end:${node.id}`,
        severity: 'info',
        code: 'dead-end',
        message: `Step “${node.name}” has no next step.`,
        nodeId: node.id,
        nodeName: node.name,
        hint: 'This is fine if the workflow ends here. Otherwise, connect it to the next step.',
      });
    }
  }

  // Likely secrets typed in ordinary fields.
  for (const node of executableNodes) {
    if (node.disabled) continue;
    const where = findPossibleSecret(node);
    if (!where) continue;
    add({
      id: `possible-secret:${node.id}`,
      severity: 'warning',
      code: 'possible-secret',
      message: `Possible secret in “${node.name}” (${where}).`,
      nodeId: node.id,
      nodeName: node.name,
      hint: 'Move keys and tokens to Connections or a credential field so they stay masked and are not saved in plain text.',
    });
  }

  return [...collected.values()]
    .sort((a, b) => {
      const severity = SEVERITY_RANK[a.issue.severity] - SEVERITY_RANK[b.issue.severity];
      if (severity !== 0) return severity;
      if (a.order !== b.order) return a.order - b.order;
      return a.seq - b.seq;
    })
    .map((entry) => entry.issue);
}

/** Count issues by severity for badges and preflight dialogs. */
export function summarizeLint(issues: LintIssue[]): LintSummary {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  for (const issue of issues) {
    if (issue.severity === 'error') errors += 1;
    else if (issue.severity === 'warning') warnings += 1;
    else infos += 1;
  }
  return { errors, warnings, infos, total: issues.length };
}

/** Plain-text report used by the Copy report button. */
export function formatLintReport(workflowName: string, issues: LintIssue[]): string {
  const summary = summarizeLint(issues);
  const safeName = String(workflowName || 'Untitled workflow')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  const lines = [
    `Terressamation workflow checks — ${safeName}`,
    `Errors: ${summary.errors} · Warnings: ${summary.warnings} · Notes: ${summary.infos}`,
  ];
  if (issues.length === 0) {
    lines.push('No issues found. This workflow looks ready.');
    return lines.join('\n');
  }
  for (const issue of issues) {
    const where = issue.nodeName ? ` (step: ${issue.nodeName})` : '';
    const hint = issue.hint ? ` Hint: ${issue.hint}` : '';
    lines.push(`[${issue.severity.toUpperCase()}] ${issue.message}${where}${hint}`);
  }
  return lines.join('\n');
}
