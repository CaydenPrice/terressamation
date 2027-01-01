#!/usr/bin/env node
/**
 * Browser edition smoke test.
 * Runs all 12 utility nodes through the browser edition API layer
 * (BrowserBackend with in-memory storage). No server and no network are used.
 * The File node is server-only, so the browser edition must return a clear error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { getNodeType } from '../shared/catalog';
import { exportN8nJson, exportTerressamationJson } from '../src/lib/n8n';
import type { Execution, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logsDir = path.join(root, '.logs');
const backend = new BrowserBackend(memoryStorage());
const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
let failed = 0;

function check(name: string, ok: boolean, detail = ''): void {
  const pass = Boolean(ok);
  checks.push({ name, ok: pass, detail: pass ? '' : String(detail).slice(0, 400) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail ? `  — ${detail}` : ''}`);
  if (!pass) failed += 1;
}

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 240, y: 80 },
    config: { ...(structuredClone(def.defaults) as Record<string, unknown>), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return {
    id: `e${sequence}`,
    source: source.id,
    target: target.id,
    sourceHandle: 'main',
    targetHandle: 'main',
  };
}

async function runFlow(
  label: string,
  nodes: WorkflowNode[],
  triggerData: Record<string, unknown> = {},
): Promise<{ workflow: Workflow; execution: Execution }> {
  const trigger = makeNode('trigger.manual', 'Start');
  const all = [trigger, ...nodes];
  const edges: WorkflowEdge[] = [];
  let previous = trigger;
  for (const node of nodes) {
    edges.push(link(previous, node));
    previous = node;
  }
  const created = (await backend.request('POST', '/api/workflows', {
    name: `Smoke: ${label}`,
    workflow: { nodes: all, edges },
  })) as { workflow: Workflow };
  const run = (await backend.request(
    'POST',
    `/api/workflows/${encodeURIComponent(created.workflow.id)}/run`,
    { triggerData },
  )) as { execution: Execution };
  return { workflow: created.workflow, execution: run.execution };
}

function lastJson(execution: Execution): Record<string, unknown> {
  const last = execution.steps[execution.steps.length - 1];
  return last?.output?.main?.[0]?.json ?? {};
}

function failDetail(execution: Execution): string {
  return `status=${execution.status} error=${execution.error ?? ''}`;
}

async function main(): Promise<void> {
  // core.base64
  const b64encode = await runFlow(
    'base64 encode',
    [makeNode('core.base64', 'Encode', { operation: 'encode', value: '{{ $json.text }}' })],
    { text: 'hello browser' },
  );
  const expectedB64 = Buffer.from('hello browser', 'utf8').toString('base64');
  check(
    'core.base64 encodes text',
    b64encode.execution.status === 'success' && lastJson(b64encode.execution).data === expectedB64,
    `${failDetail(b64encode.execution)} data=${String(lastJson(b64encode.execution).data)}`,
  );
  const b64decode = await runFlow(
    'base64 decode',
    [makeNode('core.base64', 'Decode', { operation: 'decode', value: '{{ $json.text }}' })],
    { text: expectedB64 },
  );
  check(
    'core.base64 decodes text',
    b64decode.execution.status === 'success' && lastJson(b64decode.execution).data === 'hello browser',
    `${failDetail(b64decode.execution)} data=${String(lastJson(b64decode.execution).data)}`,
  );

  // core.jwt: sign then verify in one flow
  const jwtSecret = 'smoke-browser-jwt-secret';
  const jwtSign = makeNode('core.jwt', 'Sign', {
    operation: 'sign',
    payload: '{"sub":"{{ $json.id }}"}',
    secret: jwtSecret,
    expiresInSeconds: 60,
  });
  const jwtVerify = makeNode('core.jwt', 'Verify', {
    operation: 'verify',
    secret: jwtSecret,
    token: '{{ $json.data }}',
  });
  const jwtFlow = await runFlow('jwt', [jwtSign, jwtVerify], { id: 'smoke-user' });
  const verified = lastJson(jwtFlow.execution).data as
    | { valid?: boolean; payload?: { sub?: string } }
    | undefined;
  check(
    'core.jwt signs and verifies a token',
    jwtFlow.execution.status === 'success' &&
      verified?.valid === true &&
      verified?.payload?.sub === 'smoke-user',
    `${failDetail(jwtFlow.execution)} output=${JSON.stringify(verified).slice(0, 160)}`,
  );
  const jwtExport = exportTerressamationJson(jwtFlow.workflow);
  const jwtN8n = exportN8nJson(jwtFlow.workflow);
  const jwtExportNodes = (
    JSON.parse(jwtExport) as { workflow: { nodes: { config?: Record<string, unknown> }[] } }
  ).workflow.nodes;
  check(
    'JWT secret is scrubbed from browser edition exports',
    !jwtExport.includes(jwtSecret) &&
      !jwtN8n.includes(jwtSecret) &&
      !jwtExportNodes.some((node) => node.config && 'secret' in node.config),
    'secret appeared in an export',
  );

  // core.url
  const urlFlow = await runFlow('url', [
    makeNode('core.url', 'Build URL', {
      operation: 'build',
      value: 'https://example.com/search?x=1',
      query: '{"q":"hello world","empty":"","page":2}',
    }),
  ]);
  check(
    'core.url builds a URL and skips empty query values',
    urlFlow.execution.status === 'success' &&
      lastJson(urlFlow.execution).data ===
        'https://example.com/search?x=1&q=hello+world&page=2',
    `${failDetail(urlFlow.execution)} data=${String(lastJson(urlFlow.execution).data)}`,
  );
  const urlParse = await runFlow('url parse', [
    makeNode('core.url', 'Parse URL', {
      operation: 'parse',
      value: 'https://example.com:8443/a/b?x=1',
    }),
  ]);
  const parsed = lastJson(urlParse.execution).data as
    | { host?: string; pathname?: string; query?: Record<string, string> }
    | undefined;
  check(
    'core.url parses URL parts',
    urlParse.execution.status === 'success' &&
      parsed?.host === 'example.com:8443' &&
      parsed?.pathname === '/a/b' &&
      parsed?.query?.x === '1',
    failDetail(urlParse.execution),
  );

  // core.text
  const textFlow = await runFlow(
    'text',
    [makeNode('core.text', 'Uppercase', { operation: 'upper', value: '{{ $json.name }}' })],
    { name: 'ada' },
  );
  check(
    'core.text uppercases text',
    textFlow.execution.status === 'success' && lastJson(textFlow.execution).data === 'ADA',
    failDetail(textFlow.execution),
  );

  // core.regex
  const regexFlow = await runFlow(
    'regex',
    [
      makeNode('core.regex', 'Extract numbers', {
        operation: 'extract',
        value: '{{ $json.text }}',
        pattern: '\\d+',
        flags: 'g',
      }),
    ],
    { text: 'a1 b22' },
  );
  check(
    'core.regex extracts matches',
    regexFlow.execution.status === 'success' &&
      JSON.stringify(lastJson(regexFlow.execution).data) === JSON.stringify(['1', '22']),
    failDetail(regexFlow.execution),
  );

  // core.number
  const numberFlow = await runFlow(
    'number',
    [makeNode('core.number', 'Sum', { operation: 'sum', value: '{{ $json.values }}' })],
    { values: [1, 2, 3] },
  );
  check(
    'core.number sums a list',
    numberFlow.execution.status === 'success' && lastJson(numberFlow.execution).data === 6,
    failDetail(numberFlow.execution),
  );

  // core.list
  const listFlow = await runFlow(
    'list',
    [makeNode('core.list', 'Chunk', { operation: 'chunk', value: '{{ $json.items }}', size: 2 })],
    { items: ['a', 'b', 'c'] },
  );
  check(
    'core.list chunks a list',
    listFlow.execution.status === 'success' &&
      JSON.stringify(lastJson(listFlow.execution).data) ===
        JSON.stringify([['a', 'b'], ['c']]),
    failDetail(listFlow.execution),
  );

  // core.htmlTable
  const htmlTableFlow = await runFlow('htmlTable', [makeNode('core.htmlTable', 'Extract table')]);
  const tableRow = lastJson(htmlTableFlow.execution);
  check(
    'core.htmlTable extracts table rows',
    htmlTableFlow.execution.status === 'success' &&
      tableRow.Name === 'Ada' &&
      tableRow.Email === 'ada@example.com',
    `${failDetail(htmlTableFlow.execution)} row=${JSON.stringify(tableRow)}`,
  );

  // core.textTable
  const textTableFlow = await runFlow('textTable', [makeNode('core.textTable', 'Parse CSV')]);
  const csvRow = lastJson(textTableFlow.execution);
  check(
    'core.textTable parses delimited text',
    textTableFlow.execution.status === 'success' &&
      csvRow.name === 'Ada' &&
      csvRow.email === 'ada@example.com',
    `${failDetail(textTableFlow.execution)} row=${JSON.stringify(csvRow)}`,
  );

  // core.gzip: compress then decompress in one flow
  const gzipFlow = await runFlow(
    'gzip',
    [
      makeNode('core.gzip', 'Compress', { operation: 'gzip', value: '{{ $json.text }}' }),
      makeNode('core.gzip', 'Decompress', { operation: 'gunzip', value: '{{ $json.data }}' }),
    ],
    { text: 'pack me' },
  );
  check(
    'core.gzip compresses and decompresses text',
    gzipFlow.execution.status === 'success' && lastJson(gzipFlow.execution).data === 'pack me',
    failDetail(gzipFlow.execution),
  );

  // core.rss
  const feed =
    '<rss><channel><title>Smoke Feed</title><item><title>First</title><link>https://example.com/1</link><description>Hello</description></item></channel></rss>';
  const rssFlow = await runFlow('rss', [makeNode('core.rss', 'Parse feed')], { body: feed });
  const rssItem = lastJson(rssFlow.execution);
  check(
    'core.rss parses feed entries',
    rssFlow.execution.status === 'success' &&
      rssItem.title === 'First' &&
      rssItem.feedTitle === 'Smoke Feed' &&
      rssItem.feedFormat === 'rss',
    `${failDetail(rssFlow.execution)} item=${JSON.stringify(rssItem)}`,
  );

  // core.file: server-only in the browser edition
  const fileFlow = await runFlow('file', [
    makeNode('core.file', 'Read file', { operation: 'read', path: 'notes/smoke.txt' }),
  ]);
  check(
    'core.file returns a clear server-only error in the browser edition',
    fileFlow.execution.status === 'error' &&
      /server edition/i.test(String(fileFlow.execution.error ?? '')),
    failDetail(fileFlow.execution),
  );

  const total = checks.length;
  const result = { ok: failed === 0, checks, failed, total, finishedAt: new Date().toISOString() };
  fs.mkdirSync(logsDir, { recursive: true });
  fs.writeFileSync(path.join(logsDir, 'smoke-browser.json'), JSON.stringify(result, null, 2));
  console.log(`BROWSER SMOKE ${failed === 0 ? 'PASS' : 'FAIL'} — ${total - failed}/${total} checks`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  check(
    'browser smoke completed without an unexpected error',
    false,
    error instanceof Error ? error.message : String(error),
  );
  console.log(`BROWSER SMOKE FAIL — ${checks.length - failed}/${checks.length} checks`);
  process.exit(1);
});
