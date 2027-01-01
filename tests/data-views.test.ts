import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  MAX_SCHEMA_DEPTH,
  MAX_SCHEMA_FIELDS,
  MAX_TABLE_COLUMNS,
  countSchemaNodes,
  extractRows,
  flattenRows,
  formatCell,
  inferSchema,
  type SchemaNode,
} from '../src/lib/dataView';
import { DataViews } from '../src/components/DataViews';

describe('extractRows', () => {
  it('unwraps engine item arrays', () => {
    const rows = extractRows([
      { json: { name: 'Ada', score: 10 } },
      { json: { name: 'Bob', score: 8 } },
    ]);
    expect(rows).toEqual([
      { name: 'Ada', score: 10 },
      { name: 'Bob', score: 8 },
    ]);
  });

  it('flattens engine outputs by handle', () => {
    const rows = extractRows({
      main: [{ json: { id: 1 } }, { json: { id: 2 } }],
      fallback: [{ json: { id: 3 } }],
    });
    expect(rows).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it('accepts plain arrays, single objects, singletons and primitives', () => {
    expect(extractRows([{ a: 1 }, { a: 2 }])).toEqual([{ a: 1 }, { a: 2 }]);
    expect(extractRows({ a: 1, b: 2 })).toEqual([{ a: 1, b: 2 }]);
    expect(extractRows({ json: { a: 1 } })).toEqual([{ a: 1 }]);
    expect(extractRows('hello')).toEqual([{ value: 'hello' }]);
    expect(extractRows([1, 'two'])).toEqual([{ value: 1 }, { value: 'two' }]);
    expect(extractRows([{ json: { value: [1, 2] } }])).toEqual([{ value: [1, 2] }]);
  });

  it('skips empty values and empty objects', () => {
    expect(extractRows(null)).toEqual([]);
    expect(extractRows(undefined)).toEqual([]);
    expect(extractRows([])).toEqual([]);
    expect(extractRows({})).toEqual([]);
    expect(extractRows([{ json: null }, null, { json: { ok: true } }])).toEqual([{ ok: true }]);
    expect(extractRows({ main: [] })).toEqual([]);
    expect(extractRows({ tags: [] })).toEqual([{ tags: [] }]);
  });
});

describe('formatCell and flattenRows', () => {
  it('formats primitives and nested values', () => {
    expect(formatCell('plain')).toBe('plain');
    expect(formatCell(42)).toBe('42');
    expect(formatCell(true)).toBe('true');
    expect(formatCell(null)).toBe('null');
    expect(formatCell(undefined)).toBe('');
    expect(formatCell({ a: 1 })).toBe('{"a":1}');
    expect(formatCell([1, 2])).toBe('[1,2]');
  });

  it('truncates long cells with one ellipsis', () => {
    const long = 'x'.repeat(50);
    const cut = formatCell(long, 12);
    expect(cut).toHaveLength(12);
    expect(cut.endsWith('…')).toBe(true);
    expect(formatCell('short', 12)).toBe('short');
  });

  it('builds union columns in first-seen order and string cells', () => {
    const rows = [
      { name: 'Ada', meta: { ok: true } },
      { name: 'Bob', score: 5, extra: undefined },
    ];
    const table = flattenRows(rows);
    expect(table.columns).toEqual(['name', 'meta', 'score', 'extra']);
    expect(table.totalColumns).toBe(4);
    expect(table.rows[0]).toEqual({ name: 'Ada', meta: '{"ok":true}', score: '', extra: '' });
    expect(table.rows[1]).toEqual({ name: 'Bob', meta: '', score: '5', extra: '' });
  });

  it('caps wide tables and reports the true column count', () => {
    const row: Record<string, number> = {};
    for (let i = 0; i < MAX_TABLE_COLUMNS + 7; i += 1) row[`c${i}`] = i;
    const table = flattenRows([row]);
    expect(table.columns).toHaveLength(MAX_TABLE_COLUMNS);
    expect(table.totalColumns).toBe(MAX_TABLE_COLUMNS + 7);
  });
});

describe('inferSchema', () => {
  it('infers nested objects and merges array items', () => {
    const schema = inferSchema([
      { json: { name: 'Ada', tags: ['math'], meta: { active: true } } },
      { json: { name: 'Bob', age: 36, tags: ['code', 'art'] } },
    ]);
    expect(schema.type).toBe('array');
    expect(schema.count).toBe(2);
    expect(schema.children).toHaveLength(1);
    const item = schema.children?.[0] as SchemaNode;
    expect(item.type).toBe('object');
    expect(item.children?.map((child) => child.name)).toEqual(['name', 'tags', 'meta', 'age']);
    expect(item.children?.find((child) => child.name === 'name')).toMatchObject({ type: 'string', sample: 'Ada' });
    expect(item.children?.find((child) => child.name === 'age')).toMatchObject({ type: 'number', sample: '36' });
    const tags = item.children?.find((child) => child.name === 'tags');
    expect(tags).toMatchObject({ type: 'array', count: 3 });
    expect(tags?.children?.[0]).toMatchObject({ type: 'string' });
    const meta = item.children?.find((child) => child.name === 'meta');
    expect(meta?.children?.[0]).toMatchObject({ name: 'active', type: 'boolean', sample: 'true' });
  });

  it('unwraps single-handle output and keeps multiple handles named', () => {
    const single = inferSchema({ main: [{ json: { ok: true } }] });
    expect(single).toMatchObject({ type: 'array', count: 1 });
    expect(single.children?.[0]).toMatchObject({ type: 'object' });

    const multi = inferSchema({ main: [{ json: { ok: true } }], error: [{ json: { message: 'no' } }] });
    expect(multi.type).toBe('object');
    expect(multi.children?.map((child) => child.name)).toEqual(['main', 'error']);
    expect(multi.children?.[0]).toMatchObject({ type: 'array', count: 1 });
  });

  it('marks conflicting primitive types as mixed and ignores null', () => {
    const mixed = inferSchema([{ json: { v: 1 } }, { json: { v: 'one' } }]);
    const field = mixed.children?.[0]?.children?.[0];
    expect(field).toMatchObject({ name: 'v', type: 'mixed' });
    expect(field?.sample).toContain('1');
    expect(field?.sample).toContain('one');

    const nullable = inferSchema([null, 'ok']);
    expect(nullable.children?.[0]).toMatchObject({ type: 'string', sample: 'ok' });
  });

  it('handles empty collections, nulls and primitives', () => {
    expect(inferSchema({})).toMatchObject({ type: 'object', children: [] });
    expect(inferSchema([])).toMatchObject({ type: 'array', count: 0, children: [] });
    expect(inferSchema(null)).toMatchObject({ type: 'null', sample: 'null' });
    expect(inferSchema(undefined)).toMatchObject({ type: 'null', sample: 'undefined' });
    expect(inferSchema('text')).toMatchObject({ type: 'string', sample: 'text' });
  });

  it('caps deep and wide schemas', () => {
    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < MAX_SCHEMA_DEPTH + 3; i += 1) deep = { next: deep };
    let cursor: SchemaNode = inferSchema(deep);
    let depth = 0;
    while (cursor.children?.[0] && !cursor.truncated) {
      cursor = cursor.children[0];
      depth += 1;
    }
    expect(cursor.truncated).toBe(true);
    expect(depth).toBe(MAX_SCHEMA_DEPTH);

    const wide: Record<string, number> = {};
    for (let i = 0; i < MAX_SCHEMA_FIELDS + 8; i += 1) wide[`k${i}`] = i;
    const wideSchema = inferSchema(wide);
    expect(wideSchema.truncated).toBe(true);
    expect(wideSchema.children).toHaveLength(MAX_SCHEMA_FIELDS);
  });

  it('counts schema nodes', () => {
    const schema = inferSchema({ a: 1, b: { c: 'x' } });
    expect(countSchemaNodes(schema)).toBe(4);
  });
});

describe('DataViews component', () => {
  it('renders accessible JSON, Table and Schema tabs with JSON selected first', () => {
    const html = renderToStaticMarkup(
      React.createElement(DataViews, { value: [{ json: { name: 'Ada', score: 10 } }], label: 'Test output' }),
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Test output view"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-controls="');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('aria-labelledby="');
    expect(html).toContain('>JSON<');
    expect(html).toContain('>Table<');
    expect(html).toContain('>Schema<');
    expect(html).toContain('dv-json-pre');
    expect(html).toContain('&quot;name&quot;: &quot;Ada&quot;');
    expect(html).not.toContain('dangerouslySetInnerHTML');
  });

  it('renders an empty state when there is no JSON value', () => {
    const html = renderToStaticMarkup(
      React.createElement(DataViews, { value: undefined, emptyText: 'Nothing returned.' }),
    );
    expect(html).toContain('dv-empty');
    expect(html).toContain('Nothing returned.');
  });

  it('wires the views safely into Inspector, RunPanel and Executions', () => {
    const source = (file: string) => fs.readFileSync(path.resolve(file), 'utf8');
    const component = source('src/components/DataViews.tsx');
    expect(component).toContain("role=\"tablist\"");
    expect(component).toContain("role=\"tab\"");
    expect(component).toContain('aria-selected={selected}');
    expect(component).toContain('role="tabpanel"');
    expect(component).toContain("ArrowRight");
    expect(component).toContain("ArrowLeft");
    expect(component).toContain("'Home'");
    expect(component).toContain("'End'");
    expect(component).toContain('<table className="dv-table">');
    expect(component).toContain('<caption className="dv-sr-only">');
    expect(component).toContain('<th key={column} scope="col">');
    expect(component).toContain('tabIndex={0}');
    expect(component).toContain("import '../styles/data-views.css'");
    expect(component).not.toContain('dangerouslySetInnerHTML');

    const inspector = source('src/builder/Inspector.tsx');
    expect(inspector).toContain("import { DataViews } from '../components/DataViews'");
    expect(inspector).toContain('<DataViews');
    expect(inspector).toContain('label={`${step.nodeName} output ${label}`}');
    expect(inspector).toContain('label={`${step.nodeName} input`}');

    const runPanel = source('src/builder/RunPanel.tsx');
    expect(runPanel).toContain("import { DataViews } from '../components/DataViews'");
    expect(runPanel).toContain('label={`${selectedStep.nodeName} ${activeTab}`}');
    expect(runPanel).toContain('label="Final output"');

    const executions = source('src/pages/Executions.tsx');
    expect(executions).toContain("import { DataViews } from '../components/DataViews'");
    expect(executions).toContain('label={ariaViewLabel}');
    expect(executions).toContain('showingLogs ? (');
    expect(executions).toContain('Copy link');
    expect(executions).toContain('useParams');
    expect(executions).toContain('runDetailUrl');
  });
});
