/**
 * A small, safe YAML parser and builder for the YAML node. It supports a
 * documented subset (block mappings and sequences, comments, quoted and plain
 * scalars, flow [] and {}, and | or > block scalars). Anchors, aliases, tags,
 * directives, document markers, and tabs for indentation are rejected with a
 * line number. Pure functions only; no network calls or dependencies.
 */

export const YAML_LIMITS = {
  maxChars: 1_000_000,
  maxLines: 20_000,
  maxDepth: 64,
  maxNodes: 50_000,
  maxOutputChars: 1_000_000,
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function lineError(lineNo: number, message: string): Error {
  return new Error(`YAML line ${lineNo}: ${message}`);
}

/** Set an own data property safely, including keys such as __proto__. */
function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function countLeadingSpaces(text: string): number {
  let count = 0;
  while (count < text.length && text[count] === ' ') count += 1;
  return count;
}

interface RawLine {
  lineNo: number;
  raw: string;
  indent: number;
  content: string;
  blank: boolean;
  tabIndent: boolean;
}

/** Strip a # comment that is at the start of the text or after whitespace, outside quotes. */
function stripYamlComment(text: string): string {
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote === "'") {
      if (ch === "'") {
        if (text[i + 1] === "'") i += 1;
        else quote = null;
      }
      continue;
    }
    if (quote === '"') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '"') quote = null;
      continue;
    }
    if ((ch === "'" || ch === '"') && (i === 0 || /[\s[{,:]/.test(text[i - 1]))) {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      return text.slice(0, i).trimEnd();
    }
  }
  return text.trimEnd();
}

function readQuoted(
  text: string,
  start: number,
  lineNo: number,
): { value: string; next: number } {
  if (text[start] === "'") {
    let value = '';
    let i = start + 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "'") {
        if (text[i + 1] === "'") {
          value += "'";
          i += 2;
        } else {
          return { value, next: i + 1 };
        }
      } else {
        value += ch;
        i += 1;
      }
    }
    throw lineError(lineNo, 'Unterminated single-quoted string.');
  }
  if (text[start] === '"') {
    let i = start + 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        const token = text.slice(start, i + 1);
        try {
          return { value: JSON.parse(token) as string, next: i + 1 };
        } catch {
          throw lineError(
            lineNo,
            'Invalid double-quoted string. Use JSON escapes such as \\n, \\", and \\\\ only.',
          );
        }
      }
      i += 1;
    }
    throw lineError(lineNo, 'Unterminated double-quoted string.');
  }
  throw lineError(lineNo, 'Expected a quoted string.');
}

const INT_PATTERN = /^[-+]?(?:0|[1-9][0-9]*)$/;
const FLOAT_PATTERN = /^[-+]?(?:(?:[0-9]+\.[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?|[0-9]+[eE][-+]?[0-9]+)$/;

/** Parse a YAML plain scalar (null, boolean, decimal number, or string). */
function parsePlainScalar(raw: string, lineNo: number): unknown {
  const text = raw.trim();
  if (!text) return null;
  if (/^[&*!]/.test(text)) {
    throw lineError(lineNo, 'Anchors, aliases, and tags are not supported. Remove &, *, and ! values.');
  }
  if (/^[@`]/.test(text)) {
    throw lineError(lineNo, `Plain values cannot start with "${text[0]}". Put quotes around the value.`);
  }
  if (/^(?:[-?:])(?:\s|$)/.test(text)) {
    throw lineError(lineNo, `Plain values cannot start with "${text.slice(0, 2)}". Put quotes around the value.`);
  }
  if (text.includes(': ')) {
    throw lineError(lineNo, 'Plain values cannot contain ": ". Put quotes around the value.');
  }
  if (/^(?:null|Null|NULL|~)$/.test(text)) return null;
  if (/^(?:true|True|TRUE)$/.test(text)) return true;
  if (/^(?:false|False|FALSE)$/.test(text)) return false;
  if (/^[-+]?\.(?:inf|Inf|INF|nan|NaN|NAN)$/.test(text)) {
    throw lineError(lineNo, `Unsupported number "${text}". Use a finite decimal number.`);
  }
  if (INT_PATTERN.test(text) || FLOAT_PATTERN.test(text)) {
    const number = Number(text);
    if (!Number.isFinite(number)) {
      throw lineError(lineNo, `Unsupported number "${text}". Use a finite decimal number.`);
    }
    return number;
  }
  return text;
}

/** Find the mapping colon: at flow depth 0, outside quotes, followed by whitespace or end. */
function findMappingColon(content: string): number {
  let quote: "'" | '"' | null = null;
  let depth = 0;
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (quote === "'") {
      if (ch === "'") {
        if (content[i + 1] === "'") i += 1;
        else quote = null;
      }
      continue;
    }
    if (quote === '"') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '"') quote = null;
      continue;
    }
    if ((ch === "'" || ch === '"') && (i === 0 || /[\s[{,:]/.test(content[i - 1]))) {
      quote = ch;
      continue;
    }
    if (ch === '[' || ch === '{') {
      depth += 1;
      continue;
    }
    if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (ch === ':' && depth === 0 && (i === content.length - 1 || /\s/.test(content[i + 1]))) {
      return i;
    }
  }
  return -1;
}

function isSequenceLine(content: string): boolean {
  return /^-(?:\s|$)/.test(content);
}

function isBlockScalarHeader(text: string): boolean {
  return /^[|>](?:[+-]|[0-9]+[+-]?|[+-][0-9]+)?$/.test(text.trim());
}

function foldLines(lines: string[]): string {
  let out = '';
  let prev: 'text' | 'blank' | 'more' | null = null;
  for (const line of lines) {
    const isBlank = line === '';
    const isMore = !isBlank && /^[ \t]/.test(line);
    if (prev === null) out = line;
    else if (isBlank) out += '\n';
    else if (prev === 'blank') out += line;
    else if (isMore || prev === 'more') out += `\n${line}`;
    else out += ` ${line}`;
    prev = isBlank ? 'blank' : isMore ? 'more' : 'text';
  }
  return out;
}

/** Parser for JSON-style and simple YAML flow [] and {} literals. */
class FlowParser {
  private pos = 0;
  private nodes = 0;

  constructor(
    private readonly text: string,
    private readonly lineNo: number,
    private readonly baseDepth: number,
  ) {}

  private fail(message: string): Error {
    return lineError(this.lineNo, message);
  }

  private bump(depth: number): void {
    if (depth > YAML_LIMITS.maxDepth) {
      throw new Error(`YAML is nested too deeply (max ${YAML_LIMITS.maxDepth} levels).`);
    }
    this.nodes += 1;
    if (this.nodes > YAML_LIMITS.maxNodes) {
      throw this.fail(`YAML has too many values (max ${YAML_LIMITS.maxNodes}).`);
    }
  }

  private skipWs(): void {
    while (this.pos < this.text.length && /[ \t]/.test(this.text[this.pos])) this.pos += 1;
  }

  parseComplete(): unknown {
    const value = this.parseValue(this.baseDepth);
    this.skipWs();
    if (this.pos < this.text.length) throw this.fail('Unexpected text after the flow value.');
    return value;
  }

  private parseValue(depth: number): unknown {
    this.skipWs();
    const ch = this.text[this.pos];
    if (ch === undefined) throw this.fail('Missing value in the flow collection.');
    if (ch === '[') return this.parseSequence(depth + 1);
    if (ch === '{') return this.parseMapping(depth + 1);
    if (ch === '"' || ch === "'") {
      this.bump(depth);
      const quoted = readQuoted(this.text, this.pos, this.lineNo);
      this.pos = quoted.next;
      return quoted.value;
    }
    return this.parsePlain(depth);
  }

  private parsePlain(depth: number): unknown {
    this.bump(depth);
    const start = this.pos;
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos];
      if (ch === ',' || ch === ']' || ch === '}') break;
      if (ch === '[' || ch === '{') {
        throw this.fail('Unexpected "[" or "{" inside a plain value. Put quotes around the value.');
      }
      this.pos += 1;
    }
    const raw = this.text.slice(start, this.pos).trim();
    if (!raw) throw this.fail('Missing value in the flow collection.');
    return parsePlainScalar(raw, this.lineNo);
  }

  private parseSequence(depth: number): unknown[] {
    this.bump(depth);
    this.pos += 1; // [
    const out: unknown[] = [];
    this.skipWs();
    if (this.text[this.pos] === ']') {
      this.pos += 1;
      return out;
    }
    while (true) {
      out.push(this.parseValue(depth));
      this.skipWs();
      const ch = this.text[this.pos];
      if (ch === ',') {
        this.pos += 1;
        this.skipWs();
        if (this.text[this.pos] === ']') {
          this.pos += 1;
          break;
        }
        continue;
      }
      if (ch === ']') {
        this.pos += 1;
        break;
      }
      throw this.fail('Expected "," or "]" in the flow list.');
    }
    return out;
  }

  private parseMapping(depth: number): Record<string, unknown> {
    this.bump(depth);
    this.pos += 1; // {
    const out: Record<string, unknown> = {};
    this.skipWs();
    if (this.text[this.pos] === '}') {
      this.pos += 1;
      return out;
    }
    while (true) {
      this.skipWs();
      let key = '';
      const ch = this.text[this.pos];
      if (ch === '"' || ch === "'") {
        const quoted = readQuoted(this.text, this.pos, this.lineNo);
        key = quoted.value;
        this.pos = quoted.next;
      } else {
        const start = this.pos;
        while (this.pos < this.text.length) {
          const c = this.text[this.pos];
          if (c === ':' || c === ',' || c === '}' || c === ']' || c === '[' || c === '{') break;
          this.pos += 1;
        }
        key = this.text.slice(start, this.pos).trim();
        if (!key) throw this.fail('Missing key in the flow mapping.');
        if (/^[&*!]/.test(key)) {
          throw this.fail('Anchors, aliases, and tags are not supported.');
        }
      }
      this.skipWs();
      if (this.text[this.pos] !== ':') throw this.fail('Expected ":" after a key in the flow mapping.');
      this.pos += 1;
      const value = this.parseValue(depth);
      if (Object.prototype.hasOwnProperty.call(out, key)) {
        throw this.fail(`Duplicate key "${key}".`);
      }
      setOwn(out, key, value);
      this.skipWs();
      const next = this.text[this.pos];
      if (next === ',') {
        this.pos += 1;
        this.skipWs();
        if (this.text[this.pos] === '}') {
          this.pos += 1;
          break;
        }
        continue;
      }
      if (next === '}') {
        this.pos += 1;
        break;
      }
      throw this.fail('Expected "," or "}" in the flow mapping.');
    }
    return out;
  }
}

class YamlParser {
  private i = 0;
  private nodes = 0;

  constructor(private readonly lines: RawLine[]) {}

  private fail(index: number, message: string): Error {
    const line = this.lines[index];
    return lineError(line?.lineNo ?? 0, message);
  }

  private errorAt(lineNo: number, message: string): Error {
    return lineError(lineNo, message);
  }

  private bump(index: number): void {
    this.nodes += 1;
    if (this.nodes > YAML_LIMITS.maxNodes) {
      throw this.fail(index, `YAML has too many values (max ${YAML_LIMITS.maxNodes}).`);
    }
  }

  private nextNonBlankIndex(from: number): number {
    for (let index = from; index < this.lines.length; index += 1) {
      if (!this.lines[index].blank) return index;
    }
    return -1;
  }

  private checkIndent(index: number): void {
    if (this.lines[index].tabIndent) {
      throw this.fail(index, 'Tabs are not allowed for indentation. Use spaces.');
    }
  }

  parse(): unknown {
    for (let index = 0; index < this.lines.length; index += 1) {
      const line = this.lines[index];
      if (line.blank) continue;
      if (line.indent === 0) {
        if (/^(?:---|\.\.\.)(?:\s|$)/.test(line.content)) {
          throw this.fail(index, 'Document markers (--- or ...) are not supported. Use one document without markers.');
        }
        if (line.content.startsWith('%')) {
          throw this.fail(index, 'YAML directives are not supported.');
        }
      }
    }
    const first = this.nextNonBlankIndex(0);
    if (first === -1) return null;
    this.checkIndent(first);
    this.i = first;
    const baseIndent = this.lines[first].indent;
    const value = this.parseBlock(baseIndent, 0);
    const restIndex = this.nextNonBlankIndex(this.i);
    if (restIndex !== -1) {
      this.checkIndent(restIndex);
      throw this.fail(restIndex, 'Unexpected content. Check the indentation and keys.');
    }
    return value;
  }

  private parseBlock(indent: number, depth: number): unknown {
    if (depth > YAML_LIMITS.maxDepth) {
      throw new Error(`YAML is nested too deeply (max ${YAML_LIMITS.maxDepth} levels).`);
    }
    const index = this.nextNonBlankIndex(this.i);
    if (index === -1) return null;
    this.checkIndent(index);
    const line = this.lines[index];
    if (line.indent < indent) return null;
    if (line.indent > indent) throw this.fail(index, 'Unexpected indentation.');
    this.i = index;
    if (isSequenceLine(line.content)) return this.parseSequence(indent, depth);
    if (findMappingColon(line.content) >= 0) return this.parseMapping(indent, depth);
    this.i = index + 1;
    this.bump(index);
    let value: unknown;
    if (isBlockScalarHeader(line.content)) {
      value = this.parseBlockScalar(line.content, line.lineNo, indent);
    } else {
      value = this.parseInlineValue(line.content, line.lineNo, depth);
    }
    const peek = this.nextNonBlankIndex(this.i);
    if (peek !== -1 && this.lines[peek].indent > indent) {
      this.checkIndent(peek);
      throw this.fail(
        peek,
        'Unexpected indentation. Multi-line plain values are not supported; use quotes or a block scalar.',
      );
    }
    return value;
  }

  private parseMapping(indent: number, depth: number): Record<string, unknown> {
    const map: Record<string, unknown> = {};
    this.parseMappingInto(map, indent, depth);
    return map;
  }

  private parseMappingInto(map: Record<string, unknown>, indent: number, depth: number): void {
    while (true) {
      const index = this.nextNonBlankIndex(this.i);
      if (index === -1) break;
      const line = this.lines[index];
      if (line.indent < indent) break;
      this.checkIndent(index);
      if (line.indent > indent) throw this.fail(index, 'Unexpected indentation.');
      if (isSequenceLine(line.content)) break;
      const colon = findMappingColon(line.content);
      if (colon < 0) throw this.fail(index, 'Expected a "key: value" line.');
      this.i = index + 1;
      this.parseEntryInto(map, line.content.slice(0, colon), line.content.slice(colon + 1), line.lineNo, indent, depth, index);
    }
  }

  private parseEntryInto(
    map: Record<string, unknown>,
    rawKey: string,
    rawValue: string,
    lineNo: number,
    keyIndent: number,
    depth: number,
    index: number,
  ): void {
    const key = this.parseKey(rawKey, lineNo);
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      throw this.errorAt(lineNo, `Duplicate key "${key}".`);
    }
    const rest = rawValue.trim();
    let value: unknown;
    if (rest === '') {
      const nextIndex = this.nextNonBlankIndex(this.i);
      if (nextIndex !== -1) {
        this.checkIndent(nextIndex);
        const next = this.lines[nextIndex];
        if (next.indent > keyIndent || (next.indent === keyIndent && isSequenceLine(next.content))) {
          this.i = nextIndex;
          value = this.parseBlock(next.indent, depth + 1);
        } else {
          value = null;
        }
      } else {
        value = null;
      }
    } else if (isBlockScalarHeader(rest)) {
      value = this.parseBlockScalar(rest, lineNo, keyIndent);
    } else {
      value = this.parseInlineValue(rest, lineNo, depth + 1);
      const peek = this.nextNonBlankIndex(this.i);
      if (peek !== -1) {
        this.checkIndent(peek);
        if (this.lines[peek].indent > keyIndent) {
          throw this.fail(
            peek,
            'Unexpected indentation. Multi-line plain values are not supported; use quotes or a block scalar.',
          );
        }
      }
    }
    this.bump(index);
    setOwn(map, key, value);
  }

  private parseSequence(indent: number, depth: number): unknown[] {
    const items: unknown[] = [];
    while (true) {
      const index = this.nextNonBlankIndex(this.i);
      if (index === -1) break;
      const line = this.lines[index];
      if (line.indent < indent) break;
      this.checkIndent(index);
      if (line.indent > indent) throw this.fail(index, 'Unexpected indentation.');
      if (!isSequenceLine(line.content)) break;
      const afterDash = line.content.slice(1);
      const trimmed = afterDash.trim();
      const spacesAfterDash = afterDash.length - afterDash.trimStart().length;
      const restStartCol = indent + 1 + spacesAfterDash;
      const lineNo = line.lineNo;
      this.i = index + 1;
      if (trimmed === '') {
        const nextIndex = this.nextNonBlankIndex(this.i);
        if (nextIndex !== -1) {
          this.checkIndent(nextIndex);
          const next = this.lines[nextIndex];
          if (next.indent > indent) {
            this.i = nextIndex;
            items.push(this.parseBlock(next.indent, depth + 1));
          } else {
            items.push(null);
          }
        } else {
          items.push(null);
        }
        this.bump(index);
        continue;
      }
      if (isBlockScalarHeader(trimmed)) {
        items.push(this.parseBlockScalar(trimmed, lineNo, indent));
        this.bump(index);
        continue;
      }
      const colon = findMappingColon(trimmed);
      if (colon >= 0) {
        const map: Record<string, unknown> = {};
        this.parseEntryInto(map, trimmed.slice(0, colon), trimmed.slice(colon + 1), lineNo, restStartCol, depth + 1, index);
        this.parseMappingInto(map, restStartCol, depth + 1);
        items.push(map);
        this.bump(index);
        continue;
      }
      items.push(this.parseInlineValue(trimmed, lineNo, depth + 1));
      const peek = this.nextNonBlankIndex(this.i);
      if (peek !== -1) {
        this.checkIndent(peek);
        if (this.lines[peek].indent > indent) {
          throw this.fail(
            peek,
            'Unexpected indentation. Multi-line plain values are not supported; use quotes or a block scalar.',
          );
        }
      }
      this.bump(index);
    }
    return items;
  }

  private parseKey(raw: string, lineNo: number): string {
    const text = raw.trim();
    if (!text) throw this.errorAt(lineNo, 'Missing key before ":".');
    if (/^\?(?:\s|$)/.test(text)) {
      throw this.errorAt(lineNo, 'Explicit "? key" mappings are not supported.');
    }
    if (/^[&*!]/.test(text)) {
      throw this.errorAt(lineNo, 'Anchors, aliases, and tags are not supported.');
    }
    if (text[0] === "'" || text[0] === '"') {
      const quoted = readQuoted(text, 0, lineNo);
      if (text.slice(quoted.next).trim()) {
        throw this.errorAt(lineNo, 'Unexpected text after the quoted key.');
      }
      return quoted.value;
    }
    if (text[0] === '[' || text[0] === '{') {
      throw this.errorAt(lineNo, 'Flow collections are not supported as keys. Use a plain or quoted key.');
    }
    return text;
  }

  private parseInlineValue(raw: string, lineNo: number, depth: number): unknown {
    const text = raw.trim();
    if (!text) return null;
    if (text[0] === "'" || text[0] === '"') {
      const quoted = readQuoted(text, 0, lineNo);
      if (text.slice(quoted.next).trim()) {
        throw this.errorAt(lineNo, 'Unexpected text after the quoted value.');
      }
      return quoted.value;
    }
    if (text[0] === '[' || text[0] === '{') {
      return new FlowParser(text, lineNo, depth).parseComplete();
    }
    if (text[0] === '|' || text[0] === '>') {
      throw this.errorAt(lineNo, `Unsupported block scalar header "${text}". Use | or > with an optional + or -.`);
    }
    return parsePlainScalar(text, lineNo);
  }

  private parseBlockScalar(header: string, lineNo: number, parentIndent: number): string {
    const style = header[0];
    const options = header.slice(1);
    let chomp: 'clip' | 'strip' | 'keep' = 'clip';
    if (options === '-') chomp = 'strip';
    else if (options === '+') chomp = 'keep';
    else if (options !== '') {
      if (/[0-9]/.test(options)) {
        throw this.errorAt(lineNo, 'Indentation indicators on block scalars are not supported.');
      }
      throw this.errorAt(lineNo, `Invalid block scalar header "${header}". Use | or > with an optional + or -.`);
    }

    let firstIndex = -1;
    for (let index = this.i; index < this.lines.length; index += 1) {
      if (this.lines[index].raw.trim() !== '') {
        firstIndex = index;
        break;
      }
    }
    if (firstIndex === -1) return '';
    const baseIndent = countLeadingSpaces(this.lines[firstIndex].raw);
    if (baseIndent <= parentIndent) return '';

    const collected: string[] = [];
    let index = this.i;
    while (index < this.lines.length) {
      const raw = this.lines[index].raw;
      if (raw.trim() === '') {
        collected.push('');
        index += 1;
        continue;
      }
      const indent = countLeadingSpaces(raw);
      if (indent < baseIndent) break;
      collected.push(raw.slice(baseIndent));
      index += 1;
    }
    this.i = index;

    let trailing = 0;
    while (collected.length > 0 && collected[collected.length - 1] === '') {
      collected.pop();
      trailing += 1;
    }
    if (collected.length === 0) return chomp === 'keep' ? '\n'.repeat(trailing) : '';
    const body = style === '|' ? collected.join('\n') : foldLines(collected);
    if (chomp === 'strip') return body;
    if (chomp === 'keep') return `${body}${'\n'.repeat(1 + trailing)}`;
    return `${body}\n`;
  }
}

/** Parse YAML text using the supported subset. Returns null for an empty document. */
export function parseYaml(text: string): unknown {
  if (typeof text !== 'string') throw new Error('YAML input must be text.');
  if (text.length > YAML_LIMITS.maxChars) throw new Error('YAML text is too large (max 1 MB).');
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  if (rawLines.length > YAML_LIMITS.maxLines) {
    throw new Error(`YAML text has too many lines (max ${YAML_LIMITS.maxLines}).`);
  }
  const lines: RawLine[] = rawLines.map((raw, index) => {
    const indent = countLeadingSpaces(raw);
    const afterIndent = raw.slice(indent);
    const tabIndent = afterIndent.startsWith('\t');
    const stripped = stripYamlComment(afterIndent);
    const blank = stripped.trim() === '';
    return {
      lineNo: index + 1,
      raw,
      indent,
      content: blank ? '' : stripped,
      blank,
      tabIndent,
    };
  });
  return new YamlParser(lines).parse();
}

function formatYamlKey(key: string): string {
  return isSafePlainString(key) ? key : JSON.stringify(key);
}

function formatYamlString(text: string): string {
  return isSafePlainString(text) ? text : JSON.stringify(text);
}

function isSafePlainString(text: string): boolean {
  if (!text) return false;
  if (text !== text.trim()) return false;
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(text)) return false;
  if (/^(?:~|null|true|false|yes|no|on|off)$/i.test(text)) return false;
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(text)) return false;
  if (/^[-+]?\.(?:inf|nan)$/i.test(text)) return false;
  if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(text)) return false;
  if (/: |\s#|:$/.test(text)) return false;
  return true;
}

function formatYamlInline(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Cannot write a non-finite number as YAML (NaN or Infinity).');
    return String(value);
  }
  if (typeof value === 'string') return formatYamlString(value);
  if (Array.isArray(value)) return '[]';
  if (isPlainObject(value)) return '{}';
  throw new Error(`Cannot write a ${typeof value} as YAML. Use text, numbers, true/false, null, lists, and objects.`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.prototype.toString.call(value) === '[object Object]';
}

interface BuildState {
  nodes: number;
  lines: number;
}

function renderYaml(value: unknown, indent: number, depth: number, state: BuildState): string[] {
  if (depth > YAML_LIMITS.maxDepth) {
    throw new Error(`Value is nested too deeply to write as YAML (max ${YAML_LIMITS.maxDepth} levels).`);
  }
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`];
    const out: string[] = [];
    for (const entry of value) {
      state.nodes += 1;
      const nested = isPlainObject(entry)
        ? Object.keys(entry).some((key) => entry[key] !== undefined)
        : Array.isArray(entry) && entry.length > 0;
      if (!nested) {
        out.push(`${pad}- ${formatYamlInline(entry)}`);
        continue;
      }
      const childLines = renderYaml(entry, indent + 2, depth + 1, state);
      if (isPlainObject(entry)) {
        const first = childLines[0];
        out.push(`${pad}- ${first.slice(indent + 2)}`);
        out.push(...childLines.slice(1));
      } else {
        out.push(`${pad}-`);
        out.push(...childLines);
      }
    }
    return out;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined);
    if (keys.length === 0) return [`${pad}{}`];
    const out: string[] = [];
    for (const key of keys) {
      state.nodes += 1;
      const entry = value[key];
      const keyText = formatYamlKey(key);
      const inline = entry === null || typeof entry !== 'object' || (Array.isArray(entry) && entry.length === 0) || (isPlainObject(entry) && Object.keys(entry).every((name) => entry[name] === undefined));
      if (inline) {
        if (isPlainObject(entry)) {
          out.push(`${pad}${keyText}: {}`);
        } else {
          out.push(`${pad}${keyText}: ${formatYamlInline(entry)}`);
        }
      } else {
        out.push(`${pad}${keyText}:`);
        out.push(...renderYaml(entry, indent + 2, depth + 1, state));
      }
    }
    return out;
  }
  state.nodes += 1;
  return [`${pad}${formatYamlInline(value)}`];
}

/** Build readable YAML text from a JSON value. Strings and keys are quoted when needed. */
export function buildYaml(value: unknown): string {
  const state: BuildState = { nodes: 0, lines: 0 };
  const lines = renderYaml(value === undefined ? null : value, 0, 0, state);
  if (lines.length > YAML_LIMITS.maxLines) {
    throw new Error(`YAML output has too many lines (max ${YAML_LIMITS.maxLines}).`);
  }
  const text = `${lines.join('\n')}\n`;
  if (text.length > YAML_LIMITS.maxOutputChars) throw new Error('YAML output is too large (max 1 MB).');
  return text;
}

/** Parse YAML text from a JSON-friendly interface; kept for callers that already caught errors. */
export function tryParseYaml(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: parseYaml(text) };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
