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

// ---------------------------------------------------------------------------
// Safe expression interpreter
//
// Workflow expressions are data lookups and small pure calculations. They used
// to be evaluated as JavaScript source, which let any expression reach Node
// globals, the DOM, local storage, or network APIs. This interpreter parses a
// small expression language and walks the syntax tree with own-property reads,
// pure helper methods, and hard size, depth, and step limits. It never compiles
// or runs dynamic code.
// ---------------------------------------------------------------------------

const MAX_EXPRESSION_LENGTH = 4096;
const MAX_TOKENS = 512;
const MAX_AST_NODES = 300;
const MAX_PARSE_DEPTH = 40;
const MAX_STEPS = 5000;
const MAX_STRING_LENGTH = 1_000_000;
const MAX_ARRAY_LITERAL = 200;
const MAX_OBJECT_LITERAL_KEYS = 200;
const MAX_ARRAY_RESULT = 5000;
const MAX_RESOLVE_DEPTH = 64;

const BLOCKED_PROPERTIES = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'caller',
  'callee',
  'arguments',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

const RESERVED_WORDS = new Set([
  'this',
  'new',
  'function',
  'typeof',
  'void',
  'delete',
  'in',
  'instanceof',
  'class',
  'extends',
  'super',
  'import',
  'export',
  'return',
  'var',
  'let',
  'const',
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'default',
  'break',
  'continue',
  'try',
  'catch',
  'finally',
  'throw',
  'yield',
  'await',
  'async',
  'with',
  'debugger',
]);

const SAFE_GLOBAL_FUNCTIONS = new Set(['String', 'Number', 'Boolean']);

type TokenKind = 'number' | 'string' | 'identifier' | 'punct' | 'eof';

interface Token {
  kind: TokenKind;
  value: string | number;
  pos: number;
}

type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '<' | '<=' | '>' | '>=' | '==' | '!=' | '===' | '!==';
type LogicalOperator = '&&' | '||' | '??';
type UnaryOperator = '-' | '+' | '!';

type ExprNode =
  | { type: 'Literal'; value: unknown }
  | { type: 'Identifier'; name: string }
  | { type: 'Unary'; op: UnaryOperator; argument: ExprNode }
  | { type: 'Binary'; op: BinaryOperator; left: ExprNode; right: ExprNode }
  | { type: 'Logical'; op: LogicalOperator; left: ExprNode; right: ExprNode }
  | { type: 'Conditional'; test: ExprNode; consequent: ExprNode; alternate: ExprNode }
  | { type: 'Member'; object: ExprNode; property: string | ExprNode; computed: boolean; optional: boolean }
  | { type: 'Call'; callee: ExprNode; args: ExprNode[] }
  | { type: 'ArrayLiteral'; elements: ExprNode[] }
  | { type: 'ObjectLiteral'; properties: Array<{ key: string; value: ExprNode }> };

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '$' || ch === '_';
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function truncateName(value: string): string {
  return value.length > 40 ? `${value.slice(0, 39)}…` : value;
}

function tokenize(source: string): Token[] {
  if (source.length > MAX_EXPRESSION_LENGTH) {
    throw new Error(`Expression is too long (limit ${MAX_EXPRESSION_LENGTH} characters).`);
  }
  const tokens: Token[] = [];
  const push = (kind: TokenKind, value: string | number, pos: number) => {
    if (tokens.length >= MAX_TOKENS) throw new Error('Expression is too complex (too many tokens).');
    tokens.push({ kind, value, pos });
  };

  let i = 0;
  while (i < source.length) {
    const ch = source[i];

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      let out = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === quote) {
          i++;
          closed = true;
          break;
        }
        if (c === '\n' || c === '\r') throw new Error('Unterminated string in expression.');
        if (c !== '\\') {
          out += c;
          i++;
          continue;
        }
        i++;
        if (i >= source.length) throw new Error('Unterminated string in expression.');
        const esc = source[i];
        switch (esc) {
          case 'n':
            out += '\n';
            i++;
            break;
          case 'r':
            out += '\r';
            i++;
            break;
          case 't':
            out += '\t';
            i++;
            break;
          case 'b':
            out += '\b';
            i++;
            break;
          case 'f':
            out += '\f';
            i++;
            break;
          case 'v':
            out += '\v';
            i++;
            break;
          case '0':
            out += '\0';
            i++;
            break;
          case 'x': {
            const hex = source.slice(i + 1, i + 3);
            if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error('Invalid hex escape in string.');
            out += String.fromCharCode(parseInt(hex, 16));
            i += 3;
            break;
          }
          case 'u': {
            if (source[i + 1] === '{') {
              const close = source.indexOf('}', i + 2);
              if (close === -1) throw new Error('Invalid unicode escape in string.');
              const hex = source.slice(i + 2, close);
              if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) throw new Error('Invalid unicode escape in string.');
              const codePoint = parseInt(hex, 16);
              if (codePoint > 0x10ffff) throw new Error('Invalid unicode escape in string.');
              out += String.fromCodePoint(codePoint);
              i = close + 1;
            } else {
              const hex = source.slice(i + 1, i + 5);
              if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error('Invalid unicode escape in string.');
              out += String.fromCharCode(parseInt(hex, 16));
              i += 5;
            }
            break;
          }
          default:
            out += esc;
            i++;
            break;
        }
      }
      if (!closed) throw new Error('Unterminated string in expression.');
      push('string', out, start);
      continue;
    }

    if (isDigit(ch) || (ch === '.' && isDigit(source[i + 1] ?? ''))) {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
      if (!match) throw new Error('Invalid number in expression.');
      const literal = match[0];
      const value = Number(literal);
      if (!Number.isFinite(value)) throw new Error('Number literal is out of range.');
      push('number', value, i);
      i += literal.length;
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < source.length && isIdentPart(source[i])) i++;
      push('identifier', source.slice(start, i), start);
      continue;
    }

    if (ch === '`') {
      throw new Error('Template literals are not supported in expressions.');
    }

    const three = source.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      push('punct', three, i);
      i += 3;
      continue;
    }
    if (three === '...') {
      throw new Error('Spread syntax is not supported in expressions.');
    }

    const two = source.slice(i, i + 2);
    if (two === '=>') throw new Error('Arrow functions are not allowed in expressions.');
    if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '&&' || two === '||' || two === '??') {
      push('punct', two, i);
      i += 2;
      continue;
    }
    if (two === '?.' && !isDigit(source[i + 2] ?? '')) {
      push('punct', '?.', i);
      i += 2;
      continue;
    }
    if (two === '**') throw new Error('Operator "**" is not supported in expressions.');
    if (two === '++' || two === '--') throw new Error('Increment and decrement are not allowed in expressions.');

    if (ch === '=') throw new Error('Assignments are not allowed in expressions.');
    if (ch === ';') throw new Error('Statements are not allowed in expressions.');
    if (ch === '&' || ch === '|') throw new Error('Only && and || logical operators are supported.');
    if (ch === '^' || ch === '~') throw new Error('Bitwise operators are not supported in expressions.');

    if ('+-*/%<>!?:.,()[]{}'.includes(ch)) {
      push('punct', ch, i);
      i++;
      continue;
    }

    throw new Error(`Unexpected character "${truncateName(ch)}" in expression.`);
  }

  tokens.push({ kind: 'eof', value: '</end>', pos: source.length });
  return tokens;
}

class Parser {
  private readonly tokens: Token[];
  private index = 0;
  private nodeCount = 0;
  private depth = 0;

  constructor(source: string) {
    this.tokens = tokenize(source);
  }

  parse(): ExprNode {
    const node = this.parseConditional();
    if (this.peek().kind !== 'eof') throw this.unexpected(this.peek());
    return node;
  }

  private peek(): Token {
    return this.tokens[this.index];
  }

  private next(): Token {
    return this.tokens[this.index++];
  }

  private node(node: ExprNode): ExprNode {
    this.nodeCount++;
    if (this.nodeCount > MAX_AST_NODES) throw new Error('Expression is too complex.');
    return node;
  }

  private isPunct(value: string): boolean {
    const token = this.peek();
    return token.kind === 'punct' && token.value === value;
  }

  private matchPunct(value: string): boolean {
    if (!this.isPunct(value)) return false;
    this.index++;
    return true;
  }

  private expectPunct(value: string): void {
    if (!this.matchPunct(value)) throw new Error(`Expected "${value}" ${this.describe(this.peek())}.`);
  }

  private peekPunct(values: string[]): string | null {
    const token = this.peek();
    if (token.kind !== 'punct') return null;
    const value = String(token.value);
    return values.includes(value) ? value : null;
  }

  private describe(token: Token): string {
    return token.kind === 'eof' ? 'at end of expression' : `near "${truncateName(String(token.value))}"`;
  }

  private unexpected(token: Token): Error {
    if (token.kind === 'eof') return new Error('Unexpected end of expression.');
    return new Error(`Unexpected token "${truncateName(String(token.value))}".`);
  }

  private parseConditional(): ExprNode {
    const test = this.parseNullish();
    if (!this.matchPunct('?')) return test;
    const consequent = this.parseConditional();
    this.expectPunct(':');
    const alternate = this.parseConditional();
    return this.node({ type: 'Conditional', test, consequent, alternate });
  }

  private parseNullish(): ExprNode {
    let left = this.parseLogicalOr();
    while (this.matchPunct('??')) {
      left = this.node({ type: 'Logical', op: '??', left, right: this.parseLogicalOr() });
    }
    return left;
  }

  private parseLogicalOr(): ExprNode {
    let left = this.parseLogicalAnd();
    while (this.matchPunct('||')) {
      left = this.node({ type: 'Logical', op: '||', left, right: this.parseLogicalAnd() });
    }
    return left;
  }

  private parseLogicalAnd(): ExprNode {
    let left = this.parseEquality();
    while (this.matchPunct('&&')) {
      left = this.node({ type: 'Logical', op: '&&', left, right: this.parseEquality() });
    }
    return left;
  }

  private parseEquality(): ExprNode {
    let left = this.parseRelational();
    for (;;) {
      const op = this.peekPunct(['===', '!==', '==', '!=']);
      if (!op) break;
      this.index++;
      left = this.node({ type: 'Binary', op: op as BinaryOperator, left, right: this.parseRelational() });
    }
    return left;
  }

  private parseRelational(): ExprNode {
    let left = this.parseAdditive();
    for (;;) {
      const op = this.peekPunct(['<=', '>=', '<', '>']);
      if (!op) break;
      this.index++;
      left = this.node({ type: 'Binary', op: op as BinaryOperator, left, right: this.parseAdditive() });
    }
    return left;
  }

  private parseAdditive(): ExprNode {
    let left = this.parseMultiplicative();
    for (;;) {
      const op = this.peekPunct(['+', '-']);
      if (!op) break;
      this.index++;
      left = this.node({ type: 'Binary', op: op as BinaryOperator, left, right: this.parseMultiplicative() });
    }
    return left;
  }

  private parseMultiplicative(): ExprNode {
    let left = this.parseUnary();
    for (;;) {
      const op = this.peekPunct(['*', '/', '%']);
      if (!op) break;
      this.index++;
      left = this.node({ type: 'Binary', op: op as BinaryOperator, left, right: this.parseUnary() });
    }
    return left;
  }

  private parseUnary(): ExprNode {
    this.depth++;
    if (this.depth > MAX_PARSE_DEPTH) throw new Error('Expression is nested too deeply.');
    try {
      if (this.matchPunct('!')) return this.node({ type: 'Unary', op: '!', argument: this.parseUnary() });
      if (this.matchPunct('-')) return this.node({ type: 'Unary', op: '-', argument: this.parseUnary() });
      if (this.matchPunct('+')) return this.node({ type: 'Unary', op: '+', argument: this.parseUnary() });
      return this.parsePostfix();
    } finally {
      this.depth--;
    }
  }

  private parsePostfix(): ExprNode {
    let expr = this.parsePrimary();
    for (;;) {
      if (this.matchPunct('.')) {
        const nameToken = this.next();
        if (nameToken.kind !== 'identifier') throw new Error('Expected a property name after ".".');
        expr = this.node({
          type: 'Member',
          object: expr,
          property: String(nameToken.value),
          computed: false,
          optional: false,
        });
        continue;
      }
      if (this.matchPunct('?.')) {
        if (this.isPunct('(')) throw new Error('Optional calls are not supported in expressions.');
        if (this.matchPunct('[')) {
          const key = this.parseConditional();
          this.expectPunct(']');
          expr = this.node({ type: 'Member', object: expr, property: key, computed: true, optional: true });
          continue;
        }
        const nameToken = this.next();
        if (nameToken.kind !== 'identifier') throw new Error('Expected a property name after "?.".');
        expr = this.node({
          type: 'Member',
          object: expr,
          property: String(nameToken.value),
          computed: false,
          optional: true,
        });
        continue;
      }
      if (this.matchPunct('[')) {
        const key = this.parseConditional();
        this.expectPunct(']');
        expr = this.node({ type: 'Member', object: expr, property: key, computed: true, optional: false });
        continue;
      }
      if (this.matchPunct('(')) {
        const args: ExprNode[] = [];
        if (!this.matchPunct(')')) {
          for (;;) {
            args.push(this.parseConditional());
            if (this.matchPunct(')')) break;
            this.expectPunct(',');
          }
        }
        expr = this.node({ type: 'Call', callee: expr, args });
        continue;
      }
      break;
    }
    return expr;
  }

  private parsePrimary(): ExprNode {
    const token = this.peek();
    if (token.kind === 'number' || token.kind === 'string') {
      this.index++;
      return this.node({ type: 'Literal', value: token.value });
    }
    if (token.kind === 'identifier') {
      this.index++;
      const name = String(token.value);
      if (name === 'true') return this.node({ type: 'Literal', value: true });
      if (name === 'false') return this.node({ type: 'Literal', value: false });
      if (name === 'null') return this.node({ type: 'Literal', value: null });
      if (name === 'undefined') return this.node({ type: 'Literal', value: undefined });
      if (RESERVED_WORDS.has(name)) throw new Error(`"${name}" is not supported in expressions.`);
      return this.node({ type: 'Identifier', name });
    }
    if (this.matchPunct('(')) {
      const expr = this.parseConditional();
      this.expectPunct(')');
      return expr;
    }
    if (this.matchPunct('[')) {
      const elements: ExprNode[] = [];
      if (!this.matchPunct(']')) {
        for (;;) {
          if (elements.length >= MAX_ARRAY_LITERAL) throw new Error('Array literal is too large.');
          elements.push(this.parseConditional());
          if (this.matchPunct(']')) break;
          this.expectPunct(',');
          if (this.matchPunct(']')) break;
        }
      }
      return this.node({ type: 'ArrayLiteral', elements });
    }
    if (this.matchPunct('{')) {
      const properties: Array<{ key: string; value: ExprNode }> = [];
      if (!this.matchPunct('}')) {
        for (;;) {
          if (properties.length >= MAX_OBJECT_LITERAL_KEYS) throw new Error('Object literal is too large.');
          const keyToken = this.next();
          let key: string;
          if (keyToken.kind === 'identifier' || keyToken.kind === 'string') key = String(keyToken.value);
          else if (keyToken.kind === 'number') key = String(keyToken.value);
          else throw new Error(`Expected an object key ${this.describe(keyToken)}.`);
          if (BLOCKED_PROPERTIES.has(key)) throw new Error(`Property name "${key}" is not allowed in expressions.`);
          this.expectPunct(':');
          properties.push({ key, value: this.parseConditional() });
          if (this.matchPunct('}')) break;
          this.expectPunct(',');
          if (this.matchPunct('}')) break;
        }
      }
      return this.node({ type: 'ObjectLiteral', properties });
    }
    throw this.unexpected(token);
  }
}

const STRING_METHODS_WITH_NO_ARGS = new Set([
  'toUpperCase',
  'toLowerCase',
  'trim',
  'trimStart',
  'trimEnd',
  'toString',
]);

class Evaluator {
  private steps = 0;

  constructor(private readonly ctx: ExpressionContext) {}

  private tick(): void {
    this.steps++;
    if (this.steps > MAX_STEPS) throw new Error('Expression is too complex to evaluate.');
  }

  evaluate(node: ExprNode): unknown {
    this.tick();
    switch (node.type) {
      case 'Literal':
        return node.value;
      case 'Identifier':
        return this.resolveIdentifier(node.name);
      case 'Unary':
        return this.evalUnary(node.op, node.argument);
      case 'Binary': {
        const left = this.evaluate(node.left);
        const right = this.evaluate(node.right);
        return this.evalBinary(node.op, left, right);
      }
      case 'Logical':
        return this.evalLogical(node.op, node.left, node.right);
      case 'Conditional':
        return this.truthy(this.evaluate(node.test))
          ? this.evaluate(node.consequent)
          : this.evaluate(node.alternate);
      case 'Member':
        return this.evalMember(node);
      case 'Call':
        return this.evalCall(node);
      case 'ArrayLiteral': {
        if (node.elements.length > MAX_ARRAY_LITERAL) throw new Error('Array literal is too large.');
        return node.elements.map((element) => this.evaluate(element));
      }
      case 'ObjectLiteral': {
        const out: Record<string, unknown> = {};
        for (const property of node.properties) {
          const value = this.evaluate(property.value);
          Object.defineProperty(out, property.key, {
            value,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        return out;
      }
      default:
        throw new Error('Unsupported expression.');
    }
  }

  private resolveIdentifier(name: string): unknown {
    switch (name) {
      case '$json':
        return this.ctx.$json;
      case '$node':
        return this.ctx.$node;
      case '$vars':
        return this.ctx.$vars;
      case '$now':
        return this.ctx.$now;
      case '$today':
        return this.ctx.$today;
      case '$itemIndex':
        return this.ctx.$itemIndex;
      case '$workflow':
        return this.ctx.$workflow;
      case '$execution':
        return this.ctx.$execution;
      case '$if':
      case '$max':
      case '$min':
        throw new Error(`${name}() must be called as a function.`);
      case 'JSON':
        throw new Error('JSON can only be used as JSON.stringify(value).');
      case 'String':
      case 'Number':
      case 'Boolean':
        throw new Error(`${name}() must be called as a function.`);
      default:
        throw new Error(`Unknown identifier "${truncateName(name)}".`);
    }
  }

  private truthy(value: unknown): boolean {
    return Boolean(value);
  }

  private evalUnary(op: UnaryOperator, argument: ExprNode): unknown {
    if (op === '!') return !this.truthy(this.evaluate(argument));
    const value = this.evaluate(argument);
    if (typeof value !== 'number') throw new Error(`Unary "${op}" expects a number.`);
    return op === '-' ? -value : value;
  }

  private evalBinary(op: BinaryOperator, left: unknown, right: unknown): unknown {
    switch (op) {
      case '===':
        return left === right;
      case '!==':
        return left !== right;
      case '==':
        return this.looseEqual(left, right);
      case '!=':
        return !this.looseEqual(left, right);
      case '+':
        if (typeof left === 'string' || typeof right === 'string') {
          return this.guardString(this.toText(left) + this.toText(right));
        }
        if (typeof left === 'number' && typeof right === 'number') return left + right;
        throw new Error('Operator "+" expects numbers, or at least one string.');
      case '-':
      case '*':
      case '/':
      case '%': {
        if (typeof left !== 'number' || typeof right !== 'number') {
          throw new Error(`Operator "${op}" expects numbers.`);
        }
        if (op === '-') return left - right;
        if (op === '*') return left * right;
        if (op === '/') return left / right;
        return left % right;
      }
      case '<':
      case '<=':
      case '>':
      case '>=': {
        if (typeof left === 'number' && typeof right === 'number') {
          if (op === '<') return left < right;
          if (op === '<=') return left <= right;
          if (op === '>') return left > right;
          return left >= right;
        }
        if (typeof left === 'string' && typeof right === 'string') {
          if (op === '<') return left < right;
          if (op === '<=') return left <= right;
          if (op === '>') return left > right;
          return left >= right;
        }
        throw new Error(`Operator "${op}" expects two numbers or two strings.`);
      }
      default:
        throw new Error('Unsupported operator.');
    }
  }

  private evalLogical(op: LogicalOperator, leftNode: ExprNode, rightNode: ExprNode): unknown {
    const left = this.evaluate(leftNode);
    if (op === '&&') return this.truthy(left) ? this.evaluate(rightNode) : left;
    if (op === '||') return this.truthy(left) ? left : this.evaluate(rightNode);
    return left === null || left === undefined ? this.evaluate(rightNode) : left;
  }

  private looseEqual(left: unknown, right: unknown): boolean {
    if (left === right) return true;
    if ((left === null && right === undefined) || (left === undefined && right === null)) return true;
    if (typeof left === 'number' && typeof right === 'string') return this.numberEqualsString(left, right);
    if (typeof left === 'string' && typeof right === 'number') return this.numberEqualsString(right, left);
    if (typeof left === 'boolean') return this.looseEqual(left ? 1 : 0, right);
    if (typeof right === 'boolean') return this.looseEqual(left, right ? 1 : 0);
    return false;
  }

  private numberEqualsString(num: number, text: string): boolean {
    const trimmed = text.trim();
    if (trimmed === '') return num === 0;
    return Number(trimmed) === num;
  }

  private evalMember(node: Extract<ExprNode, { type: 'Member' }>): unknown {
    const base = this.evaluate(node.object);
    if (node.optional && (base === null || base === undefined)) return undefined;

    let key: string;
    if (node.computed) {
      const rawKey = this.evaluate(node.property as ExprNode);
      if (typeof rawKey !== 'string' && typeof rawKey !== 'number') {
        throw new Error('Property name must be a string or number.');
      }
      key = String(rawKey);
    } else {
      key = node.property as string;
    }

    if (BLOCKED_PROPERTIES.has(key)) {
      throw new Error(`Access to property "${key}" is not allowed.`);
    }
    if (base === null || base === undefined) {
      throw new Error(`Cannot read property "${truncateName(key)}" of ${base === null ? 'null' : 'undefined'}.`);
    }
    return this.readOwn(base, key);
  }

  private readOwn(base: unknown, key: string): unknown {
    if (typeof base === 'string') {
      if (key === 'length') return base.length;
      if (/^(0|[1-9]\d*)$/.test(key)) {
        const index = Number(key);
        if (Number.isSafeInteger(index) && index < base.length) return base[index];
      }
      return undefined;
    }
    if (typeof base !== 'object' || base === null) return undefined;
    const desc = Object.getOwnPropertyDescriptor(base, key);
    if (!desc) return undefined;
    if ('get' in desc || 'set' in desc) throw new Error(`Property "${truncateName(key)}" is not accessible.`);
    if (typeof desc.value === 'function') throw new Error(`Property "${truncateName(key)}" is not a readable value.`);
    return desc.value;
  }

  private evalCall(node: Extract<ExprNode, { type: 'Call' }>): unknown {
    const { callee, args } = node;
    if (callee.type === 'Identifier') {
      if (callee.name === '$if') {
        if (args.length !== 3) {
          throw new Error('$if() expects 3 arguments: condition, value if true, value if false.');
        }
        // Only the chosen branch runs, so an unused branch cannot throw.
        return this.truthy(this.evaluate(args[0])) ? this.evaluate(args[1]) : this.evaluate(args[2]);
      }
      if (callee.name === '$max' || callee.name === '$min') {
        const values = args.map((arg) => this.evaluate(arg));
        return this.callDateExtremum(callee.name, values);
      }
      if (!SAFE_GLOBAL_FUNCTIONS.has(callee.name)) {
        throw new Error(`Unknown function "${truncateName(callee.name)}".`);
      }
      const values = args.map((arg) => this.evaluate(arg));
      return this.callGlobal(callee.name, values);
    }
    if (callee.type !== 'Member' || callee.computed) {
      throw new Error('Only safe built-in helpers can be called.');
    }
    const name = callee.property as string;
    if (BLOCKED_PROPERTIES.has(name)) throw new Error(`Access to property "${name}" is not allowed.`);
    if (callee.object.type === 'Identifier' && callee.object.name === 'JSON') {
      if (name !== 'stringify') throw new Error(`JSON.${truncateName(name)} is not available in expressions.`);
      return this.jsonStringify(args.map((arg) => this.evaluate(arg)));
    }
    const target = this.evaluate(callee.object);
    if (target === null || target === undefined) {
      throw new Error(`Cannot call "${truncateName(name)}" on ${target === null ? 'null' : 'undefined'}.`);
    }
    const values = args.map((arg) => this.evaluate(arg));
    return this.callHelper(target, name, values);
  }

  private callGlobal(name: string, args: unknown[]): unknown {
    if (args.length > 1) throw new Error(`${name}() expects at most 1 argument.`);
    if (name === 'Boolean') return args.length === 0 ? false : this.truthy(args[0]);
    if (name === 'String') {
      if (args.length === 0) return '';
      return this.guardString(this.toText(args[0]));
    }
    if (args.length === 0) return 0;
    const value = args[0];
    if (value === null) return 0;
    if (value === undefined) return NaN;
    if (typeof value === 'number') return value;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed === '' ? 0 : Number(trimmed);
    }
    throw new Error('Number() accepts only numbers, strings, booleans, null, or undefined in expressions.');
  }

  private callDateExtremum(name: '$max' | '$min', args: unknown[]): string {
    if (args.length === 0) throw new Error(`${name}() expects at least 1 date argument.`);
    let best: number | undefined;
    const visit = (value: unknown, depth: number): void => {
      this.tick();
      if (Array.isArray(value)) {
        if (depth >= 4) throw new Error(`${name}() date arrays are nested too deeply.`);
        if (value.length > MAX_ARRAY_RESULT) throw new Error(`${name}() received too many dates.`);
        for (const entry of value) visit(entry, depth + 1);
        return;
      }
      const ms = this.dateArgToMs(name, value);
      if (best === undefined || (name === '$max' ? ms > best : ms < best)) best = ms;
    };
    for (const arg of args) visit(arg, 0);
    if (best === undefined) throw new Error(`${name}() expects at least 1 date argument.`);
    return new Date(best).toISOString();
  }

  private dateArgToMs(name: '$max' | '$min', value: unknown): number {
    if (value instanceof Date) {
      const ms = value.getTime();
      if (Number.isFinite(ms)) return ms;
      throw new Error(`${name}() could not read an invalid Date value.`);
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      const ms = new Date(value).getTime();
      if (Number.isFinite(ms)) return ms;
      throw new Error(`${name}() received a number that is not a valid date.`);
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed && trimmed.length <= 120) {
        const ms = Date.parse(trimmed);
        if (Number.isFinite(ms)) return ms;
      }
      throw new Error(
        `${name}() could not read the date "${truncateName(value.trim())}". Use ISO dates such as 2027-01-02T15:04:05Z.`,
      );
    }
    const kind = value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value;
    throw new Error(`${name}() expects dates as ISO text, epoch milliseconds, or Date values; got ${kind}.`);
  }

  private callHelper(target: unknown, name: string, args: unknown[]): unknown {
    if (typeof target === 'string') return this.callStringMethod(target, name, args);
    if (Array.isArray(target)) return this.callArrayMethod(target, name, args);
    if (typeof target === 'number') return this.callNumberMethod(target, name, args);
    if (typeof target === 'boolean') return this.callBooleanMethod(target, name, args);
    throw new Error(`Method "${truncateName(name)}" is not available on this value.`);
  }

  private checkArgs(name: string, args: unknown[], min: number, max: number): void {
    if (args.length < min || args.length > max) {
      const expected = min === max ? String(min) : `${min} to ${max}`;
      throw new Error(`Helper "${name}" expects ${expected} argument${max === 1 && min === 1 ? '' : 's'}.`);
    }
  }

  private argString(args: unknown[], index: number, helper: string): string {
    const value = args[index];
    if (typeof value !== 'string') {
      throw new Error(`Helper "${helper}" argument ${index + 1} must be a string.`);
    }
    return value;
  }

  private argNumber(args: unknown[], index: number, helper: string): number {
    const value = args[index];
    if (typeof value !== 'number') {
      throw new Error(`Helper "${helper}" argument ${index + 1} must be a number.`);
    }
    return value;
  }

  private guardString(value: string): string {
    if (value.length > MAX_STRING_LENGTH) throw new Error('Expression result is too long.');
    return value;
  }

  private toText(value: unknown): string {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) return this.joinArray(value, ',');
    if (typeof value === 'object') return '[object Object]';
    throw new Error('This value cannot be converted to text.');
  }

  private joinElement(item: unknown, sep: string, depth: number): string {
    if (item === null || item === undefined) return '';
    if (typeof item === 'string') return item;
    if (typeof item === 'number' || typeof item === 'boolean') return String(item);
    if (Array.isArray(item)) return this.joinArray(item, sep, depth + 1);
    if (typeof item === 'object') return '[object Object]';
    return '';
  }

  private joinArray(items: unknown[], sep: string, depth = 0): string {
    if (depth > 8) throw new Error('Value is nested too deeply.');
    const parts: string[] = [];
    let total = 0;
    for (const item of items) {
      this.tick();
      const piece = this.joinElement(item, sep, depth);
      total += piece.length + (parts.length > 0 ? sep.length : 0);
      if (total > MAX_STRING_LENGTH) throw new Error('Expression result is too long.');
      parts.push(piece);
    }
    return parts.join(sep);
  }

  private callStringMethod(target: string, name: string, args: unknown[]): unknown {
    if (STRING_METHODS_WITH_NO_ARGS.has(name)) {
      this.checkArgs(name, args, 0, 0);
      if (name === 'toString') return target;
      if (name === 'trimStart') return target.trimStart();
      if (name === 'trimEnd') return target.trimEnd();
      return target[name as 'toUpperCase' | 'toLowerCase' | 'trim']();
    }
    switch (name) {
      case 'includes':
      case 'startsWith':
      case 'endsWith':
      case 'indexOf':
      case 'lastIndexOf': {
        this.checkArgs(name, args, 1, 2);
        const search = this.argString(args, 0, name);
        const position = args.length === 2 ? this.argNumber(args, 1, name) : undefined;
        if (name === 'includes') return target.includes(search, position);
        if (name === 'startsWith') return target.startsWith(search, position);
        if (name === 'endsWith') return target.endsWith(search, position);
        if (name === 'indexOf') return target.indexOf(search, position);
        return target.lastIndexOf(search, position);
      }
      case 'slice':
      case 'substring': {
        this.checkArgs(name, args, 0, 2);
        const start = args.length >= 1 ? this.argNumber(args, 0, name) : undefined;
        const end = args.length >= 2 ? this.argNumber(args, 1, name) : undefined;
        return name === 'slice' ? target.slice(start, end) : target.substring(start ?? 0, end);
      }
      case 'charAt':
      case 'at': {
        this.checkArgs(name, args, 0, 1);
        const index = args.length === 1 ? this.argNumber(args, 0, name) : 0;
        return name === 'charAt' ? target.charAt(index) : target.at(index);
      }
      case 'split': {
        this.checkArgs(name, args, 1, 2);
        const separator = this.argString(args, 0, name);
        let limit: number | undefined;
        if (args.length === 2) {
          const rawLimit = this.argNumber(args, 1, name);
          if (!Number.isFinite(rawLimit) || rawLimit < 0) {
            throw new Error('Helper "split" limit must be a number of 0 or more.');
          }
          limit = Math.min(Math.trunc(rawLimit), MAX_ARRAY_RESULT);
        }
        if (separator === '') {
          const count = limit === undefined ? target.length : Math.min(target.length, limit);
          if (count > MAX_ARRAY_RESULT) throw new Error('Expression result is too large.');
        } else if (limit === undefined) {
          let count = 1;
          let found = target.indexOf(separator);
          while (found !== -1) {
            count++;
            if (count > MAX_ARRAY_RESULT) throw new Error('Expression result is too large.');
            found = target.indexOf(separator, found + separator.length);
          }
        }
        const parts = limit === undefined ? target.split(separator) : target.split(separator, limit);
        if (parts.length > MAX_ARRAY_RESULT) throw new Error('Expression result is too large.');
        return parts;
      }
      case 'replace': {
        this.checkArgs(name, args, 2, 2);
        const search = this.argString(args, 0, name);
        const replacement = this.argString(args, 1, name);
        return this.guardString(target.replace(search, replacement));
      }
      case 'replaceAll': {
        this.checkArgs(name, args, 2, 2);
        const search = this.argString(args, 0, name);
        const replacement = this.argString(args, 1, name);
        if (search === '') throw new Error('Helper "replaceAll" needs a non-empty search string.');
        let count = 0;
        let found = target.indexOf(search);
        while (found !== -1) {
          count++;
          if (count > 10000) throw new Error('Expression result is too large.');
          found = target.indexOf(search, found + search.length);
        }
        const projected = target.length + count * (replacement.length - search.length);
        if (projected > MAX_STRING_LENGTH) throw new Error('Expression result is too long.');
        return this.guardString(target.replaceAll(search, replacement));
      }
      case 'padStart':
      case 'padEnd': {
        this.checkArgs(name, args, 1, 2);
        const rawLength = this.argNumber(args, 0, name);
        if (!Number.isFinite(rawLength) || rawLength < 0) {
          throw new Error(`Helper "${name}" length must be a number of 0 or more.`);
        }
        const targetLength = Math.min(Math.trunc(rawLength), MAX_STRING_LENGTH);
        if (Math.trunc(rawLength) > MAX_STRING_LENGTH) throw new Error('Expression result is too long.');
        const pad = args.length === 2 ? this.argString(args, 1, name) : ' ';
        const result = name === 'padStart' ? target.padStart(targetLength, pad) : target.padEnd(targetLength, pad);
        return this.guardString(result);
      }
      case 'repeat': {
        this.checkArgs(name, args, 1, 1);
        const count = this.argNumber(args, 0, name);
        if (!Number.isInteger(count) || count < 0) {
          throw new Error('Helper "repeat" expects a whole number of 0 or more.');
        }
        if (count > 10000 || target.length * count > MAX_STRING_LENGTH) {
          throw new Error('Expression result is too long.');
        }
        return this.guardString(target.repeat(count));
      }
      case 'concat': {
        const extra = args.map((_, index) => this.argString(args, index, name));
        const total = target.length + extra.reduce((sum, part) => sum + part.length, 0);
        if (total > MAX_STRING_LENGTH) throw new Error('Expression result is too long.');
        return this.guardString(target + extra.join(''));
      }
      default:
        throw new Error(`String method "${truncateName(name)}" is not available in expressions.`);
    }
  }

  private callArrayMethod(target: unknown[], name: string, args: unknown[]): unknown {
    switch (name) {
      case 'includes':
      case 'indexOf': {
        this.checkArgs(name, args, 1, 2);
        const from = args.length === 2 ? this.argNumber(args, 1, name) : undefined;
        return name === 'includes' ? target.includes(args[0], from) : target.indexOf(args[0], from);
      }
      case 'join':
      case 'toString': {
        this.checkArgs(name, args, 0, name === 'join' ? 1 : 0);
        const sep = name === 'join' && args.length === 1 ? this.argString(args, 0, name) : ',';
        return this.guardString(this.joinArray(target, sep));
      }
      case 'slice': {
        this.checkArgs(name, args, 0, 2);
        const start = args.length >= 1 ? this.argNumber(args, 0, name) : undefined;
        const end = args.length >= 2 ? this.argNumber(args, 1, name) : undefined;
        return target.slice(start, end);
      }
      case 'at': {
        this.checkArgs(name, args, 0, 1);
        const index = args.length === 1 ? this.argNumber(args, 0, name) : 0;
        return target.at(index);
      }
      case 'concat': {
        if (args.length > 50) throw new Error('Helper "concat" expects at most 50 arguments.');
        const out = target.slice();
        for (const item of args) {
          this.tick();
          if (Array.isArray(item)) {
            if (out.length + item.length > MAX_ARRAY_RESULT) throw new Error('Expression result is too large.');
            for (const entry of item) {
              this.tick();
              out.push(entry);
            }
          } else {
            if (out.length >= MAX_ARRAY_RESULT) throw new Error('Expression result is too large.');
            out.push(item);
          }
        }
        return out;
      }
      default:
        throw new Error(`Array method "${truncateName(name)}" is not available in expressions.`);
    }
  }

  private callNumberMethod(target: number, name: string, args: unknown[]): unknown {
    switch (name) {
      case 'toString': {
        this.checkArgs(name, args, 0, 1);
        const radix = args.length === 1 ? this.argNumber(args, 0, name) : 10;
        if (!Number.isInteger(radix) || radix < 2 || radix > 36) {
          throw new Error('Helper "toString" radix must be a whole number from 2 to 36.');
        }
        return this.guardString(target.toString(radix));
      }
      case 'toFixed': {
        this.checkArgs(name, args, 0, 1);
        const digits = args.length === 1 ? this.argNumber(args, 0, name) : 0;
        if (!Number.isInteger(digits) || digits < 0 || digits > 100) {
          throw new Error('Helper "toFixed" digits must be a whole number from 0 to 100.');
        }
        return this.guardString(target.toFixed(digits));
      }
      default:
        throw new Error(`Number method "${truncateName(name)}" is not available in expressions.`);
    }
  }

  private callBooleanMethod(target: boolean, name: string, args: unknown[]): unknown {
    if (name === 'toString') {
      this.checkArgs(name, args, 0, 0);
      return String(target);
    }
    throw new Error(`Boolean method "${truncateName(name)}" is not available in expressions.`);
  }

  private toSafePlain(value: unknown, depth: number, stack: Set<object>): unknown {
    this.tick();
    if (depth > 24) throw new Error('Value is nested too deeply to convert to JSON.');
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }
    if (typeof value !== 'object') return undefined;
    if (stack.has(value)) throw new Error('Value is circular and cannot be converted to JSON.');
    stack.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > MAX_ARRAY_RESULT * 2) throw new Error('Value is too large to convert to JSON.');
        const out: unknown[] = [];
        for (let i = 0; i < value.length; i++) {
          this.tick();
          const desc = Object.getOwnPropertyDescriptor(value, String(i));
          if (desc && (desc.get || desc.set)) throw new Error('Accessor properties cannot be serialized.');
          const item = desc && 'value' in desc ? desc.value : undefined;
          if (typeof item === 'function' || typeof item === 'symbol') {
            out.push(null);
          } else {
            out.push(this.toSafePlain(item, depth + 1, stack));
          }
        }
        return out;
      }
      const keys = Object.keys(value);
      if (keys.length > 5000) throw new Error('Value has too many keys to convert to JSON.');
      const out: Record<string, unknown> = {};
      for (const key of keys) {
        this.tick();
        const desc = Object.getOwnPropertyDescriptor(value, key);
        if (!desc) continue;
        if (desc.get || desc.set) throw new Error('Accessor properties cannot be serialized.');
        if (typeof desc.value === 'function' || typeof desc.value === 'symbol') continue;
        const safe = this.toSafePlain(desc.value, depth + 1, stack);
        if (safe === undefined) continue;
        Object.defineProperty(out, key, { value: safe, enumerable: true, writable: true, configurable: true });
      }
      return out;
    } finally {
      stack.delete(value);
    }
  }

  private jsonStringify(args: unknown[]): unknown {
    if (args.length < 1 || args.length > 3) {
      throw new Error('JSON.stringify expects 1 to 3 arguments.');
    }
    let replacer: string[] | number[] | undefined;
    if (args.length >= 2 && args[1] !== null && args[1] !== undefined) {
      const value = args[1];
      if (
        !Array.isArray(value) ||
        value.length > 100 ||
        !value.every((entry) => typeof entry === 'string' || typeof entry === 'number')
      ) {
        throw new Error('JSON.stringify replacer must be null or an array of strings or numbers in expressions.');
      }
      replacer = value as string[] | number[];
    }
    let space: string | number | undefined;
    if (args.length >= 3 && args[2] !== null && args[2] !== undefined) {
      const raw = args[2];
      if (typeof raw === 'number') {
        if (!Number.isFinite(raw)) throw new Error('JSON.stringify space must be a finite number.');
        space = Math.max(0, Math.min(10, Math.trunc(raw)));
      } else if (typeof raw === 'string') {
        space = raw.slice(0, 10);
      } else {
        throw new Error('JSON.stringify space must be a number or string in expressions.');
      }
    }
    const plain = this.toSafePlain(args[0], 0, new Set<object>());
    let text: string | undefined;
    try {
      text = JSON.stringify(plain, replacer, space);
    } catch {
      throw new Error('Value cannot be converted to JSON.');
    }
    if (text === undefined) return undefined;
    return this.guardString(text);
  }
}

function evaluateCompiled(source: string, ctx: ExpressionContext): unknown {
  try {
    const ast = new Parser(source).parse();
    const result = new Evaluator(ctx).evaluate(ast);
    if (typeof result === 'function' || typeof result === 'symbol') {
      throw new Error('This value cannot be returned from an expression.');
    }
    if (typeof result === 'string' && result.length > MAX_STRING_LENGTH) {
      throw new Error('Expression result is too long.');
    }
    return result;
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
  const output = text.replace(/\{\{([\s\S]+?)\}\}/g, (_match, source: string) => {
    if (!source.trim()) return '';
    return stringifyValue(evaluateCompiled(source, ctx));
  });
  if (output.length > MAX_STRING_LENGTH) {
    throw new Error(`Expression error: interpolated text is longer than ${MAX_STRING_LENGTH} characters.`);
  }
  return output;
}

function resolveValueAt(value: unknown, ctx: ExpressionContext, depth: number): unknown {
  if (depth > MAX_RESOLVE_DEPTH) {
    throw new Error(`Expression error: value is nested too deeply (limit ${MAX_RESOLVE_DEPTH}).`);
  }
  if (typeof value === 'string') return resolveString(value, ctx);
  if (Array.isArray(value)) return value.map((entry) => resolveValueAt(entry, ctx, depth + 1));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      // Never let workflow config keys change object prototypes.
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      Object.defineProperty(out, key, {
        value: resolveValueAt(entry, ctx, depth + 1),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

/** Resolve strings, arrays, and plain objects recursively. Other values pass through. */
export function resolveValue(value: unknown, ctx: ExpressionContext): unknown {
  return resolveValueAt(value, ctx, 0);
}

/** Resolve a string expression and coerce the result back to text. */
export function resolveText(value: unknown, ctx: ExpressionContext): string {
  const resolved = typeof value === 'string' ? resolveString(value, ctx) : value;
  return stringifyValue(resolved);
}
