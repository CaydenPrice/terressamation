import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAX_CASES_BYTES,
  MAX_TEST_CASES,
  casesTemplate,
  evaluateTestCase,
  formatTestCaseReport,
  loadDraftCases,
  parseTestCases,
  saveDraftCases,
  subsetMatch,
  summarizeResults,
  testCasesStorageKey,
  type DraftStorage,
  type TestCase,
  type TestCaseResult,
} from '../src/lib/testCases';

function memoryStorage(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('test cases parsing', () => {
  it('parses cases with defaults and keeps valid fields', () => {
    const result = parseTestCases(
      JSON.stringify({
        cases: [
          {
            name: '  Greets Ada  ',
            input: { name: 'Ada', nested: { n: 2 } },
            expect: { greeting: 'Hi Ada', nested: { n: 2 } },
            expectStatus: 'success',
          },
          { input: { name: 'Grace' } },
          { name: 'Long name ' + 'x'.repeat(200), expectStatus: 'error', expectErrorIncludes: 'Offline mode' },
        ],
      }),
    );
    expect(result.error).toBeUndefined();
    expect(result.cases).toHaveLength(3);
    expect(result.cases[0]).toEqual({
      name: 'Greets Ada',
      input: { name: 'Ada', nested: { n: 2 } },
      expect: { greeting: 'Hi Ada', nested: { n: 2 } },
      expectStatus: 'success',
    });
    expect(result.cases[1]).toEqual({ name: 'Case 2', input: { name: 'Grace' } });
    expect(result.cases[2].name.length).toBe(120);
    expect(result.cases[2].expectErrorIncludes).toBe('Offline mode');
  });

  it('accepts a top-level array of cases and array expectations', () => {
    const result = parseTestCases(
      JSON.stringify([{ name: 'Array match', expect: [{ ok: true }, { ok: false }] }]),
    );
    expect(result.error).toBeUndefined();
    expect(result.cases).toEqual([{ name: 'Array match', expect: [{ ok: true }, { ok: false }] }]);
    expect(casesTemplate()).toBeTypeOf('string');
    expect(parseTestCases(casesTemplate()).error).toBeUndefined();
  });

  it('rejects empty, malformed, and oversized documents', () => {
    expect(parseTestCases('')).toMatchObject({ error: /Paste or load/ });
    expect(parseTestCases('{ not json').error).toMatch(/valid JSON/);
    expect(parseTestCases(JSON.stringify({ nope: [] })).error).toMatch(/cases/);
    expect(parseTestCases(JSON.stringify({ cases: [] })).error).toMatch(/at least one/);
    expect(parseTestCases(JSON.stringify({ cases: Array.from({ length: MAX_TEST_CASES + 1 }, () => ({})) })).error).toMatch(
      /at most 50/,
    );
    expect(parseTestCases('x'.repeat(MAX_CASES_BYTES + 1)).error).toMatch(/256 KB/);
  });

  it('validates each case and rejects unsafe keys', () => {
    const bad = (value: unknown) => parseTestCases(JSON.stringify(value)).error ?? '';
    expect(bad({ cases: ['nope'] })).toMatch(/Case 1 must be an object/);
    expect(bad({ cases: [{ name: 42 }] })).toMatch(/name must be text/);
    expect(bad({ cases: [{ input: 'text' }] })).toMatch(/input must be a JSON object/);
    expect(bad({ cases: [{ input: [1, 2] }] })).toMatch(/input must be a JSON object/);
    expect(bad({ cases: [{ expect: 'text' }] })).toMatch(/expect must be a JSON object/);
    expect(bad({ cases: [{ expectStatus: 'maybe' }] })).toMatch(/expectStatus/);
    expect(bad({ cases: [{ expectErrorIncludes: '   ' }] })).toMatch(/expectErrorIncludes/);
    expect(bad(JSON.parse('{"cases":[{"name":"Unsafe","input":{"__proto__":{"polluted":true}}}]}'))).toMatch(
      /unsafe key/,
    );
    expect(bad(JSON.parse('{"cases":[{"name":"Unsafe","expect":{"nested":{"constructor":"x"}}}]}'))).toMatch(
      /unsafe key/,
    );
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('test case matching', () => {
  it('matches expected objects as subsets and reports mismatches by path', () => {
    expect(subsetMatch({ greeting: 'Hi Ada', nested: { ok: true } }, { greeting: 'Hi Ada', extra: 1, nested: { ok: true, more: 2 } })).toEqual([]);
    expect(subsetMatch({ greeting: 'Hello' }, { greeting: 'Hi Ada' })).toEqual([
      '$.greeting: expected "Hello", got "Hi Ada"',
    ]);
    expect(subsetMatch({ nested: { ok: false } }, { nested: { ok: true } })).toEqual([
      '$.nested.ok: expected false, got true',
    ]);
    expect(subsetMatch({ missing: 1 }, { present: 1 })).toEqual(['$.missing: missing (expected 1)']);
    expect(subsetMatch({ a: 1 }, 'not-an-object')).toEqual(['$: expected an object, got "not-an-object"']);
    expect(subsetMatch([{ id: 1 }], [{ id: 1, extra: true }])).toEqual([]);
    expect(subsetMatch([{ id: 1 }, { id: 2 }], [{ id: 1 }])).toEqual(['$: expected 2 item(s), got 1']);
    expect(subsetMatch({ 'odd key': 1 }, { 'odd key': 2 })).toEqual(['$["odd key"]: expected 1, got 2']);
  });

  it('evaluates success cases against the first output item or all items', () => {
    const execution = {
      status: 'success',
      durationMs: 12,
      output: [
        { json: { greeting: 'Hi Ada', score: 5, nested: { ok: true } } },
        { json: { greeting: 'Hi Grace', score: 6 } },
      ],
    };
    const pass = evaluateTestCase(execution, {
      name: 'Subset',
      expect: { greeting: 'Hi Ada', nested: { ok: true } },
    });
    expect(pass).toMatchObject({
      name: 'Subset',
      pass: true,
      status: 'success',
      expectedStatus: 'success',
      mismatches: [],
      durationMs: 12,
    });
    expect(pass.outputSummary).toContain('Hi Ada');

    const fail = evaluateTestCase(execution, { name: 'Wrong', expect: { greeting: 'Bye' } });
    expect(fail.pass).toBe(false);
    expect(fail.mismatches).toEqual(['$.greeting: expected "Bye", got "Hi Ada"']);

    const arrayPass = evaluateTestCase(execution, {
      name: 'Both',
      expect: [{ greeting: 'Hi Ada', score: 5 }, { greeting: 'Hi Grace' }],
    });
    expect(arrayPass.pass).toBe(true);

    const arrayFail = evaluateTestCase(execution, {
      name: 'Too few',
      expect: [{ greeting: 'Hi Ada' }],
    });
    expect(arrayFail.mismatches[0]).toBe('$: expected 1 output item(s), got 2');

    const noItems = evaluateTestCase({ status: 'success', output: [] }, { name: 'Nothing', expect: { ok: true } });
    expect(noItems.mismatches).toEqual(['$: expected one output item, but the workflow returned no items']);
  });

  it('checks error status and error text, and infers error status from expectErrorIncludes', () => {
    const failed = {
      status: 'error',
      error: 'Request failed',
      durationMs: 4,
      steps: [{ status: 'error', error: 'Offline mode is on: network requests are disabled.' }],
      output: [],
    };
    const pass = evaluateTestCase(failed, {
      name: 'Blocked request',
      expectStatus: 'error',
      expectErrorIncludes: 'Offline mode',
    });
    expect(pass).toMatchObject({ pass: true, status: 'error', expectedStatus: 'error', error: 'Request failed' });
    expect(pass.mismatches).toEqual([]);

    const inferred = evaluateTestCase(failed, { name: 'Inferred', expectErrorIncludes: 'Request failed' });
    expect(inferred.pass).toBe(true);
    expect(inferred.expectedStatus).toBe('error');

    const wrongText = evaluateTestCase(failed, {
      name: 'Wrong error',
      expectStatus: 'error',
      expectErrorIncludes: 'timed out',
    });
    expect(wrongText.pass).toBe(false);
    expect(wrongText.mismatches[0]).toMatch(/^error: expected to include "timed out", got /);

    const wrongStatus = evaluateTestCase({ status: 'success', output: [{ json: { ok: true } }] }, {
      name: 'Expected failure',
      expectErrorIncludes: 'Offline mode',
    });
    expect(wrongStatus.pass).toBe(false);
    expect(wrongStatus.mismatches[0]).toBe('status: expected "error", got "success"');

    const defaultFailure = evaluateTestCase(failed, { name: 'Default status' });
    expect(defaultFailure.expectedStatus).toBe('success');
    expect(defaultFailure.mismatches[0]).toBe('status: expected "success", got "error"');
  });

  it('ignores expected output when the workflow fails and expects an error', () => {
    const result = evaluateTestCase(
      { status: 'error', error: 'Stopped on purpose', output: [] },
      { name: 'Stop with expect', expectStatus: 'error', expect: { ok: true } },
    );
    expect(result.pass).toBe(true);
    expect(result.mismatches).toEqual([]);
  });

  it('summarizes results and builds a copyable report', () => {
    const results: TestCaseResult[] = [
      { name: 'Pass', pass: true, status: 'success', expectedStatus: 'success', mismatches: [] },
      {
        name: 'Fail',
        pass: false,
        status: 'success',
        expectedStatus: 'success',
        mismatches: ['$.ok: expected true, got false'],
      },
    ];
    expect(summarizeResults(results)).toEqual({ total: 2, passed: 1, failed: 1, ok: false });
    const report = formatTestCaseReport('Greeting flow', results);
    expect(report).toContain('Workflow: Greeting flow');
    expect(report).toContain('PASS  Pass (success)');
    expect(report).toContain('FAIL  Fail (success)');
    expect(report).toContain('  - $.ok: expected true, got false');
    expect(report).toContain('Summary: 1 passed, 1 failed (2 total)');
  });
});

describe('test case draft storage', () => {
  it('saves and loads per-workflow drafts safely', () => {
    const storage = memoryStorage();
    expect(testCasesStorageKey('wf_1')).toBe('terressamation.testcases.wf_1');
    expect(loadDraftCases('wf_1', storage)).toBeNull();

    const text = casesTemplate();
    expect(saveDraftCases('wf_1', text, storage)).toBe(true);
    expect(storage.data.get('terressamation.testcases.wf_1')).toBe(text);
    expect(loadDraftCases('wf_1', storage)).toBe(text);
    expect(loadDraftCases('wf_2', storage)).toBeNull();

    expect(saveDraftCases('wf_1', '   ', storage)).toBe(true);
    expect(loadDraftCases('wf_1', storage)).toBeNull();

    expect(saveDraftCases('wf_1', 'x'.repeat(MAX_CASES_BYTES + 1), storage)).toBe(false);
    expect(saveDraftCases('wf_1', text, null)).toBe(false);
    expect(loadDraftCases('wf_1', null)).toBeNull();

    const broken: DraftStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadDraftCases('wf_1', broken)).toBeNull();
    expect(saveDraftCases('wf_1', text, broken)).toBe(false);
  });

  it('treats a stored draft that is too large as unavailable', () => {
    const storage = memoryStorage();
    storage.data.set('terressamation.testcases.wf_big', 'x'.repeat(MAX_CASES_BYTES + 1));
    expect(loadDraftCases('wf_big', storage)).toBeNull();
  });
});

describe('builder test cases UI wiring', () => {
  const panel = fs.readFileSync(path.resolve('src/builder/TestCasesPanel.tsx'), 'utf8');
  const topbar = fs.readFileSync(path.resolve('src/builder/BuilderTopbar.tsx'), 'utf8');

  it('renders an accessible panel with local-only and saved-workflow notices', () => {
    expect(panel).toContain('<Modal');
    expect(panel).toContain('title="Workflow test cases"');
    expect(panel).toContain('Cases stay in this browser on this device. Do not store secrets in test inputs.');
    expect(panel).toContain('Cases run the saved version of this workflow.');
    expect(panel).toContain('Load file');
    expect(panel).toContain('Run cases');
    expect(panel).toContain('Reset to example');
    expect(panel).toContain('role="alert"');
    expect(panel).toContain('role="status"');
    expect(panel).toContain('Passed {summary.passed} of {summary.total} cases');
    expect(panel).toContain("result.pass ? 'PASS' : 'FAIL'");
    expect(panel).toContain('Copy results');
    expect(panel).toContain('aria-describedby={helpId}');
    expect(panel).toContain('disabled={running || !saveReady}');
    expect(panel).toContain('MAX_CASES_BYTES');
    expect(panel).toContain('readOnly={running}');
    expect(panel).not.toContain('dangerouslySetInnerHTML');
  });

  it('runs cases through the workflow run API and saves drafts locally', () => {
    expect(panel).toContain('api.runWorkflow');
    expect(panel).toContain('{ triggerData: testCase.input }');
    expect(panel).toContain('loadDraftCases(workflow.id)');
    expect(panel).toContain('saveDraftCases(workflow.id, next)');
    expect(panel).toContain('evaluateTestCase(execution, testCase)');
    expect(panel).toContain('parseTestCases(text)');
    expect(panel).toContain('formatTestCaseReport');
  });

  it('adds the Test cases button and panel to the builder topbar without removing existing tools', () => {
    expect(topbar).toContain("import { TestCasesPanel } from './TestCasesPanel'");
    expect(topbar).toContain('FlaskConical');
    expect(topbar).toContain('Open workflow test cases');
    expect(topbar).toContain('<TestCasesPanel');
    expect(topbar).toContain('saveStatus={saveStatus}');
    expect(topbar).toContain('setTestCasesOpen(true)');
    expect(topbar).toContain('<LintPanel');
    expect(topbar).toContain('<VersionDiffModal');
    expect(topbar).toContain('<ImportWorkflowButton');
    expect(topbar).toContain('Publish anyway');
    expect(topbar).toContain('Compare');
    expect(topbar).toContain('Run workflow');
    expect(fs.existsSync(path.resolve('src/styles/test-cases.css'))).toBe(true);
  });
});
