import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  expressionTokens,
  insertExpressionAt,
  isDroppedExpressionToken,
} from '../src/builder/inspector/expressionAssist';

describe('expression insert pill helpers', () => {
  it('always includes $json and lists valid variables and steps', () => {
    const result = expressionTokens({
      variableNames: ['BRAND', 'API_URL', 'my-var', 'BRAND', ''],
      nodeNames: ['Read lead', 'Send email', 'Read lead', ''],
    });
    expect(result.tokens.map((token) => token.expression)).toEqual([
      '{{ $json }}',
      '{{ $vars.BRAND }}',
      '{{ $vars.API_URL }}',
      '{{ $node["Read lead"].json }}',
      '{{ $node["Send email"].json }}',
    ]);
    expect(result.tokens[0]).toMatchObject({ id: 'json', label: '$json', kind: 'json' });
    expect(result.tokens[1]).toMatchObject({
      label: '$vars.BRAND',
      kind: 'variable',
    });
    expect(result.tokens[3]).toMatchObject({
      label: '$node["Read lead"].json',
      kind: 'node',
    });
    expect(result.hiddenVariables).toBe(0);
    expect(result.hiddenNodes).toBe(0);
    for (const token of result.tokens) {
      expect(token.title.length).toBeGreaterThan(8);
      expect(token.id.length).toBeGreaterThan(0);
    }
    expect(expressionTokens({}).tokens).toEqual([result.tokens[0]]);
  });

  it('escapes quotes and backslashes in step names', () => {
    const name = 'Say "hi" \\ now';
    const result = expressionTokens({ nodeNames: [name] });
    const node = result.tokens.find((token) => token.kind === 'node');
    expect(node?.expression).toBe(`{{ $node[${JSON.stringify(name)}].json }}`);
    expect(node?.expression).toContain('\\"hi\\"');
    expect(node?.expression).toContain('\\\\ now');
    expect(isDroppedExpressionToken(node?.expression)).toBe(true);
  });

  it('caps pills and reports hidden variables and steps', () => {
    const variableNames = Array.from({ length: 10 }, (_, index) => `VAR_${index + 1}`);
    const nodeNames = Array.from({ length: 11 }, (_, index) => `Step ${index + 1}`);
    const result = expressionTokens({ variableNames, nodeNames });
    expect(result.tokens.filter((token) => token.kind === 'variable')).toHaveLength(8);
    expect(result.tokens.filter((token) => token.kind === 'node')).toHaveLength(8);
    expect(result.tokens).toHaveLength(17);
    expect(result.hiddenVariables).toBe(2);
    expect(result.hiddenNodes).toBe(3);

    const small = expressionTokens(
      { variableNames: ['A', 'B', 'C'], nodeNames: ['One', 'Two'] },
      { maxVariables: 2, maxNodes: 1 },
    );
    expect(small.tokens.map((token) => token.expression)).toEqual([
      '{{ $json }}',
      '{{ $vars.A }}',
      '{{ $vars.B }}',
      '{{ $node["One"].json }}',
    ]);
    expect(small.hiddenVariables).toBe(1);
    expect(small.hiddenNodes).toBe(1);

    const none = expressionTokens({ variableNames: ['A'], nodeNames: ['One'] }, { maxVariables: 0, maxNodes: 0 });
    expect(none.tokens).toHaveLength(1);
    expect(none.hiddenVariables).toBe(1);
    expect(none.hiddenNodes).toBe(1);
  });

  it('inserts at the end with spacing when there is no selection', () => {
    expect(insertExpressionAt('', null, null, '{{ $json }}')).toEqual({
      text: '{{ $json }}',
      caret: '{{ $json }}'.length,
    });
    expect(insertExpressionAt('Hello', undefined, undefined, '{{ $json }}')).toEqual({
      text: 'Hello {{ $json }}',
      caret: 'Hello {{ $json }}'.length,
    });
    expect(insertExpressionAt('Hello ', 6, 6, '{{ $vars.BRAND }}')).toEqual({
      text: 'Hello {{ $vars.BRAND }}',
      caret: 'Hello {{ $vars.BRAND }}'.length,
    });
    expect(insertExpressionAt('Hello', 0, 0, '{{ $json }}')).toEqual({
      text: '{{ $json }} Hello',
      caret: '{{ $json }} '.length,
    });
  });

  it('replaces a selection and keeps nearby punctuation tight', () => {
    const text = 'Hello world!';
    const applied = insertExpressionAt(text, 6, 11, '{{ $json }}');
    expect(applied.text).toBe('Hello {{ $json }}!');
    expect(applied.caret).toBe('Hello {{ $json }}'.length);

    const middle = insertExpressionAt('Hi there', 2, 2, '{{ $vars.BRAND }}');
    expect(middle.text).toBe('Hi {{ $vars.BRAND }} there');
    expect(middle.caret).toBe('Hi {{ $vars.BRAND }}'.length);

    const inside = insertExpressionAt('Say  now', 4, 5, '{{ $json.name }}');
    expect(inside.text).toBe('Say {{ $json.name }} now');
    expect(inside.caret).toBe('Say {{ $json.name }} '.length);

    const wrapped = insertExpressionAt('Name: ()', 7, 7, '{{ $json.name }}');
    expect(wrapped.text).toBe('Name: ({{ $json.name }})');
  });

  it('clamps carets, keeps empty expressions unchanged, and avoids duplicate spaces', () => {
    const clamped = insertExpressionAt('Hi', 99, 99, '{{ $json }}');
    expect(clamped.text).toBe('Hi {{ $json }}');
    expect(insertExpressionAt('Hi', -4, 1, '{{ $json }}')).toEqual({
      text: '{{ $json }} i',
      caret: '{{ $json }} '.length,
    });
    expect(insertExpressionAt('Keep me', 2, 5, '   ')).toEqual({
      text: 'Keep me',
      caret: 2,
    });
    const nonString = insertExpressionAt(
      undefined as unknown as string,
      undefined,
      undefined,
      '{{ $json }}',
    );
    expect(nonString.text).toBe('{{ $json }}');
    expect(nonString.caret).toBe('{{ $json }}'.length);
  });

  it('accepts only safe pill expression tokens on drop', () => {
    expect(isDroppedExpressionToken('{{ $json }}')).toBe(true);
    expect(isDroppedExpressionToken('  {{$json}}  ')).toBe(true);
    expect(isDroppedExpressionToken('{{ $vars.BRAND }}')).toBe(true);
    expect(isDroppedExpressionToken('{{$vars.API_URL}}')).toBe(true);
    expect(isDroppedExpressionToken('{{ $node["Read lead"].json }}')).toBe(true);
    expect(isDroppedExpressionToken('{{ $node["Say \\"hi\\" \\\\ now"].json }}')).toBe(true);

    for (const rejected of [
      '',
      'plain text',
      'Hello {{ $json }}',
      '{{ $json.name }}',
      '{{ $json + 1 }}',
      '{{ $vars.my-var }}',
      '{{ $node["a"].json }} extra',
      '{{ $node["unterminated].json }}',
      '{{ $node[""].json }}',
      '{{ $node["line\nbreak"].json }}',
      '{{ process.exit(1) }}',
      '{{ $node[constructor].json }}',
      '{{ $json }}' + 'x'.repeat(250),
      null,
      42,
    ]) {
      expect(isDroppedExpressionToken(rejected), String(rejected)).toBe(false);
    }
  });
});

describe('expression insert pills wiring', () => {
  const fieldSource = fs.readFileSync(path.resolve('src/builder/inspector/ExpressionField.tsx'), 'utf8');
  const css = fs.readFileSync(path.resolve('src/styles/expression-ux.css'), 'utf8');
  const features = fs.readFileSync(path.resolve('docs/FEATURES.md'), 'utf8');

  it('renders draggable, clickable and keyboard-accessible pills', () => {
    expect(fieldSource).toContain('expressionTokens');
    expect(fieldSource).toContain('insertExpressionAt');
    expect(fieldSource).toContain('isDroppedExpressionToken');
    expect(fieldSource).toContain('aria-label="Insert data"');
    expect(fieldSource).toContain('draggable');
    expect(fieldSource).toContain("dataTransfer?.setData('text/plain', token.expression)");
    expect(fieldSource).toContain('onClick={() => insertPill(token.expression)}');
    expect(fieldSource).toContain('onDragStart={(event) =>');
    expect(fieldSource).toContain('onDragEnd={() => setDragOver(false)}');
    expect(fieldSource).toContain('onDrop={handleDrop}');
    expect(fieldSource).toContain('onDragOver={handleDragOver}');
    expect(fieldSource).toContain('event.preventDefault()');
    expect(fieldSource).toContain('selectionRef');
    expect(fieldSource).toContain('nextControl.setSelectionRange(applied.caret, applied.caret)');
    expect(fieldSource).toContain("setDragOver(true)");
    expect(fieldSource).toContain('is-drop-target');
    expect(fieldSource).toContain('+{hiddenPillCount} more');
    expect(fieldSource).not.toMatch(/\beval\s*\(/);
    expect(fieldSource).not.toContain('dangerouslySetInnerHTML');
  });

  it('keeps the click path free of drag-only behavior and guards drops', () => {
    expect(fieldSource).toContain('if (!isDroppedExpressionToken(raw)) return;');
    expect(fieldSource).toContain("event.dataTransfer.dropEffect = 'copy'");
    expect(fieldSource).toContain('Array.from(types).includes');
    expect(fieldSource).toContain("event.dataTransfer?.setData('text/plain'");
  });

  it('ships scoped pill and drop-target styles with focus and accessibility support', () => {
    for (const marker of [
      '.expr-pills',
      '.expr-pills-label',
      '.expr-pills-scroll',
      '.expr-pill',
      '.expr-pill--json',
      '.expr-pill--variable',
      '.expr-pill-more',
      '.expr-pill:focus-visible',
      '.expr-wrap.is-drop-target',
      'prefers-reduced-motion: reduce',
      'forced-colors: active',
      '@media (max-width: 620px)',
    ]) {
      expect(css, marker).toContain(marker);
    }
  });

  it('updates the feature map honestly and keeps the existing autocomplete notes', () => {
    const row = features.split('\n').find((line) => line.startsWith('| Expression autocomplete / variable picker |'));
    expect(row).toBeDefined();
    expect(row).toContain('Insert data');
    expect(row).toContain('drag a pill into the field or click it');
    expect(row).toContain('Preview still uses sample data');
    expect(row).toContain('| P |');
  });
});
