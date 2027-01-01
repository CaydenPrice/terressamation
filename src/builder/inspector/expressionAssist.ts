import { createExpressionContext, resolveString, stringifyValue } from '../../../server/expression';

export type ExpressionSuggestionKind = 'root' | 'variable' | 'node';

export interface ExpressionSuggestion {
  label: string;
  detail: string;
  kind: ExpressionSuggestionKind;
  /** Extra text used for filtering, such as the bare variable name. */
  keywords?: string[];
}

export interface ExpressionSuggestionContext {
  variableNames?: string[];
  nodeNames?: string[];
}

export interface ExpressionSuggestionResult {
  inExpression: boolean;
  items: ExpressionSuggestion[];
  replaceStart: number;
  replaceEnd: number;
}

export interface AppliedExpressionSuggestion {
  text: string;
  caret: number;
}

export interface ExpressionPreviewOptions {
  variables?: Record<string, string>;
  nodeNames?: string[];
  sample?: Record<string, unknown>;
  now?: Date;
}

export interface ExpressionPreview {
  ok: boolean;
  display: string;
  error?: string;
  raw?: unknown;
}

export const EXPRESSION_ROOTS: ExpressionSuggestion[] = [
  { label: '$json', detail: 'Input data from the previous step', kind: 'root' },
  { label: '$node', detail: 'Output from a named step', kind: 'root' },
  { label: '$vars', detail: 'Workspace variables', kind: 'root' },
  { label: '$now', detail: 'Current date and time (ISO 8601)', kind: 'root' },
  { label: '$today', detail: 'Current date (YYYY-MM-DD)', kind: 'root' },
  { label: '$workflow', detail: 'Workflow id and name', kind: 'root' },
  { label: '$execution', detail: 'Execution id and mode', kind: 'root' },
  { label: '$itemIndex', detail: 'Index of the current item', kind: 'root' },
  { label: '$if', detail: '$if(condition, value if true, value if false)', kind: 'root' },
  { label: '$max', detail: '$max(date1, date2, …) picks the latest date', kind: 'root' },
  { label: '$min', detail: '$min(date1, date2, …) picks the earliest date', kind: 'root' },
];

export const SAMPLE_EXPRESSION_DATA: Record<string, unknown> = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  subject: 'Hello from Terressamation',
  message: 'Sample text for previews',
  count: 3,
  status: 'new',
};

const MAX_SUGGESTIONS = 30;
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FRAGMENT_CHAR_RE = /[A-Za-z0-9_$.\[\]()"'-]/;

function clampCaret(text: string, caret: number): number {
  if (!Number.isFinite(caret)) return text.length;
  return Math.max(0, Math.min(text.length, Math.trunc(caret)));
}

function variableReference(name: string): string {
  return IDENTIFIER_RE.test(name) ? `$vars.${name}` : `$vars[${JSON.stringify(name)}]`;
}

function nodeReference(name: string): string {
  return `$node[${JSON.stringify(name)}].json`;
}

function buildItems(context: ExpressionSuggestionContext): ExpressionSuggestion[] {
  const items: ExpressionSuggestion[] = [...EXPRESSION_ROOTS];
  const seen = new Set(items.map((item) => item.label));

  for (const rawName of context.variableNames ?? []) {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name) continue;
    const label = variableReference(name);
    if (seen.has(label)) continue;
    seen.add(label);
    items.push({ label, detail: `Value of the ${name} variable`, kind: 'variable', keywords: [name] });
  }

  for (const rawName of context.nodeNames ?? []) {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name) continue;
    const label = nodeReference(name);
    if (seen.has(label)) continue;
    seen.add(label);
    items.push({ label, detail: `Output from the ${name} step`, kind: 'node' });
  }

  return items;
}

/**
 * Find autocomplete suggestions for text at a caret position. Suggestions open
 * inside an unclosed `{{ ... }}` expression, or anywhere when `allowOutside` is
 * set (Ctrl/Cmd+Space).
 */
export function getExpressionSuggestions(
  text: string,
  caret: number,
  context: ExpressionSuggestionContext = {},
  options: { allowOutside?: boolean } = {},
): ExpressionSuggestionResult {
  const value = typeof text === 'string' ? text : '';
  const safeCaret = clampCaret(value, caret);
  const before = value.slice(0, safeCaret);
  const open = before.lastIndexOf('{{');
  const close = before.lastIndexOf('}}');
  const inExpression = open !== -1 && open > close;

  if (!inExpression) {
    if (!options.allowOutside) {
      return { inExpression: false, items: [], replaceStart: safeCaret, replaceEnd: safeCaret };
    }
    const items = buildItems(context).slice(0, MAX_SUGGESTIONS);
    return { inExpression: false, items, replaceStart: safeCaret, replaceEnd: safeCaret };
  }

  const afterOpen = before.slice(open + 2);
  let fragmentStart = afterOpen.length;
  while (fragmentStart > 0 && FRAGMENT_CHAR_RE.test(afterOpen[fragmentStart - 1])) {
    fragmentStart -= 1;
  }
  const fragment = afterOpen.slice(fragmentStart);
  const query = fragment.toLowerCase();
  const variableQuery = query.startsWith('$vars.') ? query.slice('$vars.'.length) : null;
  const replaceStart = open + 2 + fragmentStart;
  const matches = (item: ExpressionSuggestion): boolean => {
    if (!query) return true;
    if (item.label.toLowerCase().startsWith(query)) return true;
    if (item.kind === 'variable' && variableQuery !== null) {
      return (item.keywords ?? []).some((keyword) => keyword.toLowerCase().startsWith(variableQuery));
    }
    return false;
  };
  const items = buildItems(context).filter(matches).slice(0, MAX_SUGGESTIONS);

  return { inExpression: true, items, replaceStart, replaceEnd: safeCaret };
}

/**
 * Replace the fragment covered by a suggestion result with the chosen label.
 * Unclosed expressions are closed with `}}` and the caret stays inside them.
 */
export function applyExpressionSuggestion(
  text: string,
  suggestion: ExpressionSuggestion,
  result: ExpressionSuggestionResult,
): AppliedExpressionSuggestion {
  const value = typeof text === 'string' ? text : '';
  const start = Math.max(0, Math.min(value.length, result.replaceStart));
  const end = Math.max(start, Math.min(value.length, result.replaceEnd));

  if (!result.inExpression) {
    const insert = `{{ ${suggestion.label} }}`;
    const next = `${value.slice(0, start)}${insert}${value.slice(end)}`;
    return { text: next, caret: start + insert.length };
  }

  const before = value.slice(0, start);
  const after = value.slice(end);
  const inserted = `${before}${suggestion.label}${after}`;
  const caret = start + suggestion.label.length;
  const tail = value.slice(end);
  if (tail.includes('}}')) {
    return { text: inserted, caret };
  }
  return { text: `${inserted} }}`, caret };
}

/* ------------------------------ Insert pills ------------------------------ */

export type ExpressionPillKind = 'json' | 'variable' | 'node';

export interface ExpressionPillToken {
  id: string;
  /** Short text shown on the chip. */
  label: string;
  /** Full `{{ ... }}` expression inserted into the field. */
  expression: string;
  kind: ExpressionPillKind;
  title: string;
}

export interface ExpressionPillResult {
  tokens: ExpressionPillToken[];
  hiddenVariables: number;
  hiddenNodes: number;
}

export interface ExpressionPillOptions {
  maxVariables?: number;
  maxNodes?: number;
}

const DEFAULT_MAX_PILL_VARIABLES = 8;
const DEFAULT_MAX_PILL_NODES = 8;
const MAX_EXPRESSION_INSERT_LENGTH = 200;
const DROPPED_JSON_EXPRESSION_RE = /^\{\{\s*\$json\s*\}\}$/;
const DROPPED_VARIABLE_EXPRESSION_RE = /^\{\{\s*\$vars\.[A-Za-z_][A-Za-z0-9_]*\s*\}\}$/;
const DROPPED_NODE_EXPRESSION_RE = /^\{\{\s*\$node\[("(?:[^"\\]|\\.)*")\]\.json\s*\}\}$/;

/**
 * Build the data chips shown above an expression field. Always includes `$json`,
 * followed by safe workspace variables and step references. Invalid names are
 * skipped and the list is capped so the inspector stays compact.
 */
export function expressionTokens(
  context: ExpressionSuggestionContext = {},
  options: ExpressionPillOptions = {},
): ExpressionPillResult {
  const maxVariables = Math.max(0, Math.trunc(options.maxVariables ?? DEFAULT_MAX_PILL_VARIABLES));
  const maxNodes = Math.max(0, Math.trunc(options.maxNodes ?? DEFAULT_MAX_PILL_NODES));
  const tokens: ExpressionPillToken[] = [
    {
      id: 'json',
      label: '$json',
      expression: '{{ $json }}',
      kind: 'json',
      title: 'Insert $json (input data from the previous step)',
    },
  ];
  const seen = new Set(tokens.map((token) => token.expression));

  const variableNames: string[] = [];
  const seenVariables = new Set<string>();
  for (const rawName of context.variableNames ?? []) {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!IDENTIFIER_RE.test(name) || seenVariables.has(name)) continue;
    seenVariables.add(name);
    variableNames.push(name);
  }
  let addedVariables = 0;
  for (const name of variableNames) {
    if (addedVariables >= maxVariables) break;
    const reference = variableReference(name);
    const expression = `{{ ${reference} }}`;
    if (seen.has(expression)) continue;
    seen.add(expression);
    tokens.push({
      id: `variable:${name}`,
      label: reference,
      expression,
      kind: 'variable',
      title: `Insert ${reference} (value of the ${name} variable)`,
    });
    addedVariables += 1;
  }

  const nodeNames: string[] = [];
  const seenNodes = new Set<string>();
  for (const rawName of context.nodeNames ?? []) {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || seenNodes.has(name)) continue;
    seenNodes.add(name);
    nodeNames.push(name);
  }
  let addedNodes = 0;
  for (const name of nodeNames) {
    if (addedNodes >= maxNodes) break;
    const reference = nodeReference(name);
    const expression = `{{ ${reference} }}`;
    if (seen.has(expression)) continue;
    seen.add(expression);
    tokens.push({
      id: `node:${name}`,
      label: reference,
      expression,
      kind: 'node',
      title: `Insert ${reference} (output from the ${name} step)`,
    });
    addedNodes += 1;
  }

  return {
    tokens,
    hiddenVariables: Math.max(0, variableNames.length - addedVariables),
    hiddenNodes: Math.max(0, nodeNames.length - addedNodes),
  };
}

/** Insert an expression at the selection (or append at the end) with clean spacing. */
export function insertExpressionAt(
  value: string,
  selectionStart: number | null | undefined,
  selectionEnd: number | null | undefined,
  expression: string,
): AppliedExpressionSuggestion {
  const current = typeof value === 'string' ? value : '';
  const insert = typeof expression === 'string' ? expression.trim() : '';
  const fallbackCaret = clampCaret(current, selectionStart ?? current.length);
  if (!insert) return { text: current, caret: fallbackCaret };
  const start = fallbackCaret;
  const rawEnd = selectionEnd === null || selectionEnd === undefined ? start : selectionEnd;
  const end = Math.max(start, clampCaret(current, rawEnd));
  const before = current.slice(0, start);
  const after = current.slice(end);
  const leading = before.length > 0 && !/\s$/.test(before) && !/[([{]$/.test(before) ? ' ' : '';
  const trailing = after.length > 0 && !/^\s/.test(after) && !/^[,.;:!?)\]}%]/.test(after) ? ' ' : '';
  const text = `${before}${leading}${insert}${trailing}${after}`;
  const caret = before.length + leading.length + insert.length + trailing.length;
  return { text, caret };
}

/** True when dropped text is one of the plain expression tokens built by the pills. */
export function isDroppedExpressionToken(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const value = text.trim();
  if (!value || value.length > MAX_EXPRESSION_INSERT_LENGTH) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  if (DROPPED_JSON_EXPRESSION_RE.test(value)) return true;
  if (DROPPED_VARIABLE_EXPRESSION_RE.test(value)) return true;
  const nodeMatch = DROPPED_NODE_EXPRESSION_RE.exec(value);
  if (!nodeMatch) return false;
  try {
    const parsed = JSON.parse(nodeMatch[1]) as unknown;
    return typeof parsed === 'string' && parsed.trim().length > 0;
  } catch {
    return false;
  }
}

/** True when the field text contains the start of an expression. */
export function hasExpressionSyntax(text: string): boolean {
  return typeof text === 'string' && text.includes('{{');
}

/**
 * Evaluate a field's `{{ ... }}` expressions with sample data using the same
 * safe interpreter as workflow runs. Never evaluates JavaScript source.
 */
export function previewExpression(
  text: string,
  options: ExpressionPreviewOptions = {},
): ExpressionPreview | null {
  if (typeof text !== 'string' || !text.includes('{{')) return null;

  const opens = (text.match(/\{\{/g) ?? []).length;
  const closes = (text.match(/\}\}/g) ?? []).length;
  if (opens > closes) {
    return { ok: false, display: '', error: 'Expression is missing a closing }}.' };
  }
  if (closes > opens) {
    return { ok: false, display: '', error: 'Expression has an extra closing }}.' };
  }

  const nodes: Record<string, { json: Record<string, unknown>; all?: Record<string, unknown>[] }> = {};
  for (const name of options.nodeNames ?? []) {
    const clean = name.trim();
    if (!clean) continue;
    nodes[clean] = { json: { value: 'Sample step output', count: 1 }, all: [{ value: 'Sample step output', count: 1 }] };
  }

  const context = createExpressionContext({
    json: options.sample ?? SAMPLE_EXPRESSION_DATA,
    vars: options.variables ?? {},
    nodes,
    workflow: { id: 'preview', name: 'Preview workflow' },
    execution: { id: 'preview', mode: 'manual' },
    now: options.now ?? new Date(),
  });

  try {
    const raw = resolveString(text, context);
    let display: string;
    if (raw === undefined) display = '(empty)';
    else if (raw === null) display = 'null';
    else if (typeof raw === 'string') display = raw === '' ? '(empty string)' : raw;
    else display = stringifyValue(raw);
    if (display.length > 500) display = `${display.slice(0, 499)}…`;
    return { ok: true, display, raw };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, display: '', error: message };
  }
}
