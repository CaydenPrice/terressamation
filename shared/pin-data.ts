import type { Item, WorkflowNode } from './types';

/** Pinned test data is a small, JSON-only mock output stored on a workflow node. */
export const PINNED_MAX_ITEMS = 100;
export const PINNED_MAX_BYTES = 256 * 1024;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 32;

export type PinnedDataResult =
  | { ok: true; value: Item[] }
  | { ok: false; error: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

class PinJsonError extends Error {}

function cloneJson(value: unknown, depth: number, seen: Set<object>): unknown {
  if (depth > MAX_DEPTH) throw new PinJsonError('Pinned data is nested too deeply.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new PinJsonError('Pinned data must contain only JSON values.');
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new PinJsonError('Pinned data cannot contain loops.');
    seen.add(value);
    const out = value.map((entry) => cloneJson(entry, depth + 1, seen));
    seen.delete(value);
    return out;
  }
  if (isPlainRecord(value)) {
    if (seen.has(value)) throw new PinJsonError('Pinned data cannot contain loops.');
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (DANGEROUS_KEYS.has(key) || entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') {
        continue;
      }
      Object.defineProperty(out, key, {
        value: cloneJson(entry, depth + 1, seen),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    seen.delete(value);
    return out;
  }
  throw new PinJsonError('Pinned data must contain only JSON values.');
}

function byteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return text.length;
}

/** Check and clone mock output items. Returns a friendly error when the data is not usable. */
export function validatePinnedData(value: unknown): PinnedDataResult {
  if (!Array.isArray(value)) {
    return { ok: false, error: 'Pinned data must be a list of output items.' };
  }
  if (value.length > PINNED_MAX_ITEMS) {
    return { ok: false, error: `Pinned data can hold at most ${PINNED_MAX_ITEMS} items.` };
  }
  const items: Item[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index];
    if (!isPlainRecord(entry) || !isPlainRecord(entry.json)) {
      return { ok: false, error: `Pinned data item ${index + 1} must be an object with a "json" object.` };
    }
    try {
      const json = cloneJson(entry.json, 0, new Set<object>()) as Record<string, unknown>;
      items.push({ json });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Pinned data must contain only JSON values.';
      return { ok: false, error: message };
    }
  }
  let serialized = '';
  try {
    serialized = JSON.stringify(items);
  } catch {
    return { ok: false, error: 'Pinned data must contain only JSON values.' };
  }
  if (byteLength(serialized) > PINNED_MAX_BYTES) {
    return { ok: false, error: 'Pinned data is too large (max 256 KB). Use fewer items or smaller values.' };
  }
  return { ok: true, value: items };
}

/** Defensive loader/saver helper: invalid or oversized pinned data is dropped, never thrown. */
export function normalizePinnedData(value: unknown): Item[] | undefined {
  if (value === undefined || value === null) return undefined;
  const result = validatePinnedData(value);
  return result.ok ? result.value : undefined;
}

/** Clone already-trusted output items for pinning. Returns undefined when invalid. */
export function clonePinnedItems(value: unknown): Item[] | undefined {
  return normalizePinnedData(value);
}

export function isNodePinned(node: Pick<WorkflowNode, 'pinnedData'> | null | undefined): boolean {
  return Array.isArray(node?.pinnedData);
}
