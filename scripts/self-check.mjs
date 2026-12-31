#!/usr/bin/env node
/**
 * Terressamation self-check: typecheck -> unit tests -> production build -> live smoke.
 * Exits 0 only when every step passes. Writes .logs/self-check.json.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logsDir = path.join(root, '.logs');
fs.mkdirSync(logsDir, { recursive: true });

const smokeResultPath = path.join(logsDir, 'smoke-api.json');
const startedAt = new Date();
const startedMs = Date.now();

function modulePath(...parts) {
  const full = path.join(root, 'node_modules', ...parts);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing ${path.relative(root, full)}. Run npm install first.`);
  }
  return full;
}

const steps = [
  {
    id: 'typecheck',
    label: 'Typecheck',
    cmd: process.execPath,
    args: [modulePath('typescript', 'bin', 'tsc'), '--noEmit'],
    timeoutMs: 120_000,
  },
  {
    id: 'tests',
    label: 'Unit tests',
    cmd: process.execPath,
    args: [modulePath('vitest', 'vitest.mjs'), 'run'],
    timeoutMs: 240_000,
  },
  {
    id: 'build',
    label: 'Production build',
    cmd: process.execPath,
    args: [modulePath('vite', 'bin', 'vite.js'), 'build'],
    timeoutMs: 180_000,
  },
  {
    id: 'smoke',
    label: 'Production smoke',
    cmd: process.execPath,
    args: [path.join(root, 'scripts', 'smoke-api.mjs')],
    timeoutMs: 90_000,
    env: { SMOKE_RESULT_PATH: smokeResultPath },
  },
];

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const stripAnsi = (text) => text.replace(ANSI, '');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runStep(step) {
  return new Promise((resolve) => {
    const child = spawn(step.cmd, step.args, {
      cwd: root,
      env: { ...process.env, ...(step.env ?? {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const cap = (current, chunk) => (current + chunk.toString()).slice(-250_000);

    child.stdout.on('data', (chunk) => {
      stdout = cap(stdout, chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr = cap(stderr, chunk);
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* already exited */
      }
    }, step.timeoutMs);

    const started = Date.now();
    child.once('error', (error) => {
      clearTimeout(timer);
      resolve({
        id: step.id,
        label: step.label,
        ok: false,
        exitCode: null,
        timedOut,
        durationMs: Date.now() - started,
        stdout,
        stderr: `${stderr}\n${error.message}`.trim(),
      });
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({
        id: step.id,
        label: step.label,
        ok: code === 0 && !timedOut,
        exitCode: code,
        signal: signal ?? null,
        timedOut,
        durationMs: Date.now() - started,
        stdout,
        stderr,
      });
    });
  });
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function tail(text, lines = 40) {
  return stripAnsi(text).trim().split(/\r?\n/).slice(-lines).join('\n');
}

function summarizeTests(stdout) {
  const clean = stripAnsi(stdout);
  const files = clean.match(/^\s*Test Files\s+.*$/m)?.[0]?.trim().replace(/\s+/g, ' ');
  const tests = clean.match(/^\s*Tests\s+.*$/m)?.[0]?.trim().replace(/\s+/g, ' ');
  if (files && tests) return `${files.replace(/\s*\(\d+\)$/, '')} · ${tests.replace(/\s*\(\d+\)$/, '')}`;
  return tests || files || 'completed';
}

function summarizeBuild(stdout, stderr) {
  const clean = stripAnsi(`${stdout}\n${stderr}`);
  const built = clean.match(/built in\s+[\d.]+\s*m?s/i)?.[0];
  return built ? built.replace(/\s+/g, ' ') : 'built';
}

function readSmokeResult() {
  try {
    return JSON.parse(fs.readFileSync(smokeResultPath, 'utf8'));
  } catch {
    return null;
  }
}

const results = [];
let smokeResult = null;

try {
  console.log('Terressamation self-check');
  for (const step of steps) {
    if (step.id === 'smoke') {
      try {
        fs.rmSync(smokeResultPath, { force: true });
      } catch {
        /* ignore */
      }
    }
    const result = await runStep(step);
    results.push(result);

    let summary = '';
    if (result.ok) {
      if (step.id === 'typecheck') summary = 'no type errors';
      else if (step.id === 'tests') summary = summarizeTests(result.stdout);
      else if (step.id === 'build') summary = summarizeBuild(result.stdout, result.stderr);
      else if (step.id === 'smoke') {
        smokeResult = readSmokeResult();
        if (smokeResult) summary = `${smokeResult.total - smokeResult.failed}/${smokeResult.total} checks passed`;
        else {
          const line = stripAnsi(result.stdout).match(/^SMOKE .*$/m)?.[0]?.trim();
          summary = line ?? 'smoke passed';
        }
      }
    } else {
      summary = result.timedOut
        ? `timed out after ${seconds(step.timeoutMs)}`
        : `failed (exit ${result.exitCode ?? 'none'})`;
      if (step.id === 'smoke') smokeResult = readSmokeResult();
    }

    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${step.label.padEnd(18)} ${seconds(result.durationMs).padStart(6)}  ${summary}`);

    if (!result.ok) {
      const combined = `${result.stdout}${result.stderr ? `\n${result.stderr}` : ''}`;
      console.log(`\n--- ${step.label} output (last 60 lines) ---`);
      console.log(tail(combined, 60) || '(no output)');
      console.log(`--- end ${step.label} ---\n`);
      if (step.id === 'smoke') {
        const failedChecks = (smokeResult?.checks ?? []).filter((item) => !item.ok);
        if (failedChecks.length) {
          for (const item of failedChecks) console.log(`  FAILED CHECK: ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
        }
      }
    } else if (step.id === 'smoke') {
      smokeResult = readSmokeResult();
    }
    // Give the OS a beat between heavy steps so ports/files settle.
    await sleep(40);
  }
} catch (error) {
  results.push({
    id: 'harness',
    label: 'Harness',
    ok: false,
    exitCode: 1,
    durationMs: 0,
    stdout: '',
    stderr: error instanceof Error ? error.message : String(error),
  });
  console.log(`FAIL  Harness            ${seconds(0).padStart(6)}  ${error instanceof Error ? error.message : String(error)}`);
}

const ok = results.length === steps.length && results.every((result) => result.ok);
const finishedAt = new Date();
const durationMs = Date.now() - startedMs;

// Always refresh the smoke artifact, even if a smoke step failed or was skipped.
if (fs.existsSync(smokeResultPath)) {
  smokeResult = readSmokeResult();
}

const stepSummaries = results.map((result) => {
  const record = {
    id: result.id,
    label: result.label,
    ok: result.ok,
    exitCode: result.exitCode ?? null,
    durationMs: result.durationMs,
    timedOut: Boolean(result.timedOut),
  };
  if (!result.ok) {
    record.errorTail = tail(`${result.stdout}\n${result.stderr}`, 25).slice(-3000);
  }
  return record;
});

const report = {
  ok,
  command: 'node scripts/self-check.mjs',
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  durationMs,
  steps: stepSummaries,
  smoke: smokeResult
    ? {
        ok: smokeResult.ok,
        total: smokeResult.total,
        failed: smokeResult.failed,
        port: smokeResult.port,
        checks: smokeResult.checks,
      }
    : null,
};
fs.writeFileSync(path.join(logsDir, 'self-check.json'), JSON.stringify(report, null, 2));

const failedSteps = results.filter((result) => !result.ok).length;
console.log(`${ok ? 'SELF-CHECK PASS' : `SELF-CHECK FAIL (${failedSteps} step${failedSteps === 1 ? '' : 's'} failed)`} — ${seconds(durationMs)}`);
console.log(`Report: ${path.relative(root, path.join(logsDir, 'self-check.json'))}`);
process.exit(ok ? 0 : 1);
