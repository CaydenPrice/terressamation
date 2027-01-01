import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createExpressionContext, resolveString } from '../server/expression';
import {
  EXPRESSION_ROOTS,
  getExpressionSuggestions,
} from '../src/builder/inspector/expressionAssist';

function ctx(json: Record<string, unknown> = {}) {
  return createExpressionContext({
    json: { ok: true, count: 2, name: 'Maya', ...json },
    index: 0,
    now: new Date('2027-01-02T03:04:05.000Z'),
  });
}

describe('$if helper', () => {
  it('returns the true branch for truthy values and the false branch for falsy values', () => {
    const c = ctx({ zero: 0, empty: '', text: 'false', list: [], object: {} });
    expect(resolveString("{{ $if($json.ok, 'yes', 'no') }}", c)).toBe('yes');
    expect(resolveString("{{ $if(true, 'yes', 'no') }}", c)).toBe('yes');
    expect(resolveString("{{ $if(false, 'yes', 'no') }}", c)).toBe('no');
    expect(resolveString("{{ $if($json.zero, 'yes', 'no') }}", c)).toBe('no');
    expect(resolveString("{{ $if($json.empty, 'yes', 'no') }}", c)).toBe('no');
    expect(resolveString("{{ $if($json.missing, 'yes', 'no') }}", c)).toBe('no');
    expect(resolveString("{{ $if(null, 'yes', 'no') }}", c)).toBe('no');
    expect(resolveString("{{ $if($json.text, 'yes', 'no') }}", c)).toBe('yes');
    expect(resolveString("{{ $if($json.list, 'yes', 'no') }}", c)).toBe('yes');
    expect(resolveString("{{ $if($json.object, 'yes', 'no') }}", c)).toBe('yes');
  });

  it('only evaluates the selected branch', () => {
    const c = ctx();
    expect(resolveString("{{ $if(true, 'safe', $json.missing.deep) }}", c)).toBe('safe');
    expect(resolveString("{{ $if(false, $json.missing.deep, 'safe') }}", c)).toBe('safe');
  });

  it('preserves the raw value of the chosen branch and works with the ternary operator', () => {
    const c = ctx({ total: 12.5 });
    expect(resolveString("{{ $if($json.ok, $json.count, 0) }}", c)).toBe(2);
    expect(resolveString("{{ $if($json.total > 10, $json.total, 0) }}", c)).toBe(12.5);
    expect(resolveString("{{ $json.ok ? 'a' : 'b' }}", c)).toBe('a');
  });

  it('reports wrong argument counts and bare use clearly', () => {
    const c = ctx();
    expect(() => resolveString("{{ $if(true, 'yes') }}", c)).toThrow(/expects 3 arguments/);
    expect(() => resolveString("{{ $if(true, 'yes', 'no', 'extra') }}", c)).toThrow(/expects 3 arguments/);
    expect(() => resolveString('{{ $if }}', c)).toThrow(/\$if\(\) must be called as a function/);
  });

  it('interpolates inside mixed text', () => {
    expect(resolveString("Hello {{ $if($json.count > 1, 'team', 'friend') }}", ctx())).toBe('Hello team');
  });
});

describe('$max and $min date helpers', () => {
  it('returns the latest date for $max and earliest for $min as ISO text', () => {
    const c = ctx();
    expect(
      resolveString("{{ $max('2025-01-01T00:00:00Z', '2025-06-01T12:00:00Z', '2025-03-01T00:00:00Z') }}", c),
    ).toBe('2025-06-01T12:00:00.000Z');
    expect(
      resolveString("{{ $min('2025-01-01T00:00:00Z', '2025-06-01T12:00:00Z', '2025-03-01T00:00:00Z') }}", c),
    ).toBe('2025-01-01T00:00:00.000Z');
  });

  it('parses timezone offsets correctly', () => {
    const c = ctx();
    expect(resolveString("{{ $max('2025-01-01T10:00:00+02:00', '2025-01-01T09:00:00Z') }}", c)).toBe(
      '2025-01-01T09:00:00.000Z',
    );
    expect(resolveString("{{ $min('2025-01-01T10:00:00+02:00', '2025-01-01T09:00:00Z') }}", c)).toBe(
      '2025-01-01T08:00:00.000Z',
    );
  });

  it('accepts epoch milliseconds, Date values, $now, and date arrays', () => {
    const c = ctx();
    expect(resolveString("{{ $max('1970-01-01T00:00:01Z', 2000) }}", c)).toBe('1970-01-01T00:00:02.000Z');
    expect(resolveString("{{ $min('1970-01-01T00:00:02Z', 1000) }}", c)).toBe('1970-01-01T00:00:01.000Z');
    expect(resolveString("{{ $max($now, '2026-01-01T00:00:00Z') }}", c)).toBe('2027-01-02T03:04:05.000Z');
    expect(
      resolveString("{{ $max(['2024-01-01T00:00:00Z', '2026-02-03T00:00:00Z'], '2025-05-05T00:00:00Z') }}", c),
    ).toBe('2026-02-03T00:00:00.000Z');
    const withDate = ctx({ packed: new Date('2028-07-08T00:00:00Z') });
    expect(resolveString("{{ $max('2027-01-01T00:00:00Z', $json.packed) }}", withDate)).toBe(
      '2028-07-08T00:00:00.000Z',
    );
  });

  it('returns one of the equal dates without changing the time', () => {
    const c = ctx();
    expect(resolveString("{{ $max('2025-01-01T00:00:00Z', '2025-01-01T00:00:00.000Z') }}", c)).toBe(
      '2025-01-01T00:00:00.000Z',
    );
  });

  it('reports empty, invalid, or unsupported arguments clearly', () => {
    const c = ctx();
    expect(() => resolveString('{{ $max() }}', c)).toThrow(/expects at least 1 date argument/);
    expect(() => resolveString('{{ $min() }}', c)).toThrow(/expects at least 1 date argument/);
    expect(() => resolveString("{{ $max('not a date') }}", c)).toThrow(/could not read the date/);
    expect(() => resolveString("{{ $min('2025-01-01T00:00:00Z', '') }}", c)).toThrow(/could not read the date/);
    expect(() => resolveString('{{ $max(true) }}', c)).toThrow(/expects dates/);
    expect(() => resolveString("{{ $max({ a: '2025-01-01' }) }}", c)).toThrow(/expects dates/);
    expect(() => resolveString("{{ $min('2025-01-01T00:00:00Z', $json.missing) }}", c)).toThrow(/expects dates/);
    expect(() => resolveString('{{ $max }}', c)).toThrow(/\$max\(\) must be called as a function/);
    expect(() => resolveString('{{ $min }}', c)).toThrow(/\$min\(\) must be called as a function/);
  });

  it('interpolates max and min in mixed text', () => {
    expect(resolveString("Due {{ $min('2025-02-01T00:00:00Z', '2025-03-01T00:00:00Z') }}", ctx())).toBe(
      'Due 2025-02-01T00:00:00.000Z',
    );
  });
});

describe('expression autocomplete and docs for new helpers', () => {
  it('offers $if, $max, and $min as built-in suggestions', () => {
    expect(EXPRESSION_ROOTS.map((item) => item.label)).toEqual(
      expect.arrayContaining(['$if', '$max', '$min']),
    );
    const all = getExpressionSuggestions('Hi {{ ', 6, {});
    expect(all.items.map((item) => item.label)).toEqual(expect.arrayContaining(['$if', '$max', '$min']));
    const filtered = getExpressionSuggestions('Hi {{ $m', 9, {});
    expect(filtered.items.map((item) => item.label)).toEqual(['$max', '$min']);
    const ifOnly = getExpressionSuggestions('Hi {{ $i', 9, {});
    expect(ifOnly.items.map((item) => item.label)).toEqual(['$itemIndex', '$if']);
  });

  it('describes helper signatures in suggestions and docs', () => {
    const byLabel = new Map(EXPRESSION_ROOTS.map((item) => [item.label, item.detail]));
    expect(byLabel.get('$if')).toContain('condition');
    expect(byLabel.get('$max')).toContain('latest');
    expect(byLabel.get('$min')).toContain('earliest');
    const features = readFileSync('docs/FEATURES.md', 'utf8');
    expect(features).toMatch(/\$if\(condition, whenTrue, whenFalse\)/);
    expect(features).toMatch(/\$max\(\.\.\.dates\)/);
    expect(features).toMatch(/\$min\(\.\.\.dates\)/);
    const usage = readFileSync('docs/USAGE.md', 'utf8');
    expect(usage).toContain('$if(condition, whenTrue, whenFalse)');
    expect(usage).toContain('$max(date1, date2');
    expect(usage).toContain('$min(date1, date2');
  });
});
