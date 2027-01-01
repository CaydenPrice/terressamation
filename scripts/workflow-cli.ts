#!/usr/bin/env node
/**
 * Terressamation workflow CLI: run and test exported workflows offline.
 *
 * Usage:
 *   npm run workflow -- run <workflow.json> [options]
 *   npm run workflow -- run --template <id|name> [options]
 *   npm run workflow -- test <workflow.json> --cases <cases.json> [options]
 *   npm run workflow -- test --template <id|name> --cases <cases.json> [options]
 *   npm run workflow -- templates
 *
 * The CLI loads the workflow into memory and calls the same engine as the
 * server and the browser edition. It never reads or writes a data folder,
 * and it does not load saved connections or workspace variables.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Execution,
  Item,
  StepRun,
  Workflow,
  WorkflowSettings,
  WorkflowTemplate,
} from '../shared/types';
import { newId } from '../shared/catalog';
import { TEMPLATES, getTemplate, instantiateTemplate } from '../shared/templates';
import { runWorkflow } from '../server/engine';
import { importWorkflowJson, type ImportedWorkflow } from '../src/lib/n8n';

export const MAX_CLI_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_TEST_CASES = 200;

const BOOLEAN_FLAGS = new Set(['offline', 'json', 'help', 'version']);
const VALUE_FLAGS = new Set([
  'input',
  'input-file',
  'expect',
  'expect-file',
  'expect-status',
  'expect-error',
  'cases',
  'template',
  'name',
]);

export const HELP_TEXT = `Terressamation workflow CLI

Usage:
  npm run workflow -- run <workflow.json> [options]
  npm run workflow -- run --template <id|name> [options]
  npm run workflow -- test <workflow.json> --cases <cases.json> [options]
  npm run workflow -- test --template <id|name> --cases <cases.json> [options]
  npm run workflow -- templates
  npm run workflow -- --help
  npm run workflow -- --version

Commands:
  run <file>         Run one workflow JSON file (Terressamation or n8n export).
  test <file>        Run every case in a cases JSON file against the workflow.
  templates          List built-in workflow templates you can run with --template.

Run options:
  --input <json>         Trigger payload as a JSON object, for example '{"name":"Ada"}'.
  --input-file <path>    Read the trigger payload from a JSON file.
  --expect <json>        Expected output: an object (subset match on the first output
                         item) or an array of objects (matches every output item).
  --expect-file <path>   Read the expected output from a JSON file.
  --expect-status <s>    Expected workflow status: "success" or "error".
  --expect-error <text>  Expected error text substring (infers --expect-status error).
  --offline              Block all network requests. Demo AI and pure nodes still run.
  --template <id|name>   Use a built-in template instead of a workflow file.
  --name <text>          Override the workflow name for this run.
  --json                 Print only machine-readable JSON to standard output.

Test options:
  --cases <path>         Required cases JSON file: { "cases": [ ... ] } or an array.
                         A case has: name?, input?, expect?, expectStatus?, expectErrorIncludes?.
  --template <id|name>   Test a built-in template instead of a workflow file.
  --name <text>          Ignore the file name and use this workflow name.
  --offline              Block all network requests for every case.
  --json                 Print only machine-readable JSON to standard output.

Output matching:
  * Objects match as a subset: expected keys must exist and match, extra keys are ignored.
  * Arrays must have the same length; each expected item must match the matching item.
  * Output items are compared by their json value (not the { json } wrapper).
  * A normal run passes only when the workflow ends with status "success".

Exit codes:
  0  Workflow succeeded, expectations matched, or all cases passed.
  1  Workflow failed, an expectation did not match, or a case failed.
  2  Invalid command, option, or file.

Examples:
  npm run --silent workflow -- run my-flow.json --input '{"email":"ada@example.com"}'
  npm run --silent workflow -- run my-flow.json --expect '{"ok":true}' --offline --json
  npm run --silent workflow -- test my-flow.json --cases my-flow.cases.json
  npm run --silent workflow -- run --template lead-qualifier --offline

Notes:
  * For clean JSON in scripts, use "npm run --silent workflow -- ... --json".
  * Connections, workspace variables, API keys, and scheduled runs are not loaded.
  * Network nodes make real requests unless you pass --offline.
  * Code nodes run local JavaScript. Only run workflows you trust.
`;

export class CliError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode = 2) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

export interface ParsedCliArgs {
  command?: string;
  positionals: string[];
  flags: Record<string, string | true>;
  jsonMode: boolean;
}

export interface WorkflowSource {
  workflow: Workflow;
  source: string;
  warnings: string[];
}

export interface RunOptionsCli {
  input?: Record<string, unknown>;
  expect?: unknown;
  expectStatus?: 'success' | 'error';
  expectError?: string;
  offline?: boolean;
}

export interface WorkflowTestCase {
  name: string;
  input?: Record<string, unknown>;
  expect?: unknown;
  expectStatus?: 'success' | 'error';
  expectErrorIncludes?: string;
}

export interface RunOutcome {
  ok: boolean;
  execution: Execution;
  requiredStatus: 'success' | 'error';
  mismatches: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function out(text: string): void {
  process.stdout.write(`${text}\n`);
}

function errOut(text: string): void {
  process.stderr.write(`${text}\n`);
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | true> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg === '-v') {
      flags.version = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      const name = equals >= 0 ? arg.slice(2, equals) : arg.slice(2);
      const inline = equals >= 0 ? arg.slice(equals + 1) : undefined;
      if (BOOLEAN_FLAGS.has(name)) {
        if (inline !== undefined) throw new CliError(`--${name} does not take a value.`);
        flags[name] = true;
        continue;
      }
      if (VALUE_FLAGS.has(name)) {
        let value = inline;
        if (value === undefined) {
          value = argv[index + 1];
          if (value === undefined) throw new CliError(`--${name} needs a value.`);
          index += 1;
        }
        if (value === '') {
          if (name === 'expect-error' || name === 'name') {
            throw new CliError(`--${name} needs a non-empty value.`);
          }
          throw new CliError(`--${name} needs a value.`);
        }
        flags[name] = value;
        continue;
      }
      throw new CliError(`Unknown option "--${name}". Run with --help to see options.`);
    }
    if (arg.startsWith('-') && arg.length > 1) {
      throw new CliError(`Unknown option "${arg}". Run with --help to see options.`);
    }
    positionals.push(arg);
  }

  const command = positionals[0];
  return {
    command,
    positionals,
    flags,
    jsonMode: flags.json === true,
  };
}

function stringFlag(args: ParsedCliArgs, name: string): string | undefined {
  const value = args.flags[name];
  return typeof value === 'string' ? value : undefined;
}

function assertAllowedFlags(args: ParsedCliArgs, allowed: string[]): void {
  const allowedAll = new Set([...allowed, 'json', 'help', 'version']);
  for (const key of Object.keys(args.flags)) {
    if (!allowedAll.has(key)) {
      throw new CliError(`--${key} is not used with the "${args.command ?? 'workflow'}" command. Run with --help to see options.`);
    }
  }
}

function readTextFile(filePath: string, label: string): string {
  let stats: fs.Stats;
  try {
    stats = fs.statSync(filePath);
  } catch {
    throw new CliError(`Cannot read ${label} file "${filePath}". Check that the path is correct.`);
  }
  if (!stats.isFile()) throw new CliError(`${label} path "${filePath}" is not a file.`);
  if (stats.size > MAX_CLI_FILE_BYTES) {
    throw new CliError(`${label} file is too large. The maximum is ${Math.round(MAX_CLI_FILE_BYTES / (1024 * 1024))} MB.`);
  }
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new CliError(`Cannot read ${label} file "${filePath}". Check the file permissions and try again.`);
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new CliError(`${label} is not valid JSON: ${errorText(err)}`);
  }
}

function readJsonFile(filePath: string, label: string): unknown {
  return parseJson(readTextFile(filePath, label), `${label} file`);
}

function parseObjectInput(raw: string, label: string): Record<string, unknown> {
  const parsed = parseJson(raw, label);
  if (!isPlainObject(parsed)) {
    throw new CliError(`${label} must be a JSON object, like {"name":"Ada"}.`);
  }
  return { ...parsed };
}

function parseTriggerInput(args: ParsedCliArgs): Record<string, unknown> | undefined {
  const inline = stringFlag(args, 'input');
  const file = stringFlag(args, 'input-file');
  if (inline !== undefined && file !== undefined) {
    throw new CliError('Use either --input or --input-file, not both.');
  }
  if (inline !== undefined) return parseObjectInput(inline, '--input');
  if (file !== undefined) {
    const parsed = readJsonFile(file, 'Input');
    if (!isPlainObject(parsed)) {
      throw new CliError('Input file must contain a JSON object, like {"name":"Ada"}.');
    }
    return { ...parsed };
  }
  return undefined;
}

function parseExpectation(args: ParsedCliArgs): unknown {
  const inline = stringFlag(args, 'expect');
  const file = stringFlag(args, 'expect-file');
  if (inline !== undefined && file !== undefined) {
    throw new CliError('Use either --expect or --expect-file, not both.');
  }
  let parsed: unknown;
  let label = '--expect';
  if (inline !== undefined) {
    parsed = parseJson(inline, '--expect');
  } else if (file !== undefined) {
    label = 'Expect file';
    parsed = readJsonFile(file, 'Expect');
  } else {
    return undefined;
  }
  if (!isPlainObject(parsed) && !Array.isArray(parsed)) {
    throw new CliError(`${label} must be a JSON object or an array of output objects.`);
  }
  return parsed;
}

function parseExpectedStatus(args: ParsedCliArgs): 'success' | 'error' | undefined {
  const raw = stringFlag(args, 'expect-status');
  if (raw === undefined) return undefined;
  if (raw !== 'success' && raw !== 'error') {
    throw new CliError('--expect-status must be "success" or "error".');
  }
  return raw;
}

export function normalizeCases(raw: unknown): WorkflowTestCase[] {
  const source = Array.isArray(raw) ? raw : isPlainObject(raw) ? raw.cases : undefined;
  if (!Array.isArray(source)) {
    throw new CliError('Cases file must contain a "cases" array, or be an array of cases.');
  }
  if (source.length === 0) throw new CliError('Cases file needs at least one test case.');
  if (source.length > MAX_TEST_CASES) {
    throw new CliError(`Cases file has too many cases. The maximum is ${MAX_TEST_CASES}.`);
  }
  return source.map((entry, index): WorkflowTestCase => {
    const fallbackName = `Case ${index + 1}`;
    if (!isPlainObject(entry)) throw new CliError(`${fallbackName} must be an object.`);
    let name = fallbackName;
    if ('name' in entry && entry.name !== undefined) {
      if (typeof entry.name !== 'string') throw new CliError(`${fallbackName}: name must be text.`);
      const trimmed = entry.name.trim();
      if (trimmed) name = trimmed.slice(0, 120);
    }
    const testCase: WorkflowTestCase = { name };
    if ('input' in entry && entry.input !== undefined) {
      if (!isPlainObject(entry.input)) {
        throw new CliError(`Case "${name}": input must be a JSON object.`);
      }
      testCase.input = { ...entry.input };
    }
    if ('expect' in entry && entry.expect !== undefined) {
      if (!isPlainObject(entry.expect) && !Array.isArray(entry.expect)) {
        throw new CliError(`Case "${name}": expect must be a JSON object or an array of output objects.`);
      }
      testCase.expect = entry.expect;
    }
    if ('expectStatus' in entry && entry.expectStatus !== undefined) {
      if (entry.expectStatus !== 'success' && entry.expectStatus !== 'error') {
        throw new CliError(`Case "${name}": expectStatus must be "success" or "error".`);
      }
      testCase.expectStatus = entry.expectStatus;
    }
    if ('expectErrorIncludes' in entry && entry.expectErrorIncludes !== undefined) {
      if (typeof entry.expectErrorIncludes !== 'string' || !entry.expectErrorIncludes.trim()) {
        throw new CliError(`Case "${name}": expectErrorIncludes must be non-empty text.`);
      }
      testCase.expectErrorIncludes = entry.expectErrorIncludes;
    }
    return testCase;
  });
}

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
 * item by item; primitives must be equal.
 */
export function subsetMatch(expected: unknown, actual: unknown, pathPrefix = '$', mismatches: string[] = []): string[] {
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

function compareExpected(expected: unknown, output: Item[], mismatches: string[]): void {
  const actualItems = output.map((item) => (isPlainObject(item?.json) ? item.json : {}));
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

const OFFLINE_FETCH = (async () => {
  throw new Error('Offline mode is on: network requests are disabled. Remove --offline to allow HTTP, integrations, or hosted AI calls.');
}) as typeof fetch;

async function executeWorkflow(
  workflow: Workflow,
  input: Record<string, unknown> | undefined,
  offline: boolean,
): Promise<Execution> {
  // Offline runs never connect: the fetch implementation throws before any
  // socket opens. Skip DNS validation too so offline mode cannot leak a lookup.
  const previousVitest = process.env.VITEST;
  const hideDns = offline && !previousVitest;
  if (hideDns) process.env.VITEST = '1';
  try {
    return await runWorkflow(workflow, {
      mode: 'manual',
      credentials: {},
      variables: {},
      ...(input !== undefined ? { triggerData: input } : {}),
      ...(offline ? { fetchImpl: OFFLINE_FETCH } : {}),
    });
  } finally {
    if (hideDns) {
      if (previousVitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = previousVitest;
    }
  }
}

export async function runCli(
  workflow: Workflow,
  options: RunOptionsCli = {},
): Promise<RunOutcome> {
  const requiredStatus: 'success' | 'error' =
    options.expectStatus ?? (options.expectError !== undefined ? 'error' : 'success');
  const execution = await executeWorkflow(workflow, options.input, options.offline === true);
  const mismatches: string[] = [];

  if (execution.status !== requiredStatus) {
    mismatches.push(`status: expected "${requiredStatus}", got "${execution.status}"`);
  }
  if (options.expectError !== undefined) {
    const haystack = [
      execution.error ?? '',
      ...execution.steps.filter((step) => step.status === 'error').map((step) => step.error ?? ''),
    ].join('\n');
    if (!haystack.includes(options.expectError)) {
      mismatches.push(
        `error: expected to include ${previewValue(options.expectError)}, got ${previewValue(haystack.trim())}`,
      );
    }
  }
  if (options.expect !== undefined && execution.status === 'success') {
    compareExpected(options.expect, execution.output, mismatches);
  }

  return {
    ok: mismatches.length === 0,
    execution,
    requiredStatus,
    mismatches,
  };
}

function summarizeSteps(steps: StepRun[]): Array<Record<string, unknown>> {
  return steps.map((step) => ({
    nodeName: step.nodeName,
    nodeType: step.nodeType,
    status: step.status,
    durationMs: step.durationMs,
    ...(step.error ? { error: step.error } : {}),
    ...(step.attempts && step.attempts > 1 ? { attempts: step.attempts } : {}),
  }));
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 1) return '<1 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function runResultJson(outcome: RunOutcome, meta: { source: string; warnings: string[]; offline: boolean }): Record<string, unknown> {
  const { execution } = outcome;
  return {
    ok: outcome.ok,
    workflow: execution.workflowName,
    source: meta.source,
    status: execution.status,
    expectedStatus: outcome.requiredStatus,
    durationMs: execution.durationMs,
    steps: summarizeSteps(execution.steps),
    output: execution.output,
    mismatches: outcome.mismatches,
    ...(execution.error ? { error: execution.error } : {}),
    warnings: meta.warnings,
    offline: meta.offline,
  };
}

function resolveTemplate(key: string): WorkflowTemplate {
  const trimmed = key.trim();
  const found =
    getTemplate(trimmed) ??
    TEMPLATES.find((template) => template.id.toLowerCase() === trimmed.toLowerCase()) ??
    TEMPLATES.find((template) => template.name.toLowerCase() === trimmed.toLowerCase());
  if (!found) {
    throw new CliError(`Unknown template "${key}". Run "npm run workflow -- templates" to list template ids.`);
  }
  return found;
}

function materializeWorkflow(imported: ImportedWorkflow): Workflow {
  const input = imported.workflow;
  const now = new Date().toISOString();
  const settings: WorkflowSettings = isPlainObject(input.settings) ? { ...(input.settings as WorkflowSettings) } : {};
  return {
    id: newId('wf'),
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 120) : 'Imported workflow',
    description: typeof input.description === 'string' ? input.description : '',
    nodes: Array.isArray(input.nodes) ? input.nodes : [],
    edges: Array.isArray(input.edges) ? input.edges : [],
    active: false,
    tags: Array.isArray(input.tags) ? input.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    settings,
    createdAt: now,
    updatedAt: now,
  };
}

function loadWorkflowSource(args: ParsedCliArgs): WorkflowSource {
  if (args.positionals.length > 2) {
    throw new CliError(`Too many arguments for "${args.command}". Pass one workflow file, or use --template.`);
  }
  const filePath = args.positionals[1];
  const templateKey = stringFlag(args, 'template');
  if (filePath && templateKey !== undefined) {
    throw new CliError('Use either a workflow file or --template, not both.');
  }
  if (!filePath && templateKey === undefined) {
    throw new CliError(`Add a workflow JSON file after "${args.command}", or use --template <id>.`);
  }
  const nameOverrideRaw = stringFlag(args, 'name');
  const nameOverride = nameOverrideRaw !== undefined ? nameOverrideRaw.trim() : '';
  if (nameOverrideRaw !== undefined && !nameOverride) throw new CliError('--name needs a non-empty workflow name.');

  if (templateKey !== undefined) {
    const template = resolveTemplate(templateKey);
    const workflow = instantiateTemplate(template, newId('wf'));
    if (nameOverride) workflow.name = nameOverride.slice(0, 120);
    return { workflow, source: 'template', warnings: [] };
  }

  const text = readTextFile(filePath as string, 'Workflow');
  let imported: ImportedWorkflow;
  try {
    imported = importWorkflowJson(text, nameOverride ? { name: nameOverride } : {});
  } catch (err) {
    throw new CliError(errorText(err));
  }
  const workflow = materializeWorkflow(imported);
  if (nameOverride) workflow.name = nameOverride.slice(0, 120);
  return { workflow, source: imported.source, warnings: [...imported.warnings] };
}

function printRunHuman(outcome: RunOutcome, meta: { source: string }): void {
  const { execution } = outcome;
  out(`Workflow: ${execution.workflowName} (${meta.source})`);
  out(`Status: ${execution.status} (${formatDuration(execution.durationMs)})`);
  out('Steps:');
  if (execution.steps.length === 0) {
    out('  (no steps ran)');
  } else {
    for (const step of execution.steps) {
      const mark = step.status === 'success' ? 'PASS' : step.status === 'error' ? 'FAIL' : 'SKIP';
      const suffix = step.error ? ` - ${step.error}` : '';
      out(`  ${mark}  ${step.nodeName} [${step.nodeType}] (${formatDuration(step.durationMs)})${suffix}`);
    }
  }
  if (execution.error) out(`Error: ${execution.error}`);
  out('Output:');
  out(JSON.stringify(execution.output.map((item) => item.json), null, 2));
  if (outcome.mismatches.length > 0) {
    out('Mismatches:');
    for (const mismatch of outcome.mismatches) out(`  - ${mismatch}`);
  }
  out(outcome.ok ? 'Result: PASS' : 'Result: FAIL');
}

async function commandRun(args: ParsedCliArgs): Promise<number> {
  assertAllowedFlags(args, [
    'input',
    'input-file',
    'expect',
    'expect-file',
    'expect-status',
    'expect-error',
    'offline',
    'template',
    'name',
  ]);
  const input = parseTriggerInput(args);
  const expect = parseExpectation(args);
  const expectStatus = parseExpectedStatus(args);
  const expectError = stringFlag(args, 'expect-error');
  if (expectError !== undefined && !expectError.length) throw new CliError('--expect-error needs non-empty text.');
  const offline = args.flags.offline === true;
  const { workflow, source, warnings } = loadWorkflowSource(args);
  if (!args.jsonMode) {
    for (const warning of warnings) errOut(`Warning: ${warning}`);
  }

  const outcome = await runCli(workflow, {
    input,
    expect,
    expectStatus,
    expectError,
    offline,
  });

  if (args.jsonMode) {
    out(JSON.stringify(runResultJson(outcome, { source, warnings, offline }), null, 2));
  } else {
    printRunHuman(outcome, { source });
  }
  return outcome.ok ? 0 : 1;
}

async function commandTest(args: ParsedCliArgs): Promise<number> {
  assertAllowedFlags(args, ['cases', 'template', 'name', 'offline']);
  const casesPath = stringFlag(args, 'cases');
  if (!casesPath) throw new CliError('"test" needs --cases <cases.json>.');
  const offline = args.flags.offline === true;

  const cases = normalizeCases(readJsonFile(casesPath, 'Cases'));
  const { workflow, source, warnings } = loadWorkflowSource(args);
  if (!args.jsonMode) {
    for (const warning of warnings) errOut(`Warning: ${warning}`);
  }

  const results: Array<Record<string, unknown>> = [];
  let passed = 0;
  let failed = 0;
  for (const testCase of cases) {
    const outcome = await runCli(workflow, {
      input: testCase.input,
      expect: testCase.expect,
      expectStatus:
        testCase.expectStatus ??
        (testCase.expectErrorIncludes !== undefined && testCase.expect === undefined ? 'error' : undefined),
      expectError: testCase.expectErrorIncludes,
      offline,
    });
    if (outcome.ok) passed += 1;
    else failed += 1;
    const execution = outcome.execution;
    results.push({
      name: testCase.name,
      ok: outcome.ok,
      status: execution.status,
      expectedStatus: outcome.requiredStatus,
      durationMs: execution.durationMs,
      mismatches: outcome.mismatches,
      ...(execution.error ? { error: execution.error } : {}),
    });
    if (!args.jsonMode) {
      out(`${outcome.ok ? 'PASS' : 'FAIL'}  ${testCase.name} (${execution.status}, ${formatDuration(execution.durationMs)})`);
      if (execution.error) out(`  Error: ${execution.error}`);
      for (const mismatch of outcome.mismatches) out(`  - ${mismatch}`);
    }
  }

  const ok = failed === 0;
  if (args.jsonMode) {
    out(
      JSON.stringify(
        {
          ok,
          workflow: workflow.name,
          source,
          offline,
          total: cases.length,
          passed,
          failed,
          results,
          warnings,
        },
        null,
        2,
      ),
    );
  } else {
    out(`Summary: ${passed} passed, ${failed} failed (${cases.length} total)`);
  }
  return ok ? 0 : 1;
}

function commandTemplates(args: ParsedCliArgs): number {
  assertAllowedFlags(args, []);
  if (args.positionals.length > 1) throw new CliError('The "templates" command takes no arguments.');
  if (args.jsonMode) {
    out(
      JSON.stringify(
        {
          ok: true,
          templates: TEMPLATES.map((template) => ({
            id: template.id,
            name: template.name,
            category: template.category,
            description: template.description,
          })),
        },
        null,
        2,
      ),
    );
    return 0;
  }
  out(`Templates (${TEMPLATES.length}):`);
  const width = Math.max(...TEMPLATES.map((template) => template.id.length), 8);
  for (const template of TEMPLATES) {
    out(`  ${template.id.padEnd(width)}  ${template.name} - ${template.category}`);
  }
  out('Run one with: npm run workflow -- run --template <id>');
  return 0;
}

function readCliVersion(): string {
  try {
    const scriptDir = path.dirname(fileURLToPath(import.meta.url));
    const raw = fs.readFileSync(path.resolve(scriptDir, '..', 'package.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(parsed) && typeof parsed.version === 'string') return parsed.version;
  } catch {
    // Fall through to the fallback version.
  }
  return '0.0.0';
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const jsonModeHint = argv.includes('--json');
  try {
    const args = parseCliArgs(argv);
    if (args.flags.help === true) {
      out(HELP_TEXT.trimEnd());
      return 0;
    }
    if (args.flags.version === true) {
      out(`terressamation workflow CLI ${readCliVersion()}`);
      return 0;
    }
    if (!args.command) {
      throw new CliError('Enter a command: run, test, or templates. Run with --help to see options.');
    }
    if (args.command === 'run') return await commandRun(args);
    if (args.command === 'test') return await commandTest(args);
    if (args.command === 'templates') return commandTemplates(args);
    throw new CliError(`Unknown command "${args.command}". Use run, test, or templates.`);
  } catch (err) {
    const message = errorText(err);
    const exitCode = err instanceof CliError ? err.exitCode : 2;
    if (jsonModeHint) {
      out(JSON.stringify({ ok: false, error: message }, null, 2));
    } else {
      errOut(`Error: ${message}`);
    }
    return exitCode;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain = invokedPath !== '' && invokedPath === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      errOut(`Error: ${errorText(err)}`);
      process.exitCode = 2;
    },
  );
}
