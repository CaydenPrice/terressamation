/** Regex helpers for the Regex node. Patterns are capped and never evaluated as code. */

export const REGEX_PATTERN_LIMIT = 500;
export const REGEX_INPUT_LIMIT = 1024 * 1024;

export interface RegexOptions {
  flags?: string;
  group?: number;
  replacement?: string;
}

function buildRegex(pattern: string, flags: string): RegExp {
  if (!pattern) throw new Error('Regex needs a pattern.');
  if (pattern.length > REGEX_PATTERN_LIMIT) throw new Error(`Regex pattern is too long (limit ${REGEX_PATTERN_LIMIT}).`);
  const cleanFlags = Array.from(new Set(flags.replace(/[^gimsuy]/g, ''))).join('');
  try {
    return new RegExp(pattern, cleanFlags);
  } catch (err) {
    throw new Error(`Regex pattern is not valid: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function asInput(value: unknown): string {
  const text = value === undefined || value === null ? '' : typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (text.length > REGEX_INPUT_LIMIT) throw new Error('Regex input is too large.');
  return text;
}

export function regexTest(value: unknown, pattern: string, flags = ''): boolean {
  return buildRegex(pattern, flags).test(asInput(value));
}

export function regexMatch(value: unknown, pattern: string, flags = '', group = 0): string {
  const regex = buildRegex(pattern, flags);
  const match = regex.exec(asInput(value));
  if (!match) return '';
  const index = Number.isInteger(group) && group >= 0 ? group : 0;
  return match[index] ?? '';
}

export function regexExtractAll(value: unknown, pattern: string, flags = '', group = 0): string[] {
  const regex = buildRegex(pattern, flags.includes('g') ? flags : `${flags}g`);
  const text = asInput(value);
  const out: string[] = [];
  const index = Number.isInteger(group) && group >= 0 ? group : 0;
  let match: RegExpExecArray | null;
  let guard = 0;
  while ((match = regex.exec(text)) !== null && guard < 10000) {
    guard += 1;
    const found = match[index];
    if (found !== undefined && found !== '') out.push(found);
    if (match[0].length === 0) regex.lastIndex += 1;
  }
  return out;
}

export function regexReplace(value: unknown, pattern: string, replacement = '', flags = ''): string {
  const regex = buildRegex(pattern, flags.includes('g') ? flags : `${flags}g`);
  return asInput(value).replace(regex, replacement);
}
