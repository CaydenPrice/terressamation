/**
 * In-app workflow test cases.
 *
 * The cases JSON format and expectation matching mirror `scripts/workflow-cli.ts`
 * so a cases file works in both the builder and the terminal runner.
 * This module is pure: it parses, matches, and stores drafts in browser storage.
 */

export const MAX_TEST_CASES = 50;
export const MAX_CASES_BYTES = 256 * 1024;
export const MAX_CASE_NAME_LENGTH = 120;
export const TEST_CASES_STORAGE_PREFIX = 'terressamation.testcases.';

export interface TestCase {
  name: string;
  input?: Record<string, unknown>;
  expect?: unknown;
  expectStatus?: 'success' | 'error';
  expectErrorIncludes?: string;
}

export interface TestCaseExecution {
  status?: string;
  error?: string;
  steps?: Array<{ status?: string; error?: string }>;
  output?: unknown;
  durationMs?: number;
}

export interface TestCaseResult {
  name: string;
  pass: boolean;
  status: string;
  expectedStatus: 'success' | 'error';
  mismatches: string[];
  error?: string;
  durationMs?: number;
  outputSummary?: string;
}

export interface ParsedTestCases {
  cases: TestCase[];
  error?: string;
}

export interface TestCasesSummary {
  total: number;
  passed: number;
  failed: number;
  ok: boolean;
}

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_JSON_DEPTH = 64;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function byteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return text.length;
}

function containsUnsafeKey(value: unknown, depth = 0): boolean {
  if (depth > MAX_JSON_DEPTH) return true;
  if (Array.isArray(value)) return value.some((entry) => containsUnsafeKey(entry, depth + 1));
  if (!isPlainObject(value)) return false;
  for (const key of Object.keys(value)) {
    if (UNSAFE_KEYS.has(key)) return true;
    if (containsUnsafeKey(value[key], depth + 1)) return true;
  }
  return false;
}

function cloneJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => cloneJson(entry)) as unknown as T;
  if (isPlainObject(value)) {
    const next: Record<string, unknown> = {};
    for (const key of Object.keys(value)) next[key] = cloneJson(value[key]);
    return next as T;
  }
  return value;
}

/** Mirror the CLI error description helper. */
function previewValue(value: unknown): string {
  if (value === undefined) return 'undefined';
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text === undefined) text = String(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

function childPath(parent: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${parent}.${key}` : `${parent}[${JSON.stringify(key)}]`;
}

/**
 * Match an expected JSON value against actual output. Objects match as subsets
 * (extra actual keys are allowed); arrays must have the same length and match
 * item by item; primitives must be equal. This matches the CLI matcher.
 */
export function subsetMatch(
  expected: unknown,
  actual: unknown,
  pathPrefix = '$',
  mismatches: string[] = [],
): string[] {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      mismatches.push(`${pathPrefix}: expected an array, got ${previewValue(actual)}`);
      return mismatches;
    }
    if (expected.length !== actual.length) {
      mismatches.push(`${pathPrefix}: expected ${expected.length} item(s), got ${actual.length}`);
      return mismatches;
    }
    for (let index = 0; index < expected.length; index += 1) {
      subsetMatch(expected[index], actual[index], `${pathPrefix}[${index}]`, mismatches);
    }
    return mismatches;
  }
  if (isPlainObject(expected)) {
    if (!isPlainObject(actual)) {
      mismatches.push(`${pathPrefix}: expected an object, got ${previewValue(actual)}`);
      return mismatches;
    }
    for (const key of Object.keys(expected)) {
      const nextPath = childPath(pathPrefix, key);
      if (!Object.prototype.hasOwnProperty.call(actual, key)) {
        mismatches.push(`${nextPath}: missing (expected ${previewValue(expected[key])})`);
        continue;
      }
      subsetMatch(expected[key], actual[key], nextPath, mismatches);
    }
    return mismatches;
  }
  if (expected !== actual) {
    mismatches.push(`${pathPrefix}: expected ${previewValue(expected)}, got ${previewValue(actual)}`);
  }
  return mismatches;
}

function compareExpected(expected: unknown, output: unknown, mismatches: string[]): void {
  const items = Array.isArray(output) ? output : [];
  const actualItems = items.map((item) =>
    isPlainObject(item) && isPlainObject(item.json) ? item.json : {},
  );
  if (Array.isArray(expected)) {
    if (expected.length !== actualItems.length) {
      mismatches.push(`$: expected ${expected.length} output item(s), got ${actualItems.length}`);
    }
    const count = Math.min(expected.length, actualItems.length);
    for (let index = 0; index < count; index += 1) {
      subsetMatch(expected[index], actualItems[index], `$[${index}]`, mismatches);
    }
    return;
  }
  if (actualItems.length === 0) {
    mismatches.push('$: expected one output item, but the workflow returned no items');
    return;
  }
  subsetMatch(expected, actualItems[0], '$', mismatches);
}

function summarizeOutput(output: unknown): string | undefined {
  if (output === undefined) return undefined;
  const normalized = Array.isArray(output)
    ? output.map((item) => (isPlainObject(item) && 'json' in item ? item.json : item))
    : output;
  let text: string;
  try {
    const json = JSON.stringify(normalized);
    text = json === undefined ? String(normalized) : json;
  } catch {
    text = String(normalized);
  }
  return text.length > 320 ? `${text.slice(0, 319)}…` : text;
}

/** Parse and validate a cases JSON document for the builder panel. */
export function parseTestCases(text: string): ParsedTestCases {
  if (typeof text !== 'string' || !text.trim()) {
    return { cases: [], error: 'Paste or load a cases JSON file first.' };
  }
  if (byteLength(text) > MAX_CASES_BYTES) {
    return { cases: [], error: 'Cases are too large. The maximum is 256 KB.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { cases: [], error: `Cases must be valid JSON. ${detail}` };
  }
  let source: unknown[];
  if (Array.isArray(parsed)) {
    source = parsed;
  } else if (isPlainObject(parsed) && Array.isArray(parsed.cases)) {
    source = parsed.cases;
  } else {
    return { cases: [], error: 'Cases must contain a "cases" array, or be an array of cases.' };
  }
  if (source.length === 0) return { cases: [], error: 'Cases need at least one test case.' };
  if (source.length > MAX_TEST_CASES) {
    return { cases: [], error: `Cases can have at most ${MAX_TEST_CASES} test cases.` };
  }

  const cases: TestCase[] = [];
  for (let index = 0; index < source.length; index += 1) {
    const fallbackName = `Case ${index + 1}`;
    const entry = source[index];
    if (!isPlainObject(entry)) return { cases: [], error: `${fallbackName} must be an object.` };

    let name = fallbackName;
    if ('name' in entry && entry.name !== undefined) {
      if (typeof entry.name !== 'string') {
        return { cases: [], error: `${fallbackName}: name must be text.` };
      }
      const trimmed = entry.name.trim();
      if (trimmed) name = trimmed.slice(0, MAX_CASE_NAME_LENGTH);
    }
    const testCase: TestCase = { name };

    if ('input' in entry && entry.input !== undefined) {
      if (!isPlainObject(entry.input)) {
        return { cases: [], error: `Case "${name}": input must be a JSON object.` };
      }
      if (containsUnsafeKey(entry.input)) {
        return { cases: [], error: `Case "${name}": input contains an unsafe key.` };
      }
      testCase.input = cloneJson(entry.input);
    }
    if ('expect' in entry && entry.expect !== undefined) {
      if (!isPlainObject(entry.expect) && !Array.isArray(entry.expect)) {
        return {
          cases: [],
          error: `Case "${name}": expect must be a JSON object or an array of output objects.`,
        };
      }
      if (containsUnsafeKey(entry.expect)) {
        return { cases: [], error: `Case "${name}": expect contains an unsafe key.` };
      }
      testCase.expect = cloneJson(entry.expect);
    }
    if ('expectStatus' in entry && entry.expectStatus !== undefined) {
      if (entry.expectStatus !== 'success' && entry.expectStatus !== 'error') {
        return { cases: [], error: `Case "${name}": expectStatus must be "success" or "error".` };
      }
      testCase.expectStatus = entry.expectStatus;
    }
    if ('expectErrorIncludes' in entry && entry.expectErrorIncludes !== undefined) {
      if (typeof entry.expectErrorIncludes !== 'string' || !entry.expectErrorIncludes.trim()) {
        return { cases: [], error: `Case "${name}": expectErrorIncludes must be non-empty text.` };
      }
      testCase.expectErrorIncludes = entry.expectErrorIncludes;
    }
    cases.push(testCase);
  }
  return { cases };
}

/**
 * Evaluate one case against a finished execution. Matching rules mirror the CLI:
 * a normal case expects status "success"; expectErrorIncludes implies "error"
 * unless expectStatus is set; expected output is ignored when the workflow fails.
 */
export function evaluateTestCase(execution: TestCaseExecution, testCase: TestCase): TestCaseResult {
  const requiredStatus: 'success' | 'error' =
    testCase.expectStatus ?? (testCase.expectErrorIncludes !== undefined ? 'error' : 'success');
  const actualStatus = typeof execution.status === 'string' ? execution.status : 'unknown';
  const mismatches: string[] = [];

  if (actualStatus !== requiredStatus) {
    mismatches.push(`status: expected "${requiredStatus}", got "${actualStatus}"`);
  }
  if (testCase.expectErrorIncludes !== undefined) {
    const steps = Array.isArray(execution.steps) ? execution.steps : [];
    const haystack = [
      execution.error ?? '',
      ...steps.filter((step) => step && step.status === 'error').map((step) => step.error ?? ''),
    ].join('\n');
    if (!haystack.includes(testCase.expectErrorIncludes)) {
      mismatches.push(
        `error: expected to include ${previewValue(testCase.expectErrorIncludes)}, got ${previewValue(haystack.trim())}`,
      );
    }
  }
  if (testCase.expect !== undefined && actualStatus === 'success') {
    compareExpected(testCase.expect, execution.output, mismatches);
  }

  return {
    name: testCase.name,
    pass: mismatches.length === 0,
    status: actualStatus,
    expectedStatus: requiredStatus,
    mismatches,
    ...(execution.error ? { error: execution.error } : {}),
    ...(typeof execution.durationMs === 'number' ? { durationMs: execution.durationMs } : {}),
    outputSummary: summarizeOutput(execution.output),
  };
}

export function summarizeResults(results: TestCaseResult[]): TestCasesSummary {
  const passed = results.filter((result) => result.pass).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    ok: passed === results.length,
  };
}

/** Plain-text report for copying out of the builder. */
export function formatTestCaseReport(workflowName: string, results: TestCaseResult[]): string {
  const summary = summarizeResults(results);
  const lines = [`Workflow: ${workflowName}`];
  for (const result of results) {
    lines.push(`${result.pass ? 'PASS' : 'FAIL'}  ${result.name} (${result.status})`);
    if (result.error) lines.push(`  Error: ${result.error}`);
    for (const mismatch of result.mismatches) lines.push(`  - ${mismatch}`);
  }
  lines.push(`Summary: ${summary.passed} passed, ${summary.failed} failed (${summary.total} total)`);
  return lines.join('\n');
}

export function casesTemplate(): string {
  return JSON.stringify(
    {
      cases: [
        {
          name: 'Example case',
          input: {},
          expectStatus: 'success',
        },
      ],
    },
    null,
    2,
  );
}

export function testCasesStorageKey(workflowId: string): string {
  return `${TEST_CASES_STORAGE_PREFIX}${workflowId}`;
}

function defaultStorage(): DraftStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be blocked by browser privacy settings.
  }
  return null;
}

export function loadDraftCases(
  workflowId: string,
  storage: DraftStorage | null = defaultStorage(),
): string | null {
  if (!storage || !workflowId) return null;
  try {
    const raw = storage.getItem(testCasesStorageKey(workflowId));
    if (typeof raw !== 'string' || !raw.trim()) return null;
    if (byteLength(raw) > MAX_CASES_BYTES) return null;
    return raw;
  } catch {
    return null;
  }
}

export function saveDraftCases(
  workflowId: string,
  text: string,
  storage: DraftStorage | null = defaultStorage(),
): boolean {
  if (!storage || !workflowId) return false;
  try {
    if (!text.trim()) {
      storage.removeItem(testCasesStorageKey(workflowId));
      return true;
    }
    if (byteLength(text) > MAX_CASES_BYTES) return false;
    storage.setItem(testCasesStorageKey(workflowId), text);
    return true;
  } catch {
    return false;
  }
}
