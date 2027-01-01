/**
 * Helpers for showing run output as a table or a schema next to JSON.
 * Pure functions only: safe to use on the server, in tests, and in the browser.
 */

export type SchemaType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' | 'mixed';

export interface SchemaNode {
  name?: string;
  type: SchemaType;
  /** Short display value for primitives. */
  sample?: string;
  /** Number of items for arrays. */
  count?: number;
  children?: SchemaNode[];
  /** Depth limit or very wide objects were cut short. */
  truncated?: boolean;
}

export interface TableData {
  columns: string[];
  rows: Array<Record<string, string>>;
  /** Columns found before the column cap. */
  totalColumns: number;
}

export const MAX_TABLE_COLUMNS = 30;
export const MAX_TABLE_ROWS = 200;
export const MAX_SCHEMA_DEPTH = 6;
export const MAX_SCHEMA_FIELDS = 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isItem(value: unknown): value is { json: unknown } {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === 'json';
}

/** True when every non-empty entry is an array of `{ json }` items (engine output by handle). */
function isItemsByHandle(value: Record<string, unknown>): boolean {
  const entries = Object.values(value);
  if (entries.length === 0) return false;
  let sawItems = false;
  for (const entry of entries) {
    if (!Array.isArray(entry)) return false;
    for (const item of entry) {
      if (!isRecord(item) || !('json' in item)) return false;
      sawItems = true;
    }
  }
  if (sawItems) return true;
  // An empty engine output by handle (for example `{ main: [] }`) has no rows.
  // A single empty array field in a plain object (for example `{ tags: [] }`) is a row.
  return 'main' in value || Object.keys(value).length > 1;
}

function rowFromItem(item: unknown): Record<string, unknown> | null {
  if (item === null || item === undefined) return null;
  if (isItem(item)) {
    const json = item.json;
    if (isRecord(json)) return json;
    if (json === null || json === undefined) return null;
    if (Array.isArray(json)) return { value: json };
    return { value: json };
  }
  if (isRecord(item)) return item;
  if (Array.isArray(item)) return { value: item };
  return { value: item };
}

/**
 * Turn engine output into table rows.
 * Accepts `Item[]` (`[{ json: {...} }]`), `ItemsByHandle` (`{ main: [...] }`),
 * a plain array of objects, a single object, or a primitive.
 */
export function extractRows(output: unknown): Array<Record<string, unknown>> {
  if (output === null || output === undefined) return [];

  if (Array.isArray(output)) {
    return output
      .map(rowFromItem)
      .filter((row): row is Record<string, unknown> => row !== null);
  }

  if (isRecord(output)) {
    if (isItem(output)) {
      const row = rowFromItem(output);
      return row ? [row] : [];
    }
    if (isItemsByHandle(output)) {
      const rows: Array<Record<string, unknown>> = [];
      for (const items of Object.values(output)) {
        for (const item of items as unknown[]) {
          const row = rowFromItem(item);
          if (row) rows.push(row);
        }
      }
      return rows;
    }
    return Object.keys(output).length === 0 ? [] : [output];
  }

  return [{ value: output }];
}

/** Format one cell as display text. Objects and arrays become compact JSON. */
export function formatCell(value: unknown, maxLength = 120): string {
  if (value === null) return 'null';
  if (value === undefined) return '';
  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    text = String(value);
  } else {
    try {
      text = JSON.stringify(value) ?? String(value);
    } catch {
      text = String(value);
    }
  }
  const limit = Math.max(2, Math.trunc(maxLength));
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** Build columns + string cells for a table view. */
export function flattenRows(
  rows: Array<Record<string, unknown>>,
  maxColumns = MAX_TABLE_COLUMNS,
): TableData {
  const columnList: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue;
      seen.add(key);
      columnList.push(key);
    }
  }
  const limit = Math.max(1, Math.trunc(maxColumns));
  const columns = columnList.slice(0, limit);
  return {
    columns,
    rows: rows.map((row) => {
      const cells: Record<string, string> = {};
      for (const column of columns) cells[column] = formatCell(row[column]);
      return cells;
    }),
    totalColumns: columnList.length,
  };
}

function schemaTypeOf(value: unknown): SchemaType {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return 'array';
  if (isRecord(value)) return 'object';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number' || typeof value === 'bigint') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'mixed';
}

/**
 * Unwrap engine envelopes before inferring the shape users actually care about.
 * A single handle unwraps to its items; several handles keep the handle names.
 */
function unwrapForSchema(value: unknown): unknown {
  if (Array.isArray(value) && value.length > 0 && value.every(isItem)) {
    return value.map((item) => item.json);
  }
  if (isRecord(value)) {
    if (isItem(value)) return value.json;
    if (isItemsByHandle(value)) {
      const handles = Object.entries(value);
      if (handles.length === 1) {
        return (handles[0][1] as unknown[]).map((item) => (isItem(item) ? item.json : item));
      }
      return Object.fromEntries(
        handles.map(([handle, items]) => [
          handle,
          (items as unknown[]).map((item) => (isItem(item) ? item.json : item)),
        ]),
      );
    }
  }
  return value;
}

function inferValue(value: unknown, name: string | undefined, depth: number): SchemaNode {
  const type = schemaTypeOf(value);
  const base: SchemaNode = { ...(name !== undefined ? { name } : {}), type };

  if (type === 'null') {
    base.sample = value === undefined ? 'undefined' : 'null';
    return base;
  }
  if (type === 'string' || type === 'number' || type === 'boolean') {
    base.sample = formatCell(value, 60);
    return base;
  }
  if (type === 'mixed') {
    base.sample = formatCell(value, 60);
    return base;
  }

  if (depth >= MAX_SCHEMA_DEPTH) {
    base.truncated = true;
    if (type === 'array') base.count = (value as unknown[]).length;
    return base;
  }

  if (type === 'array') {
    const items = value as unknown[];
    base.count = items.length;
    if (items.length === 0) {
      base.children = [];
      return base;
    }
    let itemSchema: SchemaNode = inferValue(items[0], undefined, depth + 1);
    for (let index = 1; index < items.length; index += 1) {
      itemSchema = mergeSchemas(itemSchema, inferValue(items[index], undefined, depth + 1), depth + 1);
    }
    base.children = [itemSchema];
    return base;
  }

  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length > MAX_SCHEMA_FIELDS) base.truncated = true;
  base.children = keys.slice(0, MAX_SCHEMA_FIELDS).map((key) =>
    inferValue((value as Record<string, unknown>)[key], key, depth + 1),
  );
  return base;
}

function mergeSchemas(a: SchemaNode, b: SchemaNode, depth: number): SchemaNode {
  if (a.type === 'null' && b.type !== 'null') return { ...b, ...(a.name !== undefined ? { name: a.name } : {}) };
  if (b.type === 'null' && a.type !== 'null') return a;

  if (a.type !== b.type) {
    return {
      ...(a.name !== undefined ? { name: a.name } : {}),
      type: 'mixed',
      sample: [a.sample, b.sample].filter((part): part is string => Boolean(part)).join(' | ').slice(0, 80),
    };
  }

  if (a.type === 'array') {
    if (!a.children?.[0] && !b.children?.[0]) {
      return { ...a, count: (a.count ?? 0) + (b.count ?? 0), children: [] };
    }
    if (!a.children?.[0]) {
      return { ...a, count: (a.count ?? 0) + (b.count ?? 0), children: b.children };
    }
    if (!b.children?.[0]) {
      return { ...a, count: (a.count ?? 0) + (b.count ?? 0) };
    }
    if (depth >= MAX_SCHEMA_DEPTH) {
      return { ...a, count: (a.count ?? 0) + (b.count ?? 0), truncated: true };
    }
    return {
      ...a,
      count: (a.count ?? 0) + (b.count ?? 0),
      children: [mergeSchemas(a.children[0], b.children[0], depth + 1)],
    };
  }

  if (a.type === 'object') {
    const order: string[] = [];
    const map = new Map<string, SchemaNode>();
    for (const child of a.children ?? []) {
      const key = child.name ?? 'value';
      if (!map.has(key)) order.push(key);
      map.set(key, child);
    }
    for (const child of b.children ?? []) {
      const key = child.name ?? 'value';
      const existing = map.get(key);
      if (!existing) {
        order.push(key);
        map.set(key, child);
      } else if ((a.children?.length ?? 0) < MAX_SCHEMA_FIELDS) {
        map.set(key, mergeSchemas(existing, child, depth + 1));
      }
    }
    return {
      ...a,
      truncated: Boolean(a.truncated || b.truncated || order.length > MAX_SCHEMA_FIELDS),
      children: order.slice(0, MAX_SCHEMA_FIELDS).map((key) => map.get(key) as SchemaNode),
    };
  }

  return a;
}

/** Infer a compact schema tree from run output. */
export function inferSchema(output: unknown): SchemaNode {
  const unwrapped = unwrapForSchema(output);
  return inferValue(unwrapped, undefined, 0);
}

/** Count fields or leaves for a short summary line. */
export function countSchemaNodes(node: SchemaNode): number {
  let count = 1;
  for (const child of node.children ?? []) count += countSchemaNodes(child);
  return count;
}
