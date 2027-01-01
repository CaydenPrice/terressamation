import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXPRESSION_ROOTS,
  SAMPLE_EXPRESSION_DATA,
  applyExpressionSuggestion,
  getExpressionSuggestions,
  hasExpressionSyntax,
  previewExpression,
} from '../src/builder/inspector/expressionAssist';

const BASE_CONTEXT = {
  variableNames: ['BRAND', 'API_URL', 'my-var'],
  nodeNames: ['Read lead', 'Send email'],
};

function labels(result: { items: Array<{ label: string }> }) {
  return result.items.map((item) => item.label);
}

describe('expression autocomplete helpers', () => {
  it('offers the built-in roots inside an open expression', () => {
    const text = 'Hi {{ ';
    const result = getExpressionSuggestions(text, text.length, BASE_CONTEXT);
    expect(result.inExpression).toBe(true);
    expect(result.replaceStart).toBe(text.length);
    expect(result.replaceEnd).toBe(text.length);
    for (const root of ['$json', '$node', '$vars', '$now', '$today', '$workflow', '$execution', '$itemIndex']) {
      expect(labels(result)).toContain(root);
    }
    expect(EXPRESSION_ROOTS.length).toBeGreaterThanOrEqual(8);
  });

  it('filters roots by the fragment before the caret', () => {
    const text = 'Hi {{ $j';
    const result = getExpressionSuggestions(text, text.length, BASE_CONTEXT);
    expect(result.inExpression).toBe(true);
    expect(labels(result)).toEqual(['$json']);
    expect(result.replaceStart).toBe(text.indexOf('$j'));
    expect(result.replaceEnd).toBe(text.length);
  });

  it('returns nothing normally when outside an expression', () => {
    const text = 'Hello world';
    const result = getExpressionSuggestions(text, 5, BASE_CONTEXT);
    expect(result.inExpression).toBe(false);
    expect(result.items).toEqual([]);
  });

  it('returns roots and context when opened manually outside an expression', () => {
    const text = 'Hello world';
    const result = getExpressionSuggestions(text, 5, BASE_CONTEXT, { allowOutside: true });
    expect(result.inExpression).toBe(false);
    expect(labels(result)).toContain('$json');
    expect(labels(result)).toContain('$vars.BRAND');
    expect(labels(result)).toContain('$node["Read lead"].json');
    expect(result.replaceStart).toBe(5);
    expect(result.replaceEnd).toBe(5);
  });

  it('stops offering suggestions after the expression closes', () => {
    const text = '{{ $json }}';
    const result = getExpressionSuggestions(text, text.length, BASE_CONTEXT);
    expect(result.inExpression).toBe(false);
    expect(result.items).toEqual([]);
  });

  it('suggests workflow variables with safe references', () => {
    const text = '{{ $vars.';
    const result = getExpressionSuggestions(text, text.length, BASE_CONTEXT);
    expect(result.inExpression).toBe(true);
    expect(labels(result)).toEqual(['$vars.BRAND', '$vars.API_URL', '$vars["my-var"]']);
    const filtered = getExpressionSuggestions('{{ $vars.B', 10, BASE_CONTEXT);
    expect(labels(filtered)).toEqual(['$vars.BRAND']);
    const hyphenFiltered = getExpressionSuggestions('{{ $vars.my', 11, BASE_CONTEXT);
    expect(labels(hyphenFiltered)).toEqual(['$vars["my-var"]']);
  });

  it('suggests quoted node references from the current workflow', () => {
    const text = '{{ $node';
    const result = getExpressionSuggestions(text, text.length, BASE_CONTEXT);
    expect(labels(result)).toEqual([
      '$node',
      '$node["Read lead"].json',
      '$node["Send email"].json',
    ]);
    const filtered = getExpressionSuggestions('{{ $node["Read', 15, BASE_CONTEXT);
    expect(labels(filtered)).toEqual(['$node["Read lead"].json']);
  });

  it('returns no matches for an unknown fragment', () => {
    const result = getExpressionSuggestions('{{ $zzz', 8, BASE_CONTEXT);
    expect(result.inExpression).toBe(true);
    expect(result.items).toEqual([]);
  });

  it('handles caret in the middle of an expression', () => {
    const text = '{{ $json.name }} and {{ $to';
    const caret = text.length;
    const result = getExpressionSuggestions(text, caret, BASE_CONTEXT);
    expect(result.inExpression).toBe(true);
    expect(labels(result)).toEqual(['$today']);
    expect(result.replaceStart).toBe(text.lastIndexOf('$to'));
    expect(result.replaceEnd).toBe(caret);
  });

  it('clamps out-of-range carets safely', () => {
    expect(getExpressionSuggestions('{{ $j', 999).replaceEnd).toBe(5);
    expect(getExpressionSuggestions('{{ $j', -5).replaceEnd).toBe(0);
    expect(getExpressionSuggestions('', 0).inExpression).toBe(false);
  });

  it('replaces an unclosed fragment and closes the expression with the caret inside', () => {
    const text = 'Hi {{ $j';
    const result = getExpressionSuggestions(text, text.length, BASE_CONTEXT);
    const applied = applyExpressionSuggestion(text, result.items[0], result);
    expect(applied.text).toBe('Hi {{ $json }}');
    expect(applied.caret).toBe('Hi {{ $json'.length);
    // Typing after the caret continues inside the braces.
    expect(applied.text.slice(0, applied.caret) + '.name' + applied.text.slice(applied.caret)).toBe(
      'Hi {{ $json.name }}',
    );
  });

  it('replaces a fragment inside an already closed expression without adding braces', () => {
    const text = '{{ $va }}';
    const result = getExpressionSuggestions(text, 6, BASE_CONTEXT);
    const applied = applyExpressionSuggestion(text, result.items[0], result);
    expect(applied.text).toBe('{{ $vars }}');
    expect(applied.caret).toBe('{{ $vars'.length);
  });

  it('keeps the rest of the expression after the caret', () => {
    const text = '{{ $j + 1 }}';
    const result = getExpressionSuggestions(text, 5, BASE_CONTEXT);
    const applied = applyExpressionSuggestion(text, result.items[0], result);
    expect(applied.text).toBe('{{ $json + 1 }}');
  });

  it('wraps a manual outside suggestion in braces', () => {
    const text = 'Hello world';
    const result = getExpressionSuggestions(text, 5, BASE_CONTEXT, { allowOutside: true });
    const item = result.items.find((entry) => entry.label === '$now');
    expect(item).toBeDefined();
    const applied = applyExpressionSuggestion(text, item!, result);
    expect(applied.text).toBe('Hello{{ $now }} world');
    expect(applied.caret).toBe('Hello{{ $now }}'.length);
  });

  it('detects expression syntax', () => {
    expect(hasExpressionSyntax('plain')).toBe(false);
    expect(hasExpressionSyntax('Hi {{ $json.name }}')).toBe(true);
    expect(hasExpressionSyntax('unfinished {{')).toBe(true);
  });
});

describe('live expression preview', () => {
  it('returns null when there is no expression', () => {
    expect(previewExpression('Just plain text')).toBeNull();
    expect(previewExpression('')).toBeNull();
  });

  it('evaluates interpolated and full expressions with sample data', () => {
    const greeting = previewExpression('Hello {{ $json.name }} <{{ $json.email }}>');
    expect(greeting?.ok).toBe(true);
    expect(greeting?.display).toBe('Hello Ada Lovelace <ada@example.com>');

    const math = previewExpression('{{ 1 + 2 }}');
    expect(math?.ok).toBe(true);
    expect(math?.display).toBe('3');

    const object = previewExpression('{{ $json }}');
    expect(object?.ok).toBe(true);
    expect(object?.display).toContain('"name":"Ada Lovelace"');

    expect(SAMPLE_EXPRESSION_DATA.name).toBe('Ada Lovelace');
  });

  it('shows empty values clearly', () => {
    expect(previewExpression('{{ $json.missing }}')?.display).toBe('(empty)');
    expect(previewExpression('[{{ $json.missing }}]')?.display).toBe('[]');
    expect(previewExpression('{{ null }}')?.display).toBe('null');
  });

  it('uses workflow variables, node samples, and a fixed clock', () => {
    const result = previewExpression(
      '{{ $vars.BRAND }}|{{ $node["Read lead"].json.value }}|{{ $today }}',
      {
        variables: { BRAND: 'Acme' },
        nodeNames: ['Read lead'],
        now: new Date('2027-01-02T03:04:05.000Z'),
      },
    );
    expect(result?.ok).toBe(true);
    expect(result?.display).toBe('Acme|Sample step output|2027-01-02');
  });

  it('reports unclosed and extra braces as errors', () => {
    const open = previewExpression('Hi {{ $json.name');
    expect(open?.ok).toBe(false);
    expect(open?.error).toContain('closing }}');

    const extra = previewExpression('{{ $json.name }} }}');
    expect(extra?.ok).toBe(false);
    expect(extra?.error).toContain('extra closing }}');
  });

  it('reports expression syntax errors without throwing', () => {
    const result = previewExpression('{{ $json.name + }}');
    expect(result?.ok).toBe(false);
    expect(result?.error).toContain('Expression error');
  });

  it('never runs JavaScript through unsafe expressions', () => {
    const flag = '__terressamationExprUxPwned';
    delete (globalThis as Record<string, unknown>)[flag];
    const attempts = [
      `{{ (globalThis.${flag} = true) }}`,
      '{{ process.exit(1) }}',
      '{{ globalThis.process }}',
      "{{ this.constructor.constructor('return process')() }}",
      '{{ require("fs") }}',
      '{{ constructor.constructor("return 1")() }}',
    ];
    for (const attempt of attempts) {
      const result = previewExpression(attempt);
      expect(result, attempt).not.toBeNull();
      expect(result?.ok, attempt).toBe(false);
      expect((result?.error ?? '').length, attempt).toBeGreaterThan(0);
    }
    expect((globalThis as Record<string, unknown>)[flag]).toBeUndefined();
  });

  it('truncates very long previews', () => {
    const result = previewExpression('{{ "x" }}' + ' y'.repeat(5));
    expect(result?.ok).toBe(true);
    const long = previewExpression(`{{ ${JSON.stringify('a'.repeat(700))} }}`);
    expect(long?.ok).toBe(true);
    expect(long?.display.length).toBeLessThanOrEqual(500);
    expect(long?.display.endsWith('…')).toBe(true);
  });
});

describe('expression field wiring and accessibility', () => {
  const fieldSource = fs.readFileSync(path.resolve('src/builder/inspector/ExpressionField.tsx'), 'utf8');
  const fieldControl = fs.readFileSync(path.resolve('src/builder/inspector/FieldControl.tsx'), 'utf8');
  const assistSource = fs.readFileSync(path.resolve('src/builder/inspector/expressionAssist.ts'), 'utf8');
  const css = fs.readFileSync(path.resolve('src/styles/expression-ux.css'), 'utf8');

  it('uses the safe expression interpreter and no dynamic code execution', () => {
    expect(assistSource).toContain("from '../../../server/expression'");
    expect(assistSource).toContain('resolveString(text, context)');
    expect(assistSource).not.toMatch(/\beval\s*\(/);
    expect(assistSource).not.toMatch(/new\s+Function\b/);
    expect(fieldSource).not.toMatch(/\beval\s*\(/);
    expect(fieldSource).not.toContain('dangerouslySetInnerHTML');
  });

  it('renders an accessible combobox-style suggestion list', () => {
    expect(fieldSource).toContain('role="listbox"');
    expect(fieldSource).toContain('role="option"');
    expect(fieldSource).toContain('aria-label="Expression suggestions"');
    expect(fieldSource).toContain("'aria-autocomplete': 'list'");
    expect(fieldSource).toContain("'aria-expanded': popupOpen");
    expect(fieldSource).toContain("'aria-controls': popupOpen ? listId : undefined");
    expect(fieldSource).toContain("'aria-activedescendant'");
    expect(fieldSource).toContain('aria-selected');
    expect(fieldSource).toContain('onMouseDown={(event) => event.preventDefault()}');
  });

  it('supports keyboard navigation and manual opening', () => {
    expect(fieldSource).toContain("event.key === 'ArrowDown'");
    expect(fieldSource).toContain("event.key === 'ArrowUp'");
    expect(fieldSource).toContain("event.key === 'Enter' || event.key === 'Tab'");
    expect(fieldSource).toContain("event.key === 'Escape'");
    expect(fieldSource).toContain('event.stopPropagation()');
    expect(fieldSource).toContain("event.ctrlKey || event.metaKey) && event.key === ' '");
    expect(fieldSource).toContain('openSuggestionsManually');
  });

  it('shows a live preview with sample data and an error status', () => {
    expect(fieldSource).toContain('aria-live="polite"');
    expect(fieldSource).toContain('role="status"');
    expect(fieldSource).toContain('Live preview');
    expect(fieldSource).toContain('sample data');
    expect(fieldSource).toContain('expr-preview-value');
    expect(fieldSource).toContain('expr-preview-error');
    expect(fieldSource).toContain("import '../../styles/expression-ux.css'");
  });

  it('is wired into text and textarea node fields only', () => {
    expect(fieldControl).toContain("import { ExpressionField } from './ExpressionField'");
    expect((fieldControl.match(/<ExpressionField/g) ?? []).length).toBe(2);
    expect(fieldControl).toContain('multiline');
    expect(fieldControl).toContain('mono={mono}');
    // Other field controls stay intact.
    for (const marker of ['JsonConfigField', 'CodeConfigField', 'CredentialField', 'ConditionsEditor', 'KeyValueEditor']) {
      expect(fieldControl).toContain(marker);
    }
  });

  it('ships scoped styles with focus, mobile, reduced-motion, and forced-colors support', () => {
    expect(css).toContain('.expr-menu');
    expect(css).toContain('.expr-option.is-active');
    expect(css).toContain('.expr-preview.is-error');
    expect(css).toContain('max-height: 210px');
    expect(css).toContain('var(--surface-raised)');
    expect(css).toContain('@media (max-width: 620px)');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('forced-colors: active');
  });
});
