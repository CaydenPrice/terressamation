#!/usr/bin/env node
/**
 * Production smoke test for Terressamation.
 * Boots the built app on an isolated port + data directory, exercises real
 * HTTP flows, then tears everything down. No external network is used.
 */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.SMOKE_PORT || 3197);
const base = `http://127.0.0.1:${port}`;
const tsxCli = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-smoke-'));
const startedAt = Date.now();

const STUDIO_KEY = process.env.SMOKE_ACCESS_KEY || 'smoke-test-studio-key';
const checks = [];
let failed = 0;

function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  checks.push({ name, ok, detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  — ${detail}` : ''}`);
  if (!ok) failed += 1;
  return ok;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(pathname, { method = 'GET', body, headers = {}, timeout = 15_000, studioAuth = true } = {}) {
  const hasExplicitAuth = Object.keys(headers).some((key) => {
    const lower = key.toLowerCase();
    return lower === 'authorization' || lower === 'x-api-key';
  });
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
      ...(studioAuth && !hasExplicitAuth ? { Authorization: `Bearer ${STUDIO_KEY}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return {
    status: response.status,
    text,
    json,
    contentType: response.headers.get('content-type') || '',
    headers: response.headers,
  };
}

function outputItems(payload) {
  // Webhook responses return { output }, runs return { execution: { output } }.
  const raw = payload?.execution?.output ?? payload?.output ?? [];
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (item && typeof item === 'object' && 'json' in item ? item.json : item))
    .filter((item) => item && typeof item === 'object');
}

function serverLogTail() {
  const combined = `${serverLogs.stdout}${serverLogs.stderr}`.trim();
  if (!combined) return '(no server output)';
  return combined.split(/\r?\n/).slice(-24).join('\n');
}

let child = null;
let serverLogs = { stdout: '', stderr: '' };
let serverExited = false;

function appendLogs(bucket, chunk) {
  const next = (serverLogs[bucket] + chunk).slice(-16_000);
  serverLogs[bucket] = next;
}

async function stopServer() {
  if (!child || serverExited) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        /* already gone */
      }
    }
  }
  await Promise.race([once(child, 'exit').catch(() => undefined), sleep(2_500)]);
  if (!serverExited) {
    if (process.platform !== 'win32') {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    } else {
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    }
    await Promise.race([once(child, 'exit').catch(() => undefined), sleep(1_000)]);
  }
}

async function startServer() {
  if (!fs.existsSync(tsxCli)) {
    throw new Error(`tsx CLI not found at ${tsxCli}. Run npm install first.`);
  }
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    throw new Error('dist/index.html is missing. Run the build before the smoke test.');
  }

  // Do not accidentally test some other process that already owns the port.
  try {
    const existing = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(500) });
    if (existing.ok) {
      throw new Error(`Port ${port} is already serving something. Set SMOKE_PORT to a free port.`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already serving')) throw error;
    // Connection refused is what we expect on a free port.
  }

  child = spawn(process.execPath, [tsxCli, 'server/index.ts', '--prod'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      TERRESSAMATION_DATA_DIR: tempDir,
      TERRESSAMATION_ENCRYPTION_KEY: 'qa-test-key-not-a-real-secret',
      TERRESSAMATION_ACCESS_KEY: STUDIO_KEY,
    },
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => appendLogs('stdout', chunk));
  child.stderr.on('data', (chunk) => appendLogs('stderr', chunk));
  child.once('exit', () => {
    serverExited = true;
  });

  const deadline = Date.now() + 20_000;
  let lastError = 'no response yet';
  while (Date.now() < deadline) {
    if (serverExited) {
      throw new Error(`Production server exited before becoming ready.\n${serverLogTail()}`);
    }
    try {
      const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1_500) });
      if (res.ok) {
        const health = await res.json();
        if (health?.ok === true && health?.service === 'terressamation') return;
        lastError = `unexpected health payload: ${JSON.stringify(health).slice(0, 160)}`;
      } else {
        lastError = `health returned HTTP ${res.status}`;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(200);
  }
  throw new Error(`Server did not become ready within 20s (${lastError}).\n${serverLogTail()}`);
}

async function main() {
  try {
    await startServer();
    check('production server answers /api/health', true);

    // ----------------------------------------------------------- Studio access
    const lockedSession = await request('/api/session', { studioAuth: false });
    check(
      'GET /api/session reports a locked studio without a key',
      lockedSession.status === 200 && lockedSession.json?.locked === true && lockedSession.json?.unlocked === false,
      `status=${lockedSession.status} body=${lockedSession.text.slice(0, 120)}`,
    );
    const unlockedSession = await request('/api/session');
    check(
      'GET /api/session reports unlocked with the access key',
      unlockedSession.status === 200 && unlockedSession.json?.unlocked === true,
      `status=${unlockedSession.status}`,
    );
    const lockedApi = await request('/api/workflows', { studioAuth: false });
    check(
      'studio API rejects requests without the access key',
      lockedApi.status === 401 && lockedApi.json?.code === 'access_key_required',
      `status=${lockedApi.status}`,
    );
    const wrongKey = await request('/api/workflows', { studioAuth: false, headers: { Authorization: 'Bearer wrong-smoke-key' } });
    check('studio API rejects a wrong access key', wrongKey.status === 401 && wrongKey.json?.code === 'access_key_required', `status=${wrongKey.status}`);
    const crossOrigin = await request('/api/workflows', {
      method: 'POST',
      body: { name: 'Blocked cross-origin write' },
      headers: { Origin: 'https://evil.example' },
    });
    check('studio API blocks cross-origin writes', crossOrigin.status === 403, `status=${crossOrigin.status}`);
    const publicApi = await request('/api/v1/workflows', { studioAuth: false });
    check('API v1 still requires its own API key', publicApi.status === 401, `status=${publicApi.status}`);

    // ---------------------------------------------------------------- Static SPA
    const home = await request('/');
    check('GET / returns 200 HTML', home.status === 200 && /text\/html/i.test(home.contentType), `status=${home.status} type=${home.contentType}`);
    check(
      'index.html includes iOS web clip and manifest tags',
      home.text.includes('apple-mobile-web-app-capable') &&
        home.text.includes('rel="apple-touch-icon"') &&
        home.text.includes('rel="manifest"'),
    );
    const manifest = await request('/manifest.webmanifest');
    check(
      'GET /manifest.webmanifest returns the web app manifest',
      manifest.status === 200 &&
        manifest.json?.name === 'Terressamation' &&
        manifest.json?.display === 'standalone' &&
        Array.isArray(manifest.json?.icons) &&
        manifest.json.icons.length >= 2,
      `status=${manifest.status} type=${manifest.contentType}`,
    );
    const touchIcon = await fetch(`${base}/apple-touch-icon.png`);
    const touchIconBytes = await touchIcon.arrayBuffer();
    check(
      'GET /apple-touch-icon.png returns a PNG icon',
      touchIcon.status === 200 && touchIconBytes.byteLength > 1000,
      `status=${touchIcon.status} bytes=${touchIconBytes.byteLength}`,
    );
    check(
      'production responses send security headers and CSP',
      home.headers.get('x-content-type-options') === 'nosniff' &&
        /default-src 'self'/.test(home.headers.get('content-security-policy') || '') &&
        /script-src 'self'/.test(home.headers.get('content-security-policy') || ''),
      `csp=${home.headers.get('content-security-policy') || '(none)'}`,
    );
    check('served HTML contains Terressamation shell', /<title>[^<]*Terressamation/i.test(home.text) && home.text.includes('id="root"'));
    const fallback = await request('/workflows/anything');
    check(
      'SPA fallback /workflows/anything returns app HTML',
      fallback.status === 200 && /text\/html/i.test(fallback.contentType) && fallback.text.includes('id="root"'),
      `status=${fallback.status} type=${fallback.contentType}`,
    );

    // ---------------------------------------------------------------- Seed data
    const wfList = await request('/api/workflows');
    const workflows = Array.isArray(wfList.json?.workflows) ? wfList.json.workflows : [];
    const names = workflows.map((workflow) => workflow.name);
    check('GET /api/workflows returns >= 3 seeded workflows', wfList.status === 200 && workflows.length >= 3, `status=${wfList.status} count=${workflows.length}`);
    check(
      'seed includes lead, support, and signal workflows',
      ['AI Lead Qualifier', 'Support Ticket Triage', 'Daily Signal'].every((name) => names.includes(name)),
      `names=${names.join(', ')}`,
    );
    const seededSupport = workflows.find((workflow) => workflow.name === 'Support Ticket Triage');
    check('seeded support workflow is live for its webhook', seededSupport?.active === true);

    const execList = await request('/api/executions?limit=50');
    const seededExecutions = Array.isArray(execList.json?.executions) ? execList.json.executions : [];
    check(
      'seed includes >= 2 real executions',
      execList.status === 200 && seededExecutions.length >= 2 && seededExecutions.filter((run) => run.status === 'success').length >= 2,
      `status=${execList.status} count=${seededExecutions.length}`,
    );
    if (seededSupport) {
      const supportRuns = await request(`/api/workflows/${encodeURIComponent(seededSupport.id)}/executions?limit=10`);
      check(
        'seeded workflow execution listing has the seeded run',
        supportRuns.status === 200 && Array.isArray(supportRuns.json?.executions) && supportRuns.json.executions.length >= 1,
        `status=${supportRuns.status}`,
      );
    }

    // ------------------------------------------------------ Template + workflow run
    const createRes = await request('/api/workflows', { method: 'POST', body: { templateId: 'lead-qualifier' } });
    const workflow = createRes.json?.workflow;
    check('POST /api/workflows from lead-qualifier template returns 201', createRes.status === 201 && Boolean(workflow?.id), `status=${createRes.status}`);
    check(
      'template workflow has 6 nodes and 5 connections',
      workflow?.nodes?.length === 6 && workflow?.edges?.length === 5,
      `nodes=${workflow?.nodes?.length} edges=${workflow?.edges?.length}`,
    );
    check('new template workflow starts as a draft', workflow?.active === false);

    let execution = null;
    if (workflow?.id) {
      const runRes = await request(`/api/workflows/${encodeURIComponent(workflow.id)}/run`, { method: 'POST', body: {} });
      execution = runRes.json?.execution;
      check('POST /api/workflows/:id/run succeeds (HTTP 200, status success)', runRes.status === 200 && execution?.status === 'success', `status=${runRes.status} exec=${execution?.status} err=${execution?.error ?? runRes.json?.error ?? ''}`);
      const items = outputItems(runRes.json);
      check(
        'lead run output is qualified and its reply mentions Maya',
        items.some(
          (item) =>
            item.status === 'qualified' &&
            typeof item.reply === 'string' &&
            /maya/i.test(item.reply) &&
            item.reply.trim().length > 40,
        ),
        `output=${JSON.stringify(items).slice(0, 300)}`,
      );
      check('lead run records all six step results', Array.isArray(execution?.steps) && execution.steps.length === 6, `steps=${execution?.steps?.length}`);
      const executionId = execution?.id;
      check('run returned an execution id', typeof executionId === 'string' && executionId.length > 0);

      if (executionId) {
        const listRes = await request(`/api/workflows/${encodeURIComponent(workflow.id)}/executions?limit=10`);
        const summaries = Array.isArray(listRes.json?.executions) ? listRes.json.executions : [];
        check(
          'execution appears in workflow history',
          listRes.status === 200 && summaries.some((item) => item.id === executionId && item.status === 'success'),
          `status=${listRes.status} count=${summaries.length}`,
        );
        const detailRes = await request(`/api/executions/${encodeURIComponent(executionId)}`);
        check(
          'GET /api/executions/:id returns the full run',
          detailRes.status === 200 && detailRes.json?.execution?.id === executionId && Array.isArray(detailRes.json?.execution?.steps),
          `status=${detailRes.status}`,
        );
      }
    } else {
      check('lead run output is qualified and its reply mentions Maya', false, 'template workflow was not created');
      check('execution history and detail are reachable', false, 'template workflow was not created');
    }

    // ------------------------------------------------------------ Live webhook
    const webhookBody = {
      customer: 'QA Bot',
      subject: 'Locked out',
      message: 'This is urgent. Our whole team is locked out and we need help today.',
    };
    const hookRes = await request('/api/webhooks/support-triage', { method: 'POST', body: webhookBody });
    const hookItems = outputItems(hookRes.json);
    check('POST /api/webhooks/support-triage returns 200', hookRes.status === 200 && hookRes.json?.ok === true, `status=${hookRes.status} err=${hookRes.json?.error ?? ''}`);
    check(
      'urgent webhook run outputs priority P1 and a reply',
      hookItems.some(
        (item) =>
          item.priority === 'P1' && typeof item.reply === 'string' && item.reply.trim().length > 20,
      ),
      `output=${JSON.stringify(hookItems).slice(0, 300)}`,
    );

    // ------------------------------------------------------------- Credentials
    const secretValue = 'sk-test-secret-1234';
    const credRes = await request('/api/credentials', {
      method: 'POST',
      body: { name: 'QA OpenAI', type: 'ai-openai', data: { apiKey: secretValue } },
    });
    const credential = credRes.json?.credential;
    const credRaw = credRes.text;
    check('POST /api/credentials creates an encrypted connection', credRes.status === 201 && Boolean(credential?.id), `status=${credRes.status}`);
    check(
      'credential response never exposes the secret',
      !credRaw.includes(secretValue) && !credRaw.includes('sk-test-secret') && credential?.data === undefined && credential?.apiKey === undefined,
      'secret appeared in response',
    );
    check('credential metadata has a masked hint', typeof credential?.hint === 'string' && credential.hint.includes('1234') && !credential.hint.includes('sk-test'));
    if (credential?.id) {
      const credList = await request('/api/credentials');
      check(
        'GET /api/credentials lists metadata without secrets',
        credList.status === 200 &&
          credList.text.includes(credential.id) &&
          !credList.text.includes('sk-test-secret') &&
          Array.isArray(credList.json?.credentials),
      );
      const delRes = await request(`/api/credentials/${encodeURIComponent(credential.id)}`, { method: 'DELETE' });
      const afterDelete = await request('/api/credentials');
      check(
        'DELETE /api/credentials/:id removes the connection',
        delRes.status === 200 && delRes.json?.ok === true && !afterDelete.text.includes(credential.id),
        `status=${delRes.status}`,
      );
    } else {
      check('credential metadata has a masked hint', false, 'credential was not created');
      check('GET /api/credentials lists metadata without secrets', false, 'credential was not created');
      check('DELETE /api/credentials/:id removes the connection', false, 'credential was not created');
    }

    // ------------------------------------------- Variables, versions, retry
    const varRes = await request('/api/variables', { method: 'POST', body: { name: 'QA_BRAND', value: 'Terressamation QA' } });
    check('POST /api/variables creates a variable', varRes.status === 201 && varRes.json?.variable?.name === 'QA_BRAND', `status=${varRes.status}`);
    const varList = await request('/api/variables');
    check('GET /api/variables lists the variable', varList.status === 200 && varList.json?.variables?.some((item) => item.name === 'QA_BRAND'));

    if (workflow?.id) {
      const editRes = await request(`/api/workflows/${encodeURIComponent(workflow.id)}`, { method: 'PUT', body: { description: 'Edited for the version check' } });
      const versionRes = await request(`/api/workflows/${encodeURIComponent(workflow.id)}/versions`);
      const versions = Array.isArray(versionRes.json?.versions) ? versionRes.json.versions : [];
      check('workflow saves create a restorable version', editRes.status === 200 && versionRes.status === 200 && versions.length >= 1, `status=${versionRes.status} versions=${versions.length}`);
    }

    const retryFlow = await request('/api/workflows', { method: 'POST', body: { name: 'QA Retry Flow' } });
    if (retryFlow.json?.workflow?.id) {
      const firstRun = await request(`/api/workflows/${encodeURIComponent(retryFlow.json.workflow.id)}/run`, { method: 'POST', body: { triggerData: { message: 'Retry this' } } });
      const retryRes = await request(`/api/executions/${encodeURIComponent(firstRun.json?.execution?.id ?? 'missing')}/retry`, { method: 'POST' });
      check(
        'POST /api/executions/:id/retry re-runs with saved input',
        retryRes.status === 200 && retryRes.json?.execution?.retriedFrom === firstRun.json?.execution?.id && retryRes.json?.execution?.input?.message === 'Retry this',
        `status=${retryRes.status}`,
      );
    } else {
      check('POST /api/executions/:id/retry re-runs with saved input', false, 'retry workflow was not created');
    }

    // --------------------------------------------------------------- File node
    const fileText = 'Hello from the File node';
    const fileBytes = Buffer.byteLength(fileText, 'utf8');
    const fileFlow = await request('/api/workflows', {
      method: 'POST',
      body: {
        name: 'QA File Node',
        workflow: {
          nodes: [
            { id: 'file-start', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} },
            {
              id: 'file-write',
              type: 'core.file',
              name: 'Write QA file',
              position: { x: 260, y: 0 },
              config: { operation: 'write', path: 'qa/smoke.txt', content: fileText, outputField: 'data' },
            },
            {
              id: 'file-read',
              type: 'core.file',
              name: 'Read QA file',
              position: { x: 520, y: 0 },
              config: { operation: 'read', path: 'qa/smoke.txt', content: '', outputField: 'data' },
            },
            {
              id: 'file-list',
              type: 'core.file',
              name: 'List QA files',
              position: { x: 780, y: 0 },
              config: { operation: 'list', path: 'qa', content: '', outputField: 'data' },
            },
          ],
          edges: [
            { id: 'fe1', source: 'file-start', sourceHandle: 'main', target: 'file-write', targetHandle: 'main' },
            { id: 'fe2', source: 'file-write', sourceHandle: 'main', target: 'file-read', targetHandle: 'main' },
            { id: 'fe3', source: 'file-read', sourceHandle: 'main', target: 'file-list', targetHandle: 'main' },
          ],
        },
      },
    });
    check(
      'POST /api/workflows creates a File node workflow',
      fileFlow.status === 201 && Boolean(fileFlow.json?.workflow?.id),
      `status=${fileFlow.status}`,
    );
    if (fileFlow.json?.workflow?.id) {
      const fileRun = await request(`/api/workflows/${encodeURIComponent(fileFlow.json.workflow.id)}/run`, {
        method: 'POST',
        body: {},
      });
      const fileExecution = fileRun.json?.execution;
      const fileSteps = Array.isArray(fileExecution?.steps) ? fileExecution.steps : [];
      const stepData = (nodeId) => {
        const step = fileSteps.find((entry) => entry.nodeId === nodeId);
        return step?.output?.main?.[0]?.json?.data;
      };
      const written = stepData('file-write');
      const readBack = stepData('file-read');
      const listed = stepData('file-list');
      check(
        'File node write, read, and list succeed through the server API',
        fileRun.status === 200 &&
          fileExecution?.status === 'success' &&
          written?.path === 'qa/smoke.txt' &&
          written?.bytes === fileBytes &&
          readBack === fileText &&
          Array.isArray(listed) &&
          listed.length === 1 &&
          listed[0]?.path === 'qa/smoke.txt' &&
          listed[0]?.size === fileBytes,
        `status=${fileRun.status} exec=${fileExecution?.status} err=${fileExecution?.error ?? fileRun.json?.error ?? ''} read=${String(readBack).slice(0, 60)} list=${JSON.stringify(listed).slice(0, 120)}`,
      );
      const diskPath = path.join(tempDir, 'files', 'qa', 'smoke.txt');
      check(
        'File node stores the file under <dataDir>/files',
        fs.existsSync(diskPath) && fs.readFileSync(diskPath, 'utf8') === fileText,
        `disk=${diskPath}`,
      );
    } else {
      check('File node write, read, and list succeed through the server API', false, 'File workflow was not created');
      check('File node stores the file under <dataDir>/files', false, 'File workflow was not created');
    }

    const escapeFlow = await request('/api/workflows', {
      method: 'POST',
      body: {
        name: 'QA File Escape',
        workflow: {
          nodes: [
            { id: 'esc-start', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} },
            {
              id: 'esc-read',
              type: 'core.file',
              name: 'Read outside folder',
              position: { x: 260, y: 0 },
              config: { operation: 'read', path: '../outside.txt', content: '', outputField: 'data' },
            },
          ],
          edges: [{ id: 'ee1', source: 'esc-start', sourceHandle: 'main', target: 'esc-read', targetHandle: 'main' }],
        },
      },
    });
    if (escapeFlow.json?.workflow?.id) {
      const escapeRun = await request(`/api/workflows/${encodeURIComponent(escapeFlow.json.workflow.id)}/run`, {
        method: 'POST',
        body: {},
      });
      const escapeExecution = escapeRun.json?.execution;
      check(
        'File node rejects paths with .. through the server API',
        escapeExecution?.status === 'error' && /\.\./.test(String(escapeExecution?.error ?? '')),
        `status=${escapeExecution?.status} err=${escapeExecution?.error ?? ''}`,
      );
    } else {
      check('File node rejects paths with .. through the server API', false, 'escape workflow was not created');
    }

    // ------------------------------------------------ API v1, forms, chat
    const noKey = await request('/api/v1/workflows');
    check('GET /api/v1/workflows without a key returns 401', noKey.status === 401, `status=${noKey.status}`);
    const keyRes = await request('/api/api-keys', { method: 'POST', body: { name: 'QA script' } });
    const rawKey = keyRes.json?.key;
    check('POST /api/api-keys returns a trm_ key once', keyRes.status === 201 && typeof rawKey === 'string' && rawKey.startsWith('trm_') && !keyRes.json?.meta?.key, `status=${keyRes.status}`);
    const keysList = await request('/api/api-keys');
    check('GET /api/api-keys never returns the raw key', keysList.status === 200 && !keysList.text.includes(String(rawKey)));
    if (rawKey) {
      const auth = { Authorization: `Bearer ${rawKey}` };
      const v1List = await request('/api/v1/workflows', { headers: auth });
      check('GET /api/v1/workflows accepts a Bearer key', v1List.status === 200 && Array.isArray(v1List.json?.workflows), `status=${v1List.status}`);
      const v1Templates = await request('/api/v1/templates', { headers: auth });
      check('GET /api/v1/templates lists 12 templates', v1Templates.status === 200 && v1Templates.json?.templates?.length === 12, `count=${v1Templates.json?.templates?.length}`);
      const v1Nodes = await request('/api/v1/nodes', { headers: { 'X-API-Key': rawKey } });
      check('GET /api/v1/nodes accepts X-API-Key', v1Nodes.status === 200 && v1Nodes.json?.nodes?.length >= 32, `status=${v1Nodes.status}`);
    } else {
      check('GET /api/v1/workflows accepts a Bearer key', false, 'no key was created');
      check('GET /api/v1/templates lists 12 templates', false, 'no key was created');
      check('GET /api/v1/nodes accepts X-API-Key', false, 'no key was created');
    }

    if (rawKey) {
      const feedback = await request('/api/workflows', { method: 'POST', body: { templateId: 'feedback-intake' } });
      const feedbackId = feedback.json?.workflow?.id;
      check('feedback-intake template is created', feedback.status === 201 && Boolean(feedbackId), `status=${feedback.status}`);
      if (feedbackId) {
        const draftForm = await request('/api/forms/feedback');
        check('draft form returns 404', draftForm.status === 404, `status=${draftForm.status}`);
        await request(`/api/workflows/${encodeURIComponent(feedbackId)}`, { method: 'PUT', body: { active: true } });
        const formPage = await request('/forms/feedback');
        check('GET /forms/feedback serves the SPA page', formPage.status === 200 && /text\/html/i.test(formPage.contentType) && formPage.text.includes('id="root"'), `status=${formPage.status}`);
        const formSchema = await request('/api/forms/feedback');
        check('GET /api/forms/feedback returns the live form', formSchema.status === 200 && formSchema.json?.form?.title === 'Share product feedback', `status=${formSchema.status}`);
        const formPost = await request('/api/forms/feedback', {
          method: 'POST',
          body: { name: 'QA Bot', email: 'qa@example.com', message: 'The export button throws a 500 error and crashes every time I click it.', topic: 'Bug' },
        });
        check('POST /api/forms/feedback accepts a valid reply', formPost.status === 200 && formPost.json?.ok === true && formPost.json?.message === 'Thanks — your feedback is in.', `status=${formPost.status} err=${formPost.json?.error ?? ''}`);
        if (formPost.json?.executionId) {
          const formRun = await request(`/api/executions/${encodeURIComponent(formPost.json.executionId)}`);
          const owner = formRun.json?.execution?.output?.[0]?.json?.owner;
          check('form submission runs the workflow with mode form', formRun.status === 200 && formRun.json?.execution?.mode === 'form' && formRun.json?.execution?.status === 'success' && owner === 'Engineering', `mode=${formRun.json?.execution?.mode} owner=${owner}`);
        } else {
          check('form submission runs the workflow with mode form', false, 'no executionId returned');
        }
      } else {
        check('draft form returns 404', false, 'feedback workflow was not created');
        check('GET /forms/feedback serves the SPA page', false, 'feedback workflow was not created');
        check('GET /api/forms/feedback returns the live form', false, 'feedback workflow was not created');
        check('POST /api/forms/feedback accepts a valid reply', false, 'feedback workflow was not created');
        check('form submission runs the workflow with mode form', false, 'feedback workflow was not created');
      }

      const chat = await request('/api/workflows', { method: 'POST', body: { templateId: 'chat-concierge' } });
      const chatId = chat.json?.workflow?.id;
      check('chat-concierge template is created', chat.status === 201 && Boolean(chatId), `status=${chat.status}`);
      if (chatId) {
        await request(`/api/workflows/${encodeURIComponent(chatId)}`, { method: 'PUT', body: { active: true } });
        const chatPage = await request('/chat/ask-terressamation');
        check('GET /chat/ask-terressamation serves the SPA page', chatPage.status === 200 && /text\/html/i.test(chatPage.contentType) && chatPage.text.includes('id="root"'), `status=${chatPage.status}`);
        const chatConfig = await request('/api/chat/ask-terressamation');
        check('GET /api/chat/ask-terressamation returns chat metadata', chatConfig.status === 200 && chatConfig.json?.chat?.title === 'Ask Terressamation', `status=${chatConfig.status}`);
        const chatPost = await request('/api/chat/ask-terressamation', { method: 'POST', body: { message: 'What can Terressamation do?', sessionId: 'qa-session' } });
        check(
          'POST /api/chat/ask-terressamation returns an AI reply',
          chatPost.status === 200 && chatPost.json?.ok === true && chatPost.json?.sessionId === 'qa-session' && typeof chatPost.json?.reply === 'string' && chatPost.json.reply.length > 10,
          `status=${chatPost.status} reply=${String(chatPost.json?.reply ?? '').slice(0, 80)}`,
        );
      } else {
        check('GET /chat/ask-terressamation serves the SPA page', false, 'chat workflow was not created');
        check('GET /api/chat/ask-terressamation returns chat metadata', false, 'chat workflow was not created');
        check('POST /api/chat/ask-terressamation returns an AI reply', false, 'chat workflow was not created');
      }
    }

    // ---------------------------------------------------------------- Not-found
    const missingRun = await request('/api/workflows/wf_missing_qa/run', { method: 'POST', body: {} });
    check('running an unknown workflow returns 404', missingRun.status === 404 && typeof missingRun.json?.error === 'string', `status=${missingRun.status}`);
    const unknownHook = await request('/api/webhooks/qa-no-such-hook', { method: 'POST', body: {} });
    check('unknown webhook path returns 404', unknownHook.status === 404 && typeof unknownHook.json?.error === 'string', `status=${unknownHook.status}`);
    const badJson = await fetch(`${base}/api/workflows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${STUDIO_KEY}` },
      body: '{not-json',
      signal: AbortSignal.timeout(5_000),
    });
    check('invalid JSON body returns 400 with an error', badJson.status === 400 && typeof (await badJson.json().catch(() => ({}))).error === 'string', `status=${badJson.status}`);
  } finally {
    await stopServer();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
}

let handledSignal = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (handledSignal) return;
    handledSignal = true;
    void stopServer().finally(() => {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
      process.exit(130);
    });
  });
}

try {
  await main();
} catch (error) {
  check('smoke test completed without an unexpected error', false, error instanceof Error ? error.message.split('\n')[0] : String(error));
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('\n')) {
    console.error(message.split('\n').slice(1).join('\n'));
  }
  if (failed > 0 && !serverLogs.stderr && !serverLogs.stdout) {
    console.error('No server output captured.');
  }
}

const durationMs = Date.now() - startedAt;
const result = { ok: failed === 0, checks, failed, total: checks.length, durationMs, port, finishedAt: new Date().toISOString() };
if (process.env.SMOKE_RESULT_PATH) {
  try {
    fs.mkdirSync(path.dirname(process.env.SMOKE_RESULT_PATH), { recursive: true });
    fs.writeFileSync(process.env.SMOKE_RESULT_PATH, JSON.stringify(result, null, 2));
  } catch {
    /* result file is optional */
  }
}
console.log(`SMOKE ${failed === 0 ? 'PASS' : 'FAIL'} — ${checks.length - failed}/${checks.length} checks in ${durationMs} ms`);
process.exit(failed === 0 ? 0 : 1);
