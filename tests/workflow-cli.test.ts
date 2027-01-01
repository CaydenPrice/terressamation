import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Workflow } from '../shared/types';
import { exportN8nJson } from '../src/lib/n8n';
import { normalizeCases, parseCliArgs, subsetMatch } from '../scripts/workflow-cli';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsxCli = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cliScript = path.join(root, 'scripts', 'workflow-cli.ts');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string; scripts: Record<string, string> };

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-cli-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

interface CliProcessResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

function runCliProcess(args: string[], options: { timeout?: number } = {}): CliProcessResult {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
  // Simulate a normal terminal instead of a Vitest worker: no NODE_ENV=test shortcuts.
  delete env.VITEST;
  delete env.NODE_ENV;
  const result = spawnSync(process.execPath, [tsxCli, cliScript, ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: options.timeout ?? 30_000,
    env,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error ?? undefined,
  };
}

function parseJsonStdout(result: CliProcessResult): Record<string, unknown> {
  try {
    return JSON.parse(result.stdout) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`CLI did not print JSON (status ${String(result.status)}): ${result.stdout}\n${result.stderr}\n${String(err)}`);
  }
}

function writeJson(name: string, value: unknown): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
}

function greetingWorkflow(): Record<string, unknown> {
  return {
    name: 'Greeting flow',
    nodes: [
      {
        id: 'start',
        type: 'trigger.manual',
        name: 'Start',
        position: { x: 0, y: 0 },
        config: { samplePayload: '{"name":"Sample","score":1}' },
      },
      {
        id: 'set',
        type: 'core.set',
        name: 'Build greeting',
        position: { x: 240, y: 0 },
        config: {
          fields: [
            { name: 'greeting', value: 'Hi {{ $json.name }} ({{ $json.score }})' },
            { name: 'score', value: '{{ $json.score }}' },
          ],
          includeOtherFields: true,
        },
      },
    ],
    edges: [{ id: 'e1', source: 'start', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
  };
}

function offlineHttpWorkflow(): Record<string, unknown> {
  return {
    name: 'Offline HTTP flow',
    nodes: [
      {
        id: 'start',
        type: 'trigger.manual',
        name: 'Start',
        position: { x: 0, y: 0 },
        config: { samplePayload: '{"q":"test"}' },
      },
      {
        id: 'http',
        type: 'core.http',
        name: 'Call web',
        position: { x: 240, y: 0 },
        config: { method: 'GET', url: 'https://offline-check.invalid/', timeout: 5 },
      },
    ],
    edges: [{ id: 'e1', source: 'start', sourceHandle: 'main', target: 'http', targetHandle: 'main' }],
  };
}

describe('workflow CLI helpers', () => {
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
    expect(subsetMatch({ 'odd key': 1 }, { 'odd key': 2 })).toEqual([
      '$["odd key"]: expected 1, got 2',
    ]);
  });

  it('normalizes and validates cases', () => {
    const cases = normalizeCases({
      cases: [
        {
          name: 'Greets Ada',
          input: { name: 'Ada' },
          expect: { greeting: 'Hi Ada' },
          expectStatus: 'success',
        },
        { input: { name: 'Grace' } },
      ],
    });
    expect(cases).toHaveLength(2);
    expect(cases[0]).toEqual({
      name: 'Greets Ada',
      input: { name: 'Ada' },
      expect: { greeting: 'Hi Ada' },
      expectStatus: 'success',
    });
    expect(cases[1]).toEqual({ name: 'Case 2', input: { name: 'Grace' } });
    expect(normalizeCases([{ name: 'Top-level array', expect: [{ ok: true }] }])).toHaveLength(1);
    expect(() => normalizeCases({ cases: [] })).toThrow(/at least one/);
    expect(() => normalizeCases({ nope: [] })).toThrow(/cases/);
    expect(() => normalizeCases({ cases: [{ input: 'text' }] })).toThrow(/input must be a JSON object/);
    expect(() => normalizeCases({ cases: [{ expectStatus: 'maybe' }] })).toThrow(/expectStatus/);
    expect(() => normalizeCases({ cases: [{ expect: 'text' }] })).toThrow(/expect must be a JSON object/);
    expect(() => normalizeCases({ cases: [{ expectErrorIncludes: '' }] })).toThrow(/expectErrorIncludes/);
  });

  it('parses commands, flags, and rejects unknown options', () => {
    const parsed = parseCliArgs(['run', 'flow.json', '--input', '{"a":1}', '--offline', '--json']);
    expect(parsed.command).toBe('run');
    expect(parsed.positionals).toEqual(['run', 'flow.json']);
    expect(parsed.flags).toEqual({ input: '{"a":1}', offline: true, json: true });
    expect(parsed.jsonMode).toBe(true);
    expect(parseCliArgs(['run', 'flow.json', '--expect={"ok":true}']).flags.expect).toBe('{"ok":true}');
    expect(() => parseCliArgs(['run', 'flow.json', '--bogus'])).toThrow(/Unknown option/);
    expect(() => parseCliArgs(['run', 'flow.json', '--input'])).toThrow(/needs a value/);
    expect(() => parseCliArgs(['run', 'flow.json', '--offline=yes'])).toThrow(/does not take a value/);
  });

  it('registers the workflow npm script and keeps package metadata', () => {
    expect(pkg.scripts.workflow).toBe('tsx scripts/workflow-cli.ts');
    expect(pkg.scripts.test).toBe('vitest run');
    expect(fs.existsSync(path.join(root, 'docs', 'CLI.md'))).toBe(true);
  });
});

describe('workflow CLI commands', () => {
  it('runs a workflow, applies input and expectations, and prints JSON', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const result = runCliProcess([
      'run',
      file,
      '--input',
      '{"name":"Grace","score":5}',
      '--expect',
      '{"greeting":"Hi Grace (5)"}',
      '--json',
    ]);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    const json = parseJsonStdout(result);
    expect(json.ok).toBe(true);
    expect(json.status).toBe('success');
    expect(json.source).toBe('terressamation');
    expect(json.workflow).toBe('Greeting flow');
    const output = json.output as Array<{ json: Record<string, unknown> }>;
    expect(output[0].json.greeting).toBe('Hi Grace (5)');
    expect(output[0].json.score).toBe(5);
    expect(json.mismatches).toEqual([]);
    expect(json.offline).toBe(false);
  });

  it('reads input and expectations from files and prints a human summary', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const inputFile = writeJson('input.json', { name: 'Lin', score: 9 });
    const expectFile = writeJson('expect.json', { greeting: 'Hi Lin (9)' });
    const result = runCliProcess(['run', file, '--input-file', inputFile, '--expect-file', expectFile]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Workflow: Greeting flow (terressamation)');
    expect(result.stdout).toContain('Status: success');
    expect(result.stdout).toContain('Build greeting');
    expect(result.stdout).toContain('Hi Lin (9)');
    expect(result.stdout).toContain('Result: PASS');
  });

  it('exits 1 and lists mismatches when output differs', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const result = runCliProcess([
      'run',
      file,
      '--input',
      '{"name":"Grace","score":5}',
      '--expect',
      '{"greeting":"Nope","missing":true}',
      '--json',
    ]);
    expect(result.status).toBe(1);
    const json = parseJsonStdout(result);
    expect(json.ok).toBe(false);
    expect(json.status).toBe('success');
    expect(json.mismatches).toEqual(
      expect.arrayContaining([
        '$.greeting: expected "Nope", got "Hi Grace (5)"',
        '$.missing: missing (expected true)',
      ]),
    );
  });

  it('supports array expectations', () => {
    const workflow = {
      name: 'Split flow',
      nodes: [
        {
          id: 'start',
          type: 'trigger.manual',
          name: 'Start',
          position: { x: 0, y: 0 },
          config: { samplePayload: '{}' },
        },
        {
          id: 'code',
          type: 'core.code',
          name: 'Two items',
          position: { x: 240, y: 0 },
          config: { mode: 'all', code: 'return [{ id: 1, ok: true }, { id: 2, ok: true }];' },
        },
      ],
      edges: [{ id: 'e1', source: 'start', sourceHandle: 'main', target: 'code', targetHandle: 'main' }],
    };
    const file = writeJson('split.json', workflow);
    const passing = runCliProcess(['run', file, '--expect', '[{"id":1},{"id":2}]', '--offline', '--json']);
    expect(passing.status).toBe(0);
    expect(parseJsonStdout(passing).ok).toBe(true);
    const failing = runCliProcess(['run', file, '--expect', '[{"id":1,"ok":false},{"id":2}]', '--offline', '--json']);
    expect(failing.status).toBe(1);
    const json = parseJsonStdout(failing);
    expect(json.mismatches).toEqual(['$[0].ok: expected false, got true']);
  });

  it('blocks network nodes in offline mode and lets --expect-error check the failure', () => {
    const file = writeJson('offline.json', offlineHttpWorkflow());
    const failure = runCliProcess(['run', file, '--offline', '--json'], { timeout: 15_000 });
    expect(failure.error).toBeUndefined();
    expect(failure.status).toBe(1);
    const failureJson = parseJsonStdout(failure);
    expect(failureJson.ok).toBe(false);
    expect(failureJson.status).toBe('error');
    expect(String(failureJson.error)).toContain('Offline mode');
    expect(String(failureJson.error)).not.toMatch(/lookup|ENOTFOUND|EAI_AGAIN/);

    const expected = runCliProcess(
      ['run', file, '--offline', '--expect-status', 'error', '--expect-error', 'Offline mode', '--json'],
      { timeout: 15_000 },
    );
    expect(expected.status).toBe(0);
    const expectedJson = parseJsonStdout(expected);
    expect(expectedJson.ok).toBe(true);
    expect(expectedJson.status).toBe('error');
    expect(expectedJson.expectedStatus).toBe('error');
    expect(expectedJson.mismatches).toEqual([]);
  });

  it('infers an expected error from --expect-error', () => {
    const file = writeJson('offline.json', offlineHttpWorkflow());
    const result = runCliProcess(['run', file, '--offline', '--expect-error', 'Offline mode', '--json'], {
      timeout: 15_000,
    });
    expect(result.status).toBe(0);
    expect(parseJsonStdout(result).expectedStatus).toBe('error');
  });

  it('prints help and version, and lists templates', () => {
    const help = runCliProcess(['--help']);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Terressamation workflow CLI');
    expect(help.stdout).toContain('Exit codes:');
    expect(help.stdout).toContain('--offline');
    expect(help.stdout).toContain('cases');

    const version = runCliProcess(['--version']);
    expect(version.status).toBe(0);
    expect(version.stdout.trim()).toBe(`terressamation workflow CLI ${pkg.version}`);

    const templates = runCliProcess(['templates', '--json']);
    expect(templates.status).toBe(0);
    const json = parseJsonStdout(templates);
    expect(json.ok).toBe(true);
    const list = json.templates as Array<{ id: string; name: string }>;
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((template) => template.id === 'lead-qualifier')).toBe(true);
  });

  it('runs a built-in template offline with Demo AI', () => {
    const result = runCliProcess(
      ['run', '--template', 'lead-qualifier', '--offline', '--input', '{"name":"Ada","email":"ada@example.com"}', '--json'],
      { timeout: 30_000 },
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    const json = parseJsonStdout(result);
    expect(json.ok).toBe(true);
    expect(json.source).toBe('template');
    expect(json.workflow).toBe('AI Lead Qualifier');
    expect(json.offline).toBe(true);
    expect((json.steps as Array<{ status: string }>).some((step) => step.status === 'success')).toBe(true);
  });

  it('runs an n8n workflow export', () => {
    const workflow: Workflow = {
      id: 'wf_n8n_cli',
      name: 'Imported from n8n',
      description: '',
      active: false,
      tags: [],
      nodes: [
        {
          id: 'start',
          type: 'trigger.manual',
          name: 'Start',
          position: { x: 0, y: 0 },
          config: { samplePayload: '{}' },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Make value',
          position: { x: 220, y: 0 },
          config: { fields: [{ name: 'value', value: '{{ $json.name }}' }], includeOtherFields: true },
        },
      ],
      edges: [{ id: 'e1', source: 'start', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
      settings: { errorMode: 'stop' },
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    };
    const file = path.join(dir, 'n8n-export.json');
    fs.writeFileSync(file, exportN8nJson(workflow));
    const result = runCliProcess(['run', file, '--input', '{"name":"Lin"}', '--expect', '{"value":"Lin"}', '--json']);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    const json = parseJsonStdout(result);
    expect(json.ok).toBe(true);
    expect(json.source).toBe('n8n');
    const output = json.output as Array<{ json: Record<string, unknown> }>;
    expect(output[0].json.value).toBe('Lin');
  });

  it('runs cases files and reports pass/fail results', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const casesFile = writeJson('cases.json', {
      cases: [
        { name: 'Greets Grace', input: { name: 'Grace', score: 5 }, expect: { greeting: 'Hi Grace (5)' } },
        { name: 'Wrong greeting', input: { name: 'Grace', score: 5 }, expect: { greeting: 'Bye' } },
        {
          name: 'Fails offline',
          input: { name: 'Grace', score: 5 },
          expectStatus: 'error',
          expectErrorIncludes: 'Offline mode',
        },
      ],
    });
    // The greeting workflow itself does not fail; use a workflow with an HTTP node for the error case.
    const httpFile = writeJson('offline.json', offlineHttpWorkflow());
    const httpCases = writeJson('http-cases.json', {
      cases: [
        { name: 'Blocked request', input: { q: 'x' }, expectStatus: 'error', expectErrorIncludes: 'Offline mode' },
        { name: 'Wrong status', input: { q: 'x' }, expectStatus: 'success' },
      ],
    });

    const mixed = runCliProcess(['test', file, '--cases', casesFile, '--offline', '--json']);
    expect(mixed.status).toBe(1);
    const mixedJson = parseJsonStdout(mixed);
    expect(mixedJson.ok).toBe(false);
    expect(mixedJson.total).toBe(3);
    expect(mixedJson.passed).toBe(1);
    expect(mixedJson.failed).toBe(2);
    const results = mixedJson.results as Array<{ name: string; ok: boolean; mismatches: string[] }>;
    expect(results[0]).toMatchObject({ name: 'Greets Grace', ok: true, mismatches: [] });
    expect(results[1].ok).toBe(false);
    expect(results[1].mismatches[0]).toContain('$.greeting');
    expect(results[2].ok).toBe(false);
    expect(results[2].mismatches[0]).toContain('status: expected "error", got "success"');

    const httpResult = runCliProcess(['test', httpFile, '--cases', httpCases, '--offline', '--json'], {
      timeout: 15_000,
    });
    expect(httpResult.status).toBe(1);
    const httpJson = parseJsonStdout(httpResult);
    expect(httpJson.passed).toBe(1);
    expect(httpJson.failed).toBe(1);
    const httpResults = httpJson.results as Array<{ name: string; ok: boolean; status: string }>;
    expect(httpResults[0]).toMatchObject({ name: 'Blocked request', ok: true, status: 'error' });

    const human = runCliProcess(['test', file, '--cases', casesFile, '--offline']);
    expect(human.status).toBe(1);
    expect(human.stdout).toContain('PASS  Greets Grace');
    expect(human.stdout).toContain('FAIL  Wrong greeting');
    expect(human.stdout).toContain('Summary: 1 passed, 2 failed (3 total)');
  });

  it('passes when every case passes', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const casesFile = writeJson('passing.json', {
      cases: [
        { name: 'Uses input', input: { name: 'Ada', score: 12 }, expect: { greeting: 'Hi Ada (12)' } },
        { name: 'Uses sample payload', expect: { greeting: 'Hi Sample (1)', score: 1 } },
      ],
    });
    const result = runCliProcess(['test', file, '--cases', casesFile, '--json']);
    expect(result.status).toBe(0);
    const json = parseJsonStdout(result);
    expect(json.ok).toBe(true);
    expect(json.passed).toBe(2);
    expect(json.failed).toBe(0);
  });

  it('exits 2 for invalid usage, options, and files', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const badJson = path.join(dir, 'broken.json');
    fs.writeFileSync(badJson, '{ not json');
    const emptyWorkflow = writeJson('empty.json', { nope: true });
    const badCases = writeJson('bad-cases.json', { cases: [{ name: 'Bad', input: 'text' }] });
    const bigFile = path.join(dir, 'big.json');
    fs.writeFileSync(bigFile, 'x'.repeat(2 * 1024 * 1024 + 10));

    const cases = [
      runCliProcess(['run', path.join(dir, 'missing.json')]),
      runCliProcess(['run', file, '--bogus']),
      runCliProcess(['run']),
      runCliProcess(['run', file, '--input', '[1,2]']),
      runCliProcess(['run', file, '--input', '{}', '--input-file', badJson]),
      runCliProcess(['run', badJson]),
      runCliProcess(['run', emptyWorkflow]),
      runCliProcess(['run', bigFile]),
      runCliProcess(['run', file, '--expect', '123']),
      runCliProcess(['run', file, '--expect-status', 'maybe']),
      runCliProcess(['run', file, '--template', 'lead-qualifier']),
      runCliProcess(['run', '--template', 'does-not-exist']),
      runCliProcess(['frobnicate']),
      runCliProcess(['test', file]),
      runCliProcess(['test', file, '--cases', badCases]),
      runCliProcess(['test', file, '--cases', path.join(dir, 'missing-cases.json')]),
      runCliProcess(['test', file, '--cases', badCases, '--input', '{}']),
    ];
    for (const result of cases) {
      if (result.status !== 2) {
        throw new Error(`Expected exit 2, got ${String(result.status)} for stdout=${result.stdout} stderr=${result.stderr}`);
      }
    }
    const invalid = runCliProcess(['run', path.join(dir, 'missing.json'), '--json']);
    expect(invalid.status).toBe(2);
    const errorJson = parseJsonStdout(invalid);
    expect(errorJson.ok).toBe(false);
    expect(String(errorJson.error)).toContain('Cannot read Workflow file');
  });

  it('rejects malformed JSON in --input and --expect with JSON output in --json mode', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const badInput = runCliProcess(['run', file, '--input', '{oops', '--json']);
    expect(badInput.status).toBe(2);
    expect(parseJsonStdout(badInput).ok).toBe(false);
    expect(String(parseJsonStdout(badInput).error)).toContain('not valid JSON');
    const badExpect = runCliProcess(['run', file, '--expect', '{"x":', '--json']);
    expect(badExpect.status).toBe(2);
    expect(parseJsonStdout(badExpect).ok).toBe(false);
  });

  it('does not create a data folder while running', () => {
    const file = writeJson('greet.json', greetingWorkflow());
    const before = fs.existsSync(path.join(root, '.data'));
    const result = runCliProcess(['run', file, '--offline', '--json']);
    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(root, '.data'))).toBe(before);
    const entries = fs.readdirSync(dir).sort();
    expect(entries).toEqual(['greet.json']);
  });
});
