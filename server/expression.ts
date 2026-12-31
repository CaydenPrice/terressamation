import type { ExecutionMode } from '../shared/types';

export interface ExpressionContext {
  $json: Record<string, unknown>;
  $node: Record<string, { json: Record<string, unknown>; all?: Record<string, unknown>[] }>;
  $vars: Record<string, string>;
  $now: string;
  $today: string;
  $itemIndex: number;
  $workflow: { id: string; name: string };
  $execution: { id: string; mode: ExecutionMode };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createExpressionContext(params: {
  json?: Record<string, unknown>;
  index?: number;
  nodes?: Record<string, { json: Record<string, unknown>; all?: Record<string, unknown>[] }>;
  vars?: Record<string, string>;
  workflow?: { id: string; name: string };
  execution?: { id: string; mode: ExecutionMode };
  now?: Date;
}): ExpressionContext {
  const date = params.now ?? new Date();
  return {
    $json: params.json ?? {},
    $node: params.nodes ?? {},
    $vars: params.vars ?? {},
    $now: date.toISOString(),
    $today: date.toISOString().slice(0, 10),
    $itemIndex: params.index ?? 0,
    $workflow: params.workflow ?? { id: 'workflow', name: 'Workflow' },
    $execution: params.execution ?? { id: 'execution', mode: 'manual' },
  };
}

/** A string that is one expression keeps its raw value; anything else is interpolated. */
export function fullExpressionSource(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{{') || !trimmed.endsWith('}}')) return null;
  const inner = trimmed.slice(2, -2);
  if (!inner.trim() || inner.includes('{{') || inner.includes('}}')) return null;
  return inner;
}

function expressionError(source: string, err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  const short = source.replace(/\s+/g, ' ').trim();
  return new Error(`Expression error in "{{ ${short.length > 90 ? `${short.slice(0, 89)}…` : short} }}": ${message}`);
}

function evaluateCompiled(source: string, ctx: ExpressionContext): unknown {
  let fn: (...args: unknown[]) => unknown;
  try {
    fn = new Function(
      '$json',
      '$node',
      '$vars',
      '$now',
      '$today',
      '$itemIndex',
      '$workflow',
      '$execution',
      `"use strict"; return (${source});`,
    ) as (...args: unknown[]) => unknown;
  } catch (err) {
    throw expressionError(source, err);
  }
  try {
    return fn(ctx.$json, ctx.$node, ctx.$vars, ctx.$now, ctx.$today, ctx.$itemIndex, ctx.$workflow, ctx.$execution);
  } catch (err) {
    throw expressionError(source, err);
  }
}

export function stringifyValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  if (value instanceof Date) return value.toISOString();
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function resolveString(text: string, ctx: ExpressionContext): unknown {
  if (!text.includes('{{')) return text;
  const full = fullExpressionSource(text);
  if (full !== null) {
    // A full expression can legitimately return undefined.
    return evaluateCompiled(full, ctx);
  }
  return text.replace(/\{\{([\s\S]+?)\}\}/g, (_match, source: string) => {
    if (!source.trim()) return '';
    return stringifyValue(evaluateCompiled(source, ctx));
  });
}

/** Resolve strings, arrays, and plain objects recursively. Other values pass through. */
export function resolveValue(value: unknown, ctx: ExpressionContext): unknown {
  if (typeof value === 'string') return resolveString(value, ctx);
  if (Array.isArray(value)) return value.map((entry) => resolveValue(entry, ctx));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      // Never let workflow config keys change object prototypes.
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      Object.defineProperty(out, key, {
        value: resolveValue(entry, ctx),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

/** Resolve a string expression and coerce the result back to text. */
export function resolveText(value: unknown, ctx: ExpressionContext): string {
  const resolved = typeof value === 'string' ? resolveString(value, ctx) : value;
  return stringifyValue(resolved);
}
