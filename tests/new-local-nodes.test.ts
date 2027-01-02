import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import {
  MASK_KEEP_LAST_MAX,
  MASK_TEXT_LIMIT,
  maskItemFields,
  maskText,
  normalizeMaskPatterns,
} from '../shared/mask-data';
import {
  JSON_SCHEMA_LIMITS,
  JSON_SCHEMA_SUPPORTED_KEYWORDS,
  parseJsonSchema,
  prepareJsonSchemaValue,
  validateJsonSchema,
} from '../shared/json-schema-check';
import { DIFF_LIMITS, diffText } from '../shared/text-diff';
import { YAML_LIMITS, buildYaml, parseYaml, tryParseYaml } from '../shared/yaml';
import { JSONL_LIMITS, parseJsonLines, stringifyJsonLines } from '../shared/jsonl';
import { getNodeType } from '../shared/catalog';
import { getNodeDoc } from '../shared/node-docs';
import { createNode } from '../shared/catalog';
import { runWorkflow } from '../server/engine';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[] = []): Workflow {
  return {
    id: 'wf_local_data',
    name: 'Local data nodes test',
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

async function runNodes(
  node: WorkflowNode,
  triggerData: Record<string, unknown> = {},
  fetchImpl?: typeof fetch,
): Promise<Item[]> {
  const trigger = makeNode('trigger.manual', 'Start');
  const workflow = makeWorkflow([trigger, node], [link(trigger, node)]);
  const execution = await runWorkflow(workflow, { mode: 'manual', triggerData, fetchImpl });
  if (execution.status !== 'success') throw new Error(execution.error ?? 'run failed');
  return execution.steps[execution.steps.length - 1]?.output?.main ?? [];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Mask Data helper', () => {
  it('masks emails, phone numbers, and card numbers with clear tokens', () => {
    const source = 'Email ada@example.com or call +1 555-123-4567. Card 4111 1111 1111 1111.';
    const all = maskText(source, 'all');
    expect(all).toContain('[email]');
    expect(all).toContain('[phone]');
    expect(all).toContain('[card]');
    expect(all).not.toContain('ada@example.com');
    expect(all).not.toContain('555-123-4567');
    expect(all).not.toContain('4111');
    expect(maskText('Only ada@example.com here', 'emails')).toBe('Only [email] here');
    expect(maskText('Card 4111 1111 1111 1111', 'cards')).toBe('Card [card]');
    expect(maskText('Call 555-123-4567', 'cards')).toBe('Call 555-123-4567');
    expect(maskText('Card 4111 1111 1111 1111', 'phones')).toBe('Card 4111 1111 1111 1111');
    expect(maskText('Call 555-123-4567 and ada@example.com', 'phones')).toBe('Call [phone] and ada@example.com');
    expect(maskText('Nothing to hide 42')).toBe('Nothing to hide 42');
    expect(normalizeMaskPatterns(' ALL ')).toBe('all');
  });

  it('rejects bad patterns and oversized text', () => {
    expect(() => normalizeMaskPatterns('names')).toThrow(/Unknown mask pattern/);
    expect(() => maskText('x', 'everything')).toThrow(/Unknown mask pattern/);
    expect(() => maskText('a'.repeat(MASK_TEXT_LIMIT + 1))).toThrow(/too large to mask/);
  });

  it('masks fields without changing the input and handles nested paths', () => {
    const input = {
      email: 'ada@example.com',
      phone: '+1 555-123-4567',
      count: 12345678,
      short: 'abc',
      customer: { email: 'grace@example.com', id: '12345678' },
      list: [1, 2],
      missing: null,
    };
    const output = maskItemFields(input, 'email, phone\ncustomer.email, count, short, missing, nope', 4);
    expect(output).not.toBe(input);
    expect(output.email).toBe(`${'*'.repeat('ada@example.com'.length - 4)}.com`);
    expect(String(output.email)).not.toContain('ada@');
    expect(output.phone).toBe(`${'*'.repeat('+1 555-123-4567'.length - 4)}4567`);
    expect(output.count).toBe('****5678');
    expect(output.short).toBe('abc');
    expect(output.customer).toEqual({
      email: `${'*'.repeat('grace@example.com'.length - 4)}.com`,
      id: '12345678',
    });
    expect(output.list).toEqual([1, 2]);
    expect(output.missing).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(output, 'nope')).toBe(false);
    // Inputs are never changed, including nested objects.
    expect(input.email).toBe('ada@example.com');
    expect(input.customer.email).toBe('grace@example.com');
    expect(input.count).toBe(12345678);
  });

  it('supports keepLast 0 and rejects invalid keepLast or empty field lists', () => {
    expect(maskItemFields({ secret: 'abcd' }, 'secret', 0).secret).toBe('****');
    expect(maskItemFields({ secret: 'abcd' }, 'secret', 4).secret).toBe('abcd');
    expect(maskItemFields({ secret: '1234567890' }, 'secret', 4).secret).toBe('******7890');
    expect(maskItemFields({ secret: 'a'.repeat(MASK_KEEP_LAST_MAX + 6) }, 'secret', MASK_KEEP_LAST_MAX).secret).toBe(
      `${'*'.repeat(6)}${'a'.repeat(MASK_KEEP_LAST_MAX)}`,
    );
    expect(maskItemFields({ note: 'x' }, 'missing.field', 4)).toEqual({ note: 'x' });
    expect(() => maskItemFields({ a: 'x' }, '   ', 4)).toThrow(/at least one field/);
    expect(() => maskItemFields({ a: 'x' }, 'a', -1)).toThrow(/Keep last/);
    expect(() => maskItemFields({ a: 'x' }, 'a', 4.5)).not.toThrow();
    expect(() => maskItemFields({ a: 'x' }, 'a', Number.NaN)).toThrow(/Keep last/);
    expect(() => maskItemFields({ a: 'x' }, 'a', MASK_KEEP_LAST_MAX + 1)).toThrow(/Keep last/);
  });
});

describe('JSON Schema Check helper', () => {
  it('validates objects, nested properties, required fields, and additional properties', () => {
    const schema = {
      type: 'object',
      required: ['user'],
      properties: {
        user: {
          type: 'object',
          required: ['email'],
          properties: { email: { type: 'string' }, age: { type: 'integer', minimum: 0 } },
          additionalProperties: false,
        },
      },
    };
    expect(validateJsonSchema({ user: { email: 'ada@example.com', age: 36 } }, schema)).toEqual({
      valid: true,
      errors: [],
    });
    const missing = validateJsonSchema({ user: {} }, schema);
    expect(missing.valid).toBe(false);
    expect(missing.errors).toContainEqual({ path: '/user/email', message: 'Missing required property "email".' });
    const extra = validateJsonSchema({ user: { email: 'a', extra: 1 } }, schema);
    expect(extra.errors).toContainEqual({
      path: '/user/extra',
      message: 'Additional property "extra" is not allowed.',
    });
    const typed = validateJsonSchema({ user: { email: 'a', age: 1.5 } }, schema);
    expect(typed.errors).toContainEqual({
      path: '/user/age',
      message: 'Expected integer, received number.',
    });
    const schemaExtra = validateJsonSchema(
      { id: 1, label: 2 },
      {
        type: 'object',
        properties: { id: { type: 'integer' } },
        additionalProperties: { type: 'string' },
      },
    );
    expect(schemaExtra.errors).toEqual([
      { path: '/label', message: 'Expected string, received number.' },
    ]);
  });

  it('supports type lists, enum, const, numeric bounds, strings, arrays, and combinators', () => {
    expect(validateJsonSchema(5, { type: ['string', 'null'] }).errors[0]).toEqual({
      path: '',
      message: 'Expected string or null, received number.',
    });
    expect(validateJsonSchema(null, { type: 'null' }).valid).toBe(true);
    expect(validateJsonSchema(undefined, { type: 'object' }).errors[0]?.message).toBe(
      'Expected object, received undefined.',
    );

    expect(validateJsonSchema({ b: 2 }, { enum: [1, 'a', { b: 2 }] }).valid).toBe(true);
    expect(validateJsonSchema({ b: 3 }, { enum: [1, 'a', { b: 2 }] }).valid).toBe(false);
    expect(validateJsonSchema(null, { const: null }).valid).toBe(true);
    expect(validateJsonSchema(1, { const: 2 }).errors[0]?.message).toContain('const');

    const boundSchema = {
      type: 'number',
      minimum: 1,
      maximum: 10,
      exclusiveMaximum: 10,
      exclusiveMinimum: 1,
    };
    expect(validateJsonSchema(10, boundSchema).errors.map((entry) => entry.message)).toEqual([
      'Value must be less than 10.',
    ]);
    expect(validateJsonSchema(1, boundSchema).errors.map((entry) => entry.message)).toEqual([
      'Value must be greater than 1.',
    ]);
    expect(validateJsonSchema(5, boundSchema).valid).toBe(true);

    const text = validateJsonSchema('A', { type: 'string', minLength: 2, maxLength: 3, pattern: '^[a-z]+$' });
    expect(text.errors.map((entry) => entry.message)).toEqual([
      'Text must be at least 2 characters long (received 1).',
      'Text must match the pattern /^[a-z]+$/.',
    ]);
    expect(validateJsonSchema('😀😀', { type: 'string', minLength: 2, maxLength: 2 }).valid).toBe(true);

    const items = validateJsonSchema(['a', 1, 'a'], {
      type: 'array',
      items: { type: 'string' },
      minItems: 2,
      maxItems: 3,
      uniqueItems: true,
    });
    expect(items.errors).toEqual(
      expect.arrayContaining([
        { path: '/1', message: 'Expected string, received number.' },
        { path: '', message: 'List items must be unique (no duplicates).' },
      ]),
    );
    expect(validateJsonSchema(['a', 'b'], { type: 'array', items: { type: 'string' }, uniqueItems: true }).valid).toBe(true);
    expect(
      validateJsonSchema([{ a: 1, b: 2 }, { b: 2, a: 1 }], { type: 'array', uniqueItems: true }).valid,
    ).toBe(false);

    expect(validateJsonSchema(true, { anyOf: [{ type: 'string' }, { type: 'number' }] }).errors[0]?.message).toBe(
      'Value does not match any schema in "anyOf".',
    );
    expect(validateJsonSchema(5, { oneOf: [{ type: 'number' }, { type: 'integer' }] }).errors[0]?.message).toBe(
      'Value must match exactly one schema in "oneOf" (matched 2).',
    );
    expect(validateJsonSchema(5.5, { oneOf: [{ type: 'number' }, { type: 'integer' }] }).valid).toBe(true);
    expect(
      validateJsonSchema(20, { allOf: [{ type: 'number', minimum: 0 }, { type: 'number', maximum: 10 }] }).errors,
    ).toEqual([{ path: '', message: 'Value must be at most 10.' }]);
  });

  it('supports true and false schemas and ignores unknown keywords', () => {
    expect(validateJsonSchema('anything', true).valid).toBe(true);
    expect(validateJsonSchema('anything', false)).toEqual({
      valid: false,
      errors: [{ path: '', message: 'Value is not allowed by this schema.' }],
    });
    expect(validateJsonSchema('not-an-email', { type: 'string', format: 'email', $ref: '#/missing' }).valid).toBe(
      true,
    );
    expect(JSON_SCHEMA_SUPPORTED_KEYWORDS).toEqual(
      expect.arrayContaining(['type', 'properties', 'required', 'allOf', 'anyOf', 'oneOf']),
    );
  });

  it('reports schema mistakes and caps errors and sizes', () => {
    expect(() => parseJsonSchema('   ')).toThrow(/needs a schema/);
    expect(() => parseJsonSchema('{bad')).toThrow(/Schema is not valid JSON/);
    expect(() => parseJsonSchema('[1, 2]')).toThrow(/needs a schema object/);
    expect(parseJsonSchema('false')).toBe(false);
    expect(validateJsonSchema(1, false)).toEqual({
      valid: false,
      errors: [{ path: '', message: 'Value is not allowed by this schema.' }],
    });
    expect(parseJsonSchema('true')).toBe(true);
    expect(() => parseJsonSchema('42')).toThrow(/needs a schema object/);
    expect(() => parseJsonSchema(`{"description":"${'x'.repeat(JSON_SCHEMA_LIMITS.schemaChars)}"}`)).toThrow(
      /too large/,
    );
    expect(() => parseJsonSchema(42)).toThrow(/needs a schema object/);
    expect(() => validateJsonSchema('a', { type: 'date' })).toThrow(/Invalid JSON Schema/);
    expect(() => validateJsonSchema(1, { type: 'string', minimum: 'low' })).toThrow(/"minimum" must be a finite number/);
    expect(() => validateJsonSchema(1, { required: 'name' })).toThrow(/"required" must be a list/);
    expect(() => validateJsonSchema(1, { properties: [] })).toThrow(/"properties" must be an object/);
    expect(() => validateJsonSchema(1, { items: 'string' })).toThrow(/must be an object or true\/false/);
    expect(() => validateJsonSchema(1, { items: [{ type: 'string' }] })).toThrow(/tuple validation/);
    expect(() => validateJsonSchema(1, { pattern: '[' })).toThrow(/not a valid regular expression/);
    expect(() =>
      validateJsonSchema(1, { pattern: 'x'.repeat(JSON_SCHEMA_LIMITS.patternChars + 1) }),
    ).toThrow(/longer than/);
    expect(() => validateJsonSchema(1, { minLength: -1 })).toThrow(/whole number/);
    expect(() => validateJsonSchema(1, { uniqueItems: 'yes' })).toThrow(/must be true or false/);
    expect(() => validateJsonSchema(1, { allOf: [] })).toThrow(/non-empty list/);
    expect(() => validateJsonSchema(1, { enum: 'x' })).toThrow(/"enum" must be a list/);
    expect(() => validateJsonSchema(1, { additionalProperties: 'yes' })).toThrow(/additionalProperties/);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => validateJsonSchema(cyclic, true)).toThrow(/cannot be checked/);

    const many = validateJsonSchema(Array.from({ length: 150 }, () => 1), {
      type: 'array',
      items: { type: 'string' },
    });
    expect(many.valid).toBe(false);
    expect(many.errors).toHaveLength(JSON_SCHEMA_LIMITS.errors);

    expect(() => validateJsonSchema('a'.repeat(JSON_SCHEMA_LIMITS.valueBytes + 1), true)).toThrow(
      /too large to check/,
    );

    expect(prepareJsonSchemaValue('{"a":1}')).toEqual({ a: 1 });
    expect(prepareJsonSchemaValue('[1]')).toEqual([1]);
    expect(prepareJsonSchemaValue('{bad')).toBe('{bad');
    expect(prepareJsonSchemaValue('plain')).toBe('plain');
    expect(prepareJsonSchemaValue({ a: 1 })).toEqual({ a: 1 });
  });
});

describe('Text Diff helper', () => {
  it('reports unchanged, added, and removed lines', () => {
    expect(diffText('', '')).toEqual({
      changed: false,
      added: 0,
      removed: 0,
      summary: 'No changes',
      diff: '',
    });
    const same = diffText('a\nb', 'a\nb');
    expect(same).toMatchObject({ changed: false, added: 0, removed: 0, summary: 'No changes' });
    expect(same.diff).toBe(' a\n b');

    const changed = diffText('a\nb\nc', 'a\nB\nc');
    expect(changed).toMatchObject({
      changed: true,
      added: 1,
      removed: 1,
      summary: '1 line added, 1 line removed',
    });
    expect(changed.diff).toBe(' a\n-b\n+B\n c');

    expect(diffText('', 'hi')).toMatchObject({ changed: true, added: 1, removed: 0, summary: '1 line added, 0 lines removed', diff: '+hi' });
    expect(diffText('hi', '')).toMatchObject({ changed: true, added: 0, removed: 1, summary: '0 lines added, 1 line removed', diff: '-hi' });
    expect(diffText('a\r\nb', 'a\nb').changed).toBe(false);
  });

  it('pretty-prints objects and lists and handles missing values', () => {
    const result = diffText({ a: 1 }, { a: 1, b: 2 });
    expect(result).toMatchObject({ changed: true, added: 2, removed: 1 });
    expect(result.diff).toContain('-  "a": 1');
    expect(result.diff).toContain('+  "a": 1,');
    expect(result.diff).toContain('+  "b": 2');
    expect(diffText(null, undefined)).toMatchObject({ changed: false });
    expect(diffText('x', 3).changed).toBe(true);
  });

  it('enforces line and size limits', () => {
    const tooMany = Array.from({ length: DIFF_LIMITS.maxLines + 1 }, (_, index) => `line ${index}`).join('\n');
    expect(() => diffText(tooMany, 'x')).toThrow(/Left text has too many lines/);
    expect(() => diffText('x', tooMany)).toThrow(/Right text has too many lines/);
    expect(() => diffText('a'.repeat(DIFF_LIMITS.maxChars + 1), 'x')).toThrow(/Left text is too large/);
    expect(() => diffText('x', 'a'.repeat(DIFF_LIMITS.maxChars + 1))).toThrow(/Right text is too large/);
    const maxLines = Array.from({ length: DIFF_LIMITS.maxLines }, (_, index) => `line ${index}`).join('\n');
    expect(diffText(maxLines, maxLines).changed).toBe(false);
  });
});

describe('YAML helper', () => {
  it('parses block mappings, sequences, comments, scalars, and flow values', () => {
    const parsed = parseYaml(
      '# top comment\nname: Ada # person\nrole: "Engineer: platform"\nquoted: \'Ada\'\'s\'\nactive: true\ncount: 3\nratio: 1.5\nnothing: null\nempty:\ntags:\n  - automation\n  - local\nnested:\n  user:\n    email: ada@example.com\n  ids: [1, 2, three]\n  meta: {env: dev, retries: 2, url: "https://x.test/#a"}\n',
    );
    expect(parsed).toEqual({
      name: 'Ada',
      role: 'Engineer: platform',
      quoted: "Ada's",
      active: true,
      count: 3,
      ratio: 1.5,
      nothing: null,
      empty: null,
      tags: ['automation', 'local'],
      nested: {
        user: { email: 'ada@example.com' },
        ids: [1, 2, 'three'],
        meta: { env: 'dev', retries: 2, url: 'https://x.test/#a' },
      },
    });
    expect(parseYaml('')).toBeNull();
    expect(parseYaml('# only a comment\n\n')).toBeNull();
    expect(parseYaml('url: http://example.com/a#frag')).toEqual({ url: 'http://example.com/a#frag' });
    expect(parseYaml('note: it\'s fine # comment')).toEqual({ note: "it's fine" });
    expect(parseYaml('zip: 01234')).toEqual({ zip: '01234' });
    const proto = parseYaml('__proto__:\n  polluted: true\n') as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(proto, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(proto)).toBe(Object.prototype);
    expect((proto as { polluted?: unknown }).polluted).toBeUndefined();
    expect(parseYaml(buildYaml(proto))).toEqual(JSON.parse('{"__proto__":{"polluted":true}}'));
  });

  it('parses compact sequence mappings and indentless sequences', () => {
    const parsed = parseYaml(
      'users:\n  - name: Ada\n    roles:\n      - admin\n      - editor\n  - name: Grace\n    roles: []\nitems:\n- a\n- b\n-\n  - nested\n',
    );
    expect(parsed).toEqual({
      users: [
        { name: 'Ada', roles: ['admin', 'editor'] },
        { name: 'Grace', roles: [] },
      ],
      items: ['a', 'b', ['nested']],
    });
    expect(parseYaml('- name: Ada\n  active: true\n- plain\n')).toEqual([
      { name: 'Ada', active: true },
      'plain',
    ]);
  });

  it('supports literal and folded block scalars with chomping', () => {
    expect(parseYaml('message: |\n  line one\n  line two\nnext: ok\n')).toEqual({
      message: 'line one\nline two\n',
      next: 'ok',
    });
    expect(parseYaml('message: |-\n  line one\n  line two\n')).toEqual({ message: 'line one\nline two' });
    expect(parseYaml('message: |+\n  line one\n\nnext: ok\n')).toEqual({ message: 'line one\n\n', next: 'ok' });
    expect(parseYaml('message: >\n  hello\n  world\n')).toEqual({ message: 'hello world\n' });
    expect(parseYaml('lines:\n  - |\n    a\n    b\n  - c\n')).toEqual({ lines: ['a\nb\n', 'c'] });
    expect(parseYaml('message: |-\n  # not a comment\n  keep\n')).toEqual({ message: '# not a comment\nkeep' });
  });

  it('rejects unsafe or unsupported YAML with clear line errors', () => {
    expect(() => parseYaml('name: &ref Ada')).toThrow(/YAML line 1: Anchors, aliases, and tags are not supported/);
    expect(() => parseYaml('copy: *ref')).toThrow(/YAML line 1: Anchors, aliases, and tags are not supported/);
    expect(() => parseYaml('tag: !thing value')).toThrow(/YAML line 1: Anchors, aliases, and tags are not supported/);
    expect(() => parseYaml('\tname: Ada')).toThrow(/Tabs are not allowed for indentation/);
    expect(() => parseYaml('  \tname: Ada')).toThrow(/Tabs are not allowed for indentation/);
    expect(() => parseYaml('---\nname: Ada')).toThrow(/Document markers/);
    expect(() => parseYaml('name: Ada\n...')).toThrow(/Document markers/);
    expect(() => parseYaml('%YAML 1.2\n---\nname: Ada')).toThrow(/YAML directives are not supported/);
    expect(() => parseYaml('a: 1\na: 2')).toThrow(/YAML line 2: Duplicate key "a"/);
    expect(() => parseYaml('message: |2\n  hi')).toThrow(/Indentation indicators on block scalars are not supported/);
    expect(() => parseYaml('message: | bad\n  hi')).toThrow(/Unsupported block scalar header/);
    expect(() => parseYaml('a: "unterminated')).toThrow(/Unterminated double-quoted string/);
    expect(() => parseYaml("a: 'unterminated")).toThrow(/Unterminated single-quoted string/);
    expect(() => parseYaml('a: "x" trailing')).toThrow(/Unexpected text after the quoted value/);
    expect(() => parseYaml('a: [1, 2')).toThrow(/Expected "," or "\]"/);
    expect(() => parseYaml('a: {x: 1')).toThrow(/Expected "," or "\}"/);
    expect(() => parseYaml('a: {x 1}')).toThrow(/Expected ":" after a key/);
    expect(() => parseYaml('a: [1, , 2]')).toThrow(/Missing value/);
    expect(() => parseYaml('a: hello\n  world')).toThrow(/Multi-line plain values are not supported/);
    expect(() => parseYaml('a: 1\n   bad: 2')).toThrow(/Unexpected indentation/);
    expect(() => parseYaml('a: 1\n\tb: 2')).toThrow(/Tabs are not allowed/);
    expect(() => parseYaml('a: .inf')).toThrow(/Unsupported number/);
    expect(() => parseYaml('a: 1e999')).toThrow(/Unsupported number/);
    expect(() => parseYaml('a: "bad \\q escape"')).toThrow(/Invalid double-quoted string/);
    expect(() => parseYaml('? a: b')).toThrow(/Explicit "\? key" mappings are not supported/);
    expect(parseYaml('not a mapping\n')).toBe('not a mapping');
    expect(() => parseYaml('a: b: c')).toThrow(/Plain values cannot contain ": "/);
    expect(() => parseYaml('a: @value')).toThrow(/Plain values cannot start with "@"/);
    expect(() => parseYaml('a: &x [1]')).toThrow(/Anchors, aliases, and tags are not supported/);
  });

  it('enforces size and nesting limits', () => {
    let deep = '';
    for (let i = 0; i < YAML_LIMITS.maxDepth + 2; i += 1) deep += `${' '.repeat(i * 2)}k:\n`;
    deep += `${' '.repeat((YAML_LIMITS.maxDepth + 2) * 2)}v: 1\n`;
    expect(() => parseYaml(deep)).toThrow(/nested too deeply/);
    expect(() => parseYaml('a'.repeat(YAML_LIMITS.maxChars + 1))).toThrow(/too large/);
    expect(() => parseYaml(`${'a: 1\n'.repeat(YAML_LIMITS.maxLines + 1)}`)).toThrow(/too many lines/);
    expect(tryParseYaml('a: [1')).toEqual({ ok: false, error: expect.stringContaining('YAML line 1') });
  });

  it('builds YAML that parses back to the same values', () => {
    const sample = {
      name: 'Ada',
      'true': 'yes',
      'key: with colon': 'value',
      nested: {
        list: [1, 'two', true, null, { deep: 'a: b' }, [1, 2]],
        empty: [],
        emptyObj: {},
      },
      risky: [
        '#hash',
        '- dash',
        'a: b',
        ' padded ',
        '',
        'line\nbreak',
        '0123',
        '1.5',
        'null',
        'yes',
        'http://x.test/a#b',
        "it's fine",
      ],
    };
    const text = buildYaml(sample);
    expect(parseYaml(text)).toEqual(sample);
    expect(text).toContain('name: Ada');
    expect(buildYaml('a: b')).toBe('"a: b"\n');
    expect(parseYaml(buildYaml('a: b'))).toBe('a: b');
    expect(buildYaml(42)).toBe('42\n');
    expect(buildYaml(null)).toBe('null\n');
    expect(parseYaml(buildYaml(null))).toBeNull();
    expect(parseYaml(buildYaml([]))).toEqual([]);
    expect(parseYaml(buildYaml({}))).toEqual({});
    expect(parseYaml(buildYaml([[], {}]))).toEqual([[], {}]);
    expect(parseYaml(buildYaml({ a: [1, { b: 2 }], c: [] }))).toEqual({ a: [1, { b: 2 }], c: [] });
    expect(parseYaml(buildYaml(undefined))).toBeNull();
  });

  it('rejects values that YAML cannot represent', () => {
    expect(() => buildYaml(Number.POSITIVE_INFINITY)).toThrow(/non-finite number/);
    expect(() => buildYaml({ a: Number.NaN })).toThrow(/non-finite number/);
    expect(() => buildYaml({ a: () => 1 })).toThrow(/Cannot write a function as YAML/);
    expect(() => buildYaml(Symbol('x'))).toThrow(/Cannot write a symbol as YAML/);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => buildYaml(cyclic)).toThrow(/nested too deeply/);
  });
});

describe('JSON Lines helper', () => {
  it('parses one JSON value per non-empty line', () => {
    expect(parseJsonLines('\uFEFF{"a":1}\r\n\n[1, 2]\n"text"\n42\nnull\n')).toEqual([
      { a: 1 },
      [1, 2],
      'text',
      42,
      null,
    ]);
    expect(parseJsonLines('')).toEqual([]);
    expect(parseJsonLines(' \n\t\n')).toEqual([]);
  });

  it('reports line-numbered errors and limits', () => {
    expect(() => parseJsonLines('\n{bad}\n')).toThrow(/JSON Lines line 2 is not valid JSON/);
    expect(() => parseJsonLines('{"a":1}\n{"a":}')).toThrow(/line 2 is not valid JSON/);
    expect(() => parseJsonLines('a'.repeat(JSONL_LIMITS.maxChars + 1))).toThrow(/too large/);
    const manyLines = Array.from({ length: JSONL_LIMITS.maxLines + 1 }, () => '{}').join('\n');
    expect(() => parseJsonLines(manyLines)).toThrow(/too many lines/);
  });

  it('writes compact single-line JSON and rejects bad values', () => {
    expect(stringifyJsonLines([{ a: 1 }, [1, 'x\ny'], 's'])).toBe('{"a":1}\n[1,"x\\ny"]\n"s"');
    expect(stringifyJsonLines([])).toBe('');
    expect(() => stringifyJsonLines([undefined])).toThrow(/Item 1 is empty/);
    expect(() => stringifyJsonLines([1n])).toThrow(/Item 1 cannot be written as JSON/);
    expect(() => stringifyJsonLines(Array.from({ length: JSONL_LIMITS.maxItems + 1 }, () => 1))).toThrow(
      /Too many items/,
    );
    expect(() => stringifyJsonLines(['x'.repeat(JSONL_LIMITS.maxOutputChars + 1)])).toThrow(
      /output is too large/,
    );
  });
});

describe('local data nodes run in the engine', () => {
  it('Mask Data masks text and fields end to end', async () => {
    const textNode = makeNode('core.mask', 'Mask text', {
      operation: 'maskText',
      text: '{{ $json.text }}',
      patterns: 'all',
      outputField: 'masked',
    });
    const triggerData = {
      text: 'Write ada@example.com or call +1 555-123-4567. Card 4111 1111 1111 1111.',
      email: 'ada@example.com',
    };
    const masked = await runNodes(textNode, triggerData);
    expect(masked[0].json.masked).toBe('Write [email] or call [phone]. Card [card].');
    expect(masked[0].json.text).toBe(triggerData.text);

    const fieldNode = makeNode('core.mask', 'Mask fields', {
      operation: 'maskFields',
      fields: 'email',
      keepLast: 4,
    });
    const fields = await runNodes(fieldNode, triggerData);
    expect(fields[0].json.email).toBe('***********.com');
    expect(fields[0].json.text).toBe(triggerData.text);
    expect(triggerData.email).toBe('ada@example.com');

    const bad = makeNode('core.mask', 'Bad mask', { operation: 'maskText', patterns: 'names' });
    await expect(runNodes(bad, { text: 'x' })).rejects.toThrow(/Unknown mask pattern/);
  });

  it('JSON Schema Check stores results and can stop invalid runs', async () => {
    const node = makeNode('core.jsonSchema', 'Check', {});
    const good = await runNodes(node, { name: 'Ada', age: 36 });
    expect(good[0].json.validation).toEqual({ valid: true, errors: [] });
    expect(good[0].json.name).toBe('Ada');

    const bad = await runNodes(node, { name: '', age: 'old' });
    const invalid = bad[0].json.validation as { valid: boolean; errors: unknown[] };
    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toEqual(
      expect.arrayContaining([
        { path: '/name', message: 'Text must be at least 1 character long (received 0).' },
        { path: '/age', message: 'Expected integer, received string.' },
      ]),
    );

    const strict = makeNode('core.jsonSchema', 'Strict', { failOnInvalid: true });
    await expect(runNodes(strict, { age: 3 })).rejects.toThrow(
      /JSON Schema check failed for item 1: \/name Missing required property "name"\./,
    );

    const fromText = makeNode('core.jsonSchema', 'From text', {
      value: '{"name":"Ada"}',
      schema: '{"type":"object","required":["name"],"properties":{"name":{"type":"string"}}}',
    });
    expect(((await runNodes(fromText, {}))[0].json.validation as { valid: boolean }).valid).toBe(true);

    const badSchema = makeNode('core.jsonSchema', 'Bad schema', { schema: '{oops' });
    await expect(runNodes(badSchema, { name: 'Ada' })).rejects.toThrow(/Schema is not valid JSON/);
  });

  it('Text Diff compares values end to end', async () => {
    const node = makeNode('core.diff', 'Diff', {});
    const result = await runNodes(node, { before: 'old\nsame', after: 'new\nsame' });
    expect(result[0].json.diff).toMatchObject({
      changed: true,
      added: 1,
      removed: 1,
      summary: '1 line added, 1 line removed',
    });
    expect((result[0].json.diff as { diff: string }).diff).toBe('-old\n+new\n same');

    const same = await runNodes(node, { before: 'same', after: 'same' });
    expect((same[0].json.diff as { changed: boolean }).changed).toBe(false);

    const tooMany = makeNode('core.diff', 'Too many', {
      left: Array.from({ length: DIFF_LIMITS.maxLines + 1 }, () => 'x').join('\n'),
      right: 'y',
    });
    await expect(runNodes(tooMany, {})).rejects.toThrow(/Left text has too many lines/);
  });

  it('YAML converts in both directions end to end', async () => {
    const toJson = makeNode('core.yaml', 'YAML to JSON', {
      operation: 'yamlToJson',
      value: 'name: Ada\nscores:\n  - 1\n  - 2\n',
    });
    const parsed = await runNodes(toJson, {});
    expect(parsed[0].json.data).toEqual({ name: 'Ada', scores: [1, 2] });

    const toYaml = makeNode('core.yaml', 'JSON to YAML', {
      operation: 'jsonToYaml',
      value: '{{ $json }}',
      outputField: 'yaml',
    });
    const built = await runNodes(toYaml, { name: 'Ada', tags: ['a', 'b'] });
    expect(built[0].json.yaml).toBe('name: Ada\ntags:\n  - a\n  - b\n');
    expect(parseYaml(String(built[0].json.yaml))).toEqual({ name: 'Ada', tags: ['a', 'b'] });

    const literalJson = makeNode('core.yaml', 'Literal JSON', {
      operation: 'jsonToYaml',
      value: '{"a":[1,2]}',
    });
    expect((await runNodes(literalJson, {}))[0].json.data).toBe('a:\n  - 1\n  - 2\n');

    const badYaml = makeNode('core.yaml', 'Bad YAML', { operation: 'yamlToJson', value: 'a: &x 1' });
    await expect(runNodes(badYaml, {})).rejects.toThrow(/line 1: Anchors, aliases, and tags are not supported/);

    const badJson = makeNode('core.yaml', 'Bad JSON', { operation: 'jsonToYaml', value: 'not json' });
    await expect(runNodes(badJson, {})).rejects.toThrow(/JSON to YAML input is not valid JSON/);

    const missing = makeNode('core.yaml', 'Missing', { operation: 'jsonToYaml', value: '{{ $json.missing }}' });
    await expect(runNodes(missing, {})).rejects.toThrow(/needs a value/);

    const badOp = makeNode('core.yaml', 'Bad op', { operation: 'nope' });
    await expect(runNodes(badOp, {})).rejects.toThrow(/Unknown YAML operation/);
  });

  it('JSON Lines parses and builds end to end', async () => {
    const parseNode = makeNode('core.jsonl', 'JSONL parse', {
      operation: 'parse',
      value: '{"a":1}\n\n2\n[3]\n',
    });
    const parsed = await runNodes(parseNode, {});
    expect(parsed.map((item) => item.json)).toEqual([{ a: 1 }, { value: 2 }, { value: [3] }]);

    const buildNode = makeNode('core.jsonl', 'JSONL build', {
      operation: 'stringify',
      outputField: 'lines',
    });
    const built = await runNodes(buildNode, { name: 'Ada', role: 'Engineer' });
    expect(built).toHaveLength(1);
    expect(built[0].json).toEqual({ lines: '{"name":"Ada","role":"Engineer"}' });

    const bad = makeNode('core.jsonl', 'Bad JSONL', { operation: 'parse', value: '{"a":1}\nnot json' });
    await expect(runNodes(bad, {})).rejects.toThrow(/JSON Lines line 2 is not valid JSON/);

    const badOp = makeNode('core.jsonl', 'Bad op', { operation: 'other' });
    await expect(runNodes(badOp, {})).rejects.toThrow(/Unknown JSON Lines operation/);
  });
});

describe('new local nodes stay local and documented', () => {
  const TYPES = ['core.mask', 'core.jsonSchema', 'core.diff', 'core.yaml', 'core.jsonl'];
  const HELPERS = [
    'shared/mask-data.ts',
    'shared/json-schema-check.ts',
    'shared/text-diff.ts',
    'shared/yaml.ts',
    'shared/jsonl.ts',
  ];

  it('catalog and docs cover every new node with Data category and no credentials', () => {
    const nodesDoc = fs.readFileSync(new URL('../docs/NODES.md', import.meta.url), 'utf8');
    for (const type of TYPES) {
      const def = getNodeType(type);
      expect(def, type).toBeTruthy();
      expect(def?.category, type).toBe('data');
      expect(def?.trigger, type).toBeFalsy();
      expect(def?.fields.some((field) => field.type === 'credential'), type).toBe(false);
      expect(def?.fields.some((field) => field.secret), type).toBe(false);
      const doc = getNodeDoc(type);
      expect(doc, type).toBeTruthy();
      expect(doc?.name).toBe(def?.label);
      expect(doc?.category).toBe('data');
      expect(doc?.group).toBe('Data');
      expect(nodesDoc, type).toContain(`\`${type}\``);
      expect(nodesDoc, type).toContain(String(def?.label));
    }
    expect(getNodeType('core.mask')?.fields.map((field) => field.key)).toEqual([
      'operation',
      'text',
      'patterns',
      'fields',
      'keepLast',
      'outputField',
    ]);
    expect(getNodeType('core.jsonSchema')?.defaults.schema).toContain('"properties"');
    expect(getNodeType('core.yaml')?.fields.find((field) => field.key === 'value')?.required).not.toBe(true);
    expect(getNodeType('core.jsonl')?.defaults.operation).toBe('parse');
  });

  it('runs all five nodes locally without calling fetch', async () => {
    const fetchMock = vi.fn(() => {
      throw new Error('Network access is not allowed for local data nodes.');
    });
    vi.stubGlobal('fetch', fetchMock);
    const trigger = makeNode('trigger.manual', 'Start');
    const nodes = [
      makeNode('core.mask', 'Mask', { operation: 'maskText', text: 'Mail ada@example.com' }),
      makeNode('core.jsonSchema', 'Schema', {}),
      makeNode('core.diff', 'Diff', {}),
      makeNode('core.yaml', 'YAML', { operation: 'yamlToJson', value: 'a: 1\nb: [2, 3]\n' }),
      makeNode('core.jsonl', 'JSONL', { operation: 'stringify', outputField: 'data' }),
    ];
    const edges = [
      link(trigger, nodes[0]),
      link(nodes[0], nodes[1]),
      link(nodes[1], nodes[2]),
      link(nodes[2], nodes[3]),
      link(nodes[3], nodes[4]),
    ];
    const execution = await runWorkflow(makeWorkflow([trigger, ...nodes], edges), {
      mode: 'manual',
      triggerData: { name: 'Ada', text: 'hi', before: 'a', after: 'b' },
    });
    expect(execution.status).toBe('success');
    expect(execution.steps.map((step) => step.nodeId)).toEqual([trigger.id, ...nodes.map((node) => node.id)]);
    expect(fetchMock).not.toHaveBeenCalled();
    const built = JSON.parse(String(execution.output[0]?.json.data)) as Record<string, unknown>;
    expect(built).toMatchObject({ name: 'Ada', data: { a: 1, b: [2, 3] } });
    expect((built.validation as { valid: boolean }).valid).toBe(true);
  });

  it('helper sources do not use network or Node-only APIs', () => {
    for (const file of HELPERS) {
      const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      expect(source, `${file} fetch`).not.toMatch(/\bfetch\s*\(/);
      expect(source, `${file} XHR`).not.toMatch(/\bXMLHttpRequest\b/);
      expect(source, `${file} WebSocket`).not.toMatch(/\bWebSocket\b/);
      expect(source, `${file} EventSource`).not.toMatch(/\bEventSource\b/);
      expect(source, `${file} beacon`).not.toMatch(/\bsendBeacon\b/);
      expect(source, `${file} node import`).not.toMatch(/from\s+['"]node:/);
      expect(source, `${file} require`).not.toMatch(/\brequire\s*\(/);
    }
    // Catalog entries exist and use real helper files.
    for (const type of TYPES) {
      expect(createNode(type, { x: 0, y: 0 }).type).toBe(type);
    }
  });
});
