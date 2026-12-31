import { describe, expect, it } from 'vitest';
import {
  createExpressionContext,
  fullExpressionSource,
  resolveString,
  resolveText,
  resolveValue,
  stringifyValue,
} from '../server/expression';

function sampleContext() {
  return createExpressionContext({
    json: {
      name: 'Maya',
      count: 3,
      total: 12.5,
      tags: ['a', 'b'],
      meta: { ok: true },
      missing: undefined,
    },
    index: 2,
    nodes: {
      'Read lead': { json: { data: { budget: 24000 } }, all: [{ data: { budget: 24000 } }] },
    },
    workflow: { id: 'wf_1', name: 'Leads' },
    execution: { id: 'exec_1', mode: 'webhook' },
    now: new Date('2027-01-02T03:04:05.000Z'),
  });
}

describe('expression resolver', () => {
  it('preserves the raw type for a full expression', () => {
    const ctx = sampleContext();
    expect(resolveString('{{ $json.count }}', ctx)).toBe(3);
    expect(resolveString('  {{ $json.meta }}  ', ctx)).toEqual({ ok: true });
    expect(resolveString('{{ $json.missing }}', ctx)).toBeUndefined();
    expect(resolveString('{{ $json.tags }}', ctx)).toEqual(['a', 'b']);
    expect(resolveString('{{ 1 + 2 }}', ctx)).toBe(3);
  });

  it('interpolates mixed text and stringifies objects', () => {
    const ctx = sampleContext();
    expect(resolveString('Hi {{ $json.name }} #{{ $json.count }}', ctx)).toBe('Hi Maya #3');
    expect(resolveString('meta={{ $json.meta }}', ctx)).toBe('meta={"ok":true}');
    expect(resolveString('none {{ $json.missing }}!', ctx)).toBe('none !');
    expect(resolveString('plain text', ctx)).toBe('plain text');
    expect(resolveString('{{ $json.name }}!', ctx)).toBe('Maya!');
    expect(resolveString('{{ $json.count }} + {{ 4 }}', ctx)).toBe('3 + 4');
  });

  it('exposes built-in context values', () => {
    const ctx = sampleContext();
    expect(resolveString('{{ $node["Read lead"].json.data.budget }}', ctx)).toBe(24000);
    expect(resolveString('{{ $node["Read lead"].all.length }}', ctx)).toBe(1);
    expect(resolveString('{{ $workflow.name }} / {{ $execution.id }} / {{ $itemIndex }}', ctx)).toBe(
      'Leads / exec_1 / 2',
    );
    expect(resolveString('{{ $now }}', ctx)).toBe('2027-01-02T03:04:05.000Z');
    expect(resolveString('{{ $today }}', ctx)).toBe('2027-01-02');
    expect(resolveString('{{ $json.tags.length }}', ctx)).toBe(2);
    expect(resolveString('{{ $execution.mode }}', ctx)).toBe('webhook');
  });

  it('resolves nested arrays and objects recursively', () => {
    const ctx = sampleContext();
    expect(
      resolveValue(
        {
          url: 'https://x.test/{{ $json.count }}',
          list: ['{{ $json.name }}', { raw: '{{ $json.count }}' }],
          untouched: 1,
        },
        ctx,
      ),
    ).toEqual({
      url: 'https://x.test/3',
      list: ['Maya', { raw: 3 }],
      untouched: 1,
    });
  });

  it('resolves expressions that return undefined or empty text', () => {
    const ctx = sampleContext();
    expect(resolveString('Hello {{ $json.missing }}', ctx)).toBe('Hello ');
    expect(resolveString('{{ }}', ctx)).toBe('');
    expect(resolveText('{{ $json.total }}', ctx)).toBe('12.5');
    expect(resolveText('{{ $json.meta }}', ctx)).toBe('{"ok":true}');
  });

  it('reports clear errors for broken expressions', () => {
    const ctx = sampleContext();
    expect(() => resolveString('{{ $json.missing.deep }}', ctx)).toThrow(/Expression error/);
    expect(() => resolveString('{{ $json.name + }}', ctx)).toThrow(/Expression error/);
    expect(() => resolveString('Value: {{ $json.nope.boom }}', ctx)).toThrow(/Expression error in/);
  });

  it('detects full expressions correctly', () => {
    expect(fullExpressionSource('{{ a }}')).toBe(' a ');
    expect(fullExpressionSource('{{ a }} {{ b }}')).toBeNull();
    expect(fullExpressionSource('plain')).toBeNull();
    expect(fullExpressionSource('prefix {{ a }}')).toBeNull();
    expect(fullExpressionSource('{{ }}')).toBeNull();
  });

  it('stringifies values consistently', () => {
    expect(stringifyValue(null)).toBe('');
    expect(stringifyValue(undefined)).toBe('');
    expect(stringifyValue(false)).toBe('false');
    expect(stringifyValue(['a', 1])).toBe('["a",1]');
    expect(stringifyValue({ a: 1 })).toBe('{"a":1}');
  });
});
