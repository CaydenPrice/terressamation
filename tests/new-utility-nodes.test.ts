import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { getNodeDoc } from '../shared/node-docs';
import { encodeBase64, decodeBase64, encodeBase64Json, decodeBase64Json } from '../shared/encoding';
import { signJwt, verifyJwt } from '../shared/jwt';
import { buildQueryString, buildUrl, parseUrlParts } from '../shared/url-tools';
import { transformText } from '../shared/text-tools';
import { regexExtractAll, regexMatch, regexReplace, regexTest } from '../shared/regex-tools';
import { computeNumbers } from '../shared/number-tools';
import { applyListOperation } from '../shared/list-tools';
import { htmlTableToItems } from '../shared/html-table';
import { itemsToText, textToItems } from '../shared/text-table';
import { parseFeed } from '../shared/feed';
import { gzipText, gunzipText } from '../shared/compress';
import { runWorkflow } from '../server/engine';
import { setDataDir } from '../server/file-node';
import { lintWorkflow } from '../shared/lint';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[] = []): Workflow {
  return {
    id: 'wf_utility',
    name: 'Utility nodes test',
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

describe('utility node helpers', () => {
  it('base64 helpers round-trip text and JSON and reject bad input', () => {
    expect(encodeBase64('Hello world')).toBe('SGVsbG8gd29ybGQ=');
    expect(decodeBase64('SGVsbG8gd29ybGQ=')).toBe('Hello world');
    expect(decodeBase64(encodeBase64('café ☕', true), true)).toBe('café ☕');
    expect(encodeBase64Json({ a: 1 }, true)).not.toContain('=');
    expect(decodeBase64Json(encodeBase64Json({ a: 1 }))).toEqual({ a: 1 });
    expect(() => decodeBase64('***')).toThrow();
    expect(() => decodeBase64('a')).toThrow();
    expect(() => decodeBase64Json(encodeBase64('not json'))).toThrow();
  });

  it('jwt sign and verify work with expiry and tamper checks', async () => {
    const token = await signJwt({ sub: 'user-1' }, 'secret', { expiresInSeconds: 60, nowSeconds: 1000 });
    expect(token.split('.')).toHaveLength(3);
    const good = await verifyJwt(token, 'secret', 1030);
    expect(good.valid).toBe(true);
    expect(good.payload.sub).toBe('user-1');
    expect(await verifyJwt(token, 'wrong', 1030)).toMatchObject({ valid: false, reason: 'Signature does not match.' });
    expect(await verifyJwt(token, 'secret', 2000)).toMatchObject({ valid: false, expired: true });
    expect(await verifyJwt('a.b', 'secret', 1030)).toMatchObject({ valid: false });
  });

  it('url helpers parse and build', () => {
    const parsed = parseUrlParts('https://example.com:8443/a/b?x=1&y=two&x=3');
    expect(parsed.host).toBe('example.com:8443');
    expect(parsed.pathname).toBe('/a/b');
    expect(parsed.query).toEqual({ x: '1,3', y: 'two' });
    expect(buildUrl('https://example.com/search', { q: 'hello world', page: 2 })).toBe('https://example.com/search?q=hello+world&page=2');
  });

  it('url build skips empty values and accepts name or key rows', () => {
    expect(
      buildUrl('https://example.com/search?old=1', { q: '', x: '1', y: ['a', 'b'], z: null, e: [] }),
    ).toBe('https://example.com/search?old=1&x=1&y=a&y=b');
    expect(
      buildUrl('https://example.com/search', [
        { name: 'q', value: 'a b' },
        { key: 'k', value: 'v' },
        { name: 'skip', value: '' },
      ]),
    ).toBe('https://example.com/search?q=a+b&k=v');
    expect(buildQueryString({ a: '', b: 0, c: false })).toBe('b=0&c=false');
    expect(() => buildUrl('https://example.com', 'not-a-query')).toThrow(/JSON object or a list/);
    expect(() => buildUrl('https://example.com', 5)).toThrow(/JSON object or a list/);
  });

  it('text, regex, number, list, table, feed, and gzip helpers work', async () => {
    expect(transformText('upper', 'abc')).toBe('ABC');
    expect(transformText('replace', 'aBc', { find: 'b', replace: 'x', caseSensitive: false })).toBe('axc');
    expect(transformText('split', 'a, b, c', { separator: ',' })).toBe('a\nb\nc');
    expect(transformText('join', 'a\nb', { separator: '-' })).toBe('a-b');
    expect(transformText('count', 'banana', { find: 'an' })).toBe('2');

    expect(regexTest('abc123', '\\d+')).toBe(true);
    expect(regexMatch('abc123', '\\d+')).toBe('123');
    expect(regexExtractAll('a1 b22 c333', '\\d+')).toEqual(['1', '22', '333']);
    expect(regexReplace('a1 b2', '\\d', 'x')).toBe('ax bx');

    expect(computeNumbers('sum', [1, 2, 3])).toBe(6);
    expect(computeNumbers('avg', '1\n2\n3')).toBe(2);
    expect(computeNumbers('round', 3.14159, { decimals: 2 })).toBe(3.14);
    expect(computeNumbers('format', 2, { decimals: 2 })).toBe('2.00');

    expect(applyListOperation('first', ['a', 'b'])).toBe('a');
    expect(applyListOperation('chunk', ['a', 'b', 'c'], { size: 2 })).toEqual([['a', 'b'], ['c']]);
    expect(applyListOperation('unique', [1, 2, 1, 2])).toEqual([1, 2]);
    expect(applyListOperation('join', ['a', 'b'], { separator: '|' })).toBe('a|b');

    const html = '<table><tr><th>Name</th><th>Age</th></tr><tr><td>Ada</td><td>36</td></tr></table>';
    expect(htmlTableToItems(html)).toEqual([{ Name: 'Ada', Age: '36' }]);
    expect(textToItems('name,email\nAda,ada@example.com', { delimiter: ',' })).toEqual([{ name: 'Ada', email: 'ada@example.com' }]);
    expect(itemsToText([{ name: 'Ada', note: 'a,b' }], { delimiter: ',' })).toBe('name,note\nAda,"a,b"');

    const rss = '<rss><channel><title>News</title><item><title>First</title><link>https://example.com/1</link><description>Hello</description></item></channel></rss>';
    expect(parseFeed(rss).items[0]).toMatchObject({ title: 'First', link: 'https://example.com/1', summary: 'Hello' });
    const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom News</title><entry><title>Entry</title><link href="https://example.com/e"/></entry></feed>';
    expect(parseFeed(atom)).toMatchObject({ format: 'atom', title: 'Atom News' });
    expect(() => parseFeed('<!DOCTYPE x>')).toThrow();

    if (typeof CompressionStream !== 'undefined') {
      const zipped = await gzipText('hello gzip');
      expect(await gunzipText(zipped)).toBe('hello gzip');
    }
  });
});

describe('utility nodes run in the engine', () => {
  const runNodes = async (node: WorkflowNode, triggerData: Record<string, unknown> = {}, dataDir?: string): Promise<Item[]> => {
    const trigger = makeNode('trigger.manual', 'Start');
    const workflow = makeWorkflow([trigger, node], [link(trigger, node)]);
    if (dataDir) setDataDir(dataDir);
    const execution = await runWorkflow(workflow, { mode: 'manual', triggerData, dataDir });
    if (execution.status !== 'success') throw new Error(execution.error ?? 'run failed');
    return execution.steps[execution.steps.length - 1]?.output?.main ?? [];
  };

  it('base64 encodes and decodes through a workflow', async () => {
    const encode = makeNode('core.base64', 'Encode', { operation: 'encode', value: '{{ $json.text }}' });
    const first = await runNodes(encode, { text: 'hello' });
    expect(first[0].json.data).toBe('aGVsbG8=');
    const decode = makeNode('core.base64', 'Decode', { operation: 'decode', value: '{{ $json.data }}' });
    const second = await runNodes(decode, { data: first[0].json.data });
    expect(second[0].json.data).toBe('hello');
  });

  it('jwt signs then verifies through a workflow', async () => {
    const sign = makeNode('core.jwt', 'Sign', { operation: 'sign', payload: '{"sub":"{{ $json.id }}"}', secret: 's3cret', expiresInSeconds: 3600 });
    const signed = await runNodes(sign, { id: 'u1' });
    expect(typeof signed[0].json.data).toBe('string');
    const verify = makeNode('core.jwt', 'Verify', { operation: 'verify', secret: 's3cret', token: '{{ $json.data }}' });
    const checked = await runNodes(verify, { data: signed[0].json.data });
    expect(checked[0].json.data).toMatchObject({ valid: true });
  });

  it('url, text, regex, number, list, and table nodes run', async () => {
    const url = makeNode('core.url', 'Build URL', { operation: 'build', value: 'https://example.com/x', query: '{"a":"1"}' });
    expect((await runNodes(url))[0].json.data).toBe('https://example.com/x?a=1');

    const text = makeNode('core.text', 'Upper', { operation: 'upper', value: '{{ $json.name }}' });
    expect((await runNodes(text, { name: 'ada' }))[0].json.data).toBe('ADA');

    const re = makeNode('core.regex', 'Extract', { operation: 'extract', value: '{{ $json.text }}', pattern: '\\d+', flags: 'g' });
    expect((await runNodes(re, { text: 'a1 b22' }))[0].json.data).toEqual(['1', '22']);

    const num = makeNode('core.number', 'Sum', { operation: 'sum', value: '{{ $json.values }}' });
    expect((await runNodes(num, { values: [1, 2, 3] }))[0].json.data).toBe(6);

    const list = makeNode('core.list', 'Chunk', { operation: 'chunk', value: '{{ $json.items }}', size: 2 });
    expect((await runNodes(list, { items: ['a', 'b', 'c'] }))[0].json.data).toEqual([['a', 'b'], ['c']]);

    const table = makeNode('core.htmlTable', 'Rows', { value: '<table><tr><th>A</th></tr><tr><td>1</td></tr></table>' });
    expect((await runNodes(table))[0].json).toEqual({ A: '1' });

    const csv = makeNode('core.textTable', 'CSV', { operation: 'parse', value: 'a,b\n1,2' });
    expect((await runNodes(csv))[0].json).toEqual({ a: '1', b: '2' });
  });

  it('url build in the engine skips empty query values and rejects invalid query input', async () => {
    const url = makeNode('core.url', 'Build URL', {
      operation: 'build',
      value: 'https://example.com/search?x=1',
      query: '{"q":"hello world","empty":"","tags":["a","b"],"page":2}',
    });
    expect((await runNodes(url))[0].json.data).toBe(
      'https://example.com/search?x=1&q=hello+world&tags=a&tags=b&page=2',
    );

    const rows = makeNode('core.url', 'Build URL rows', {
      operation: 'build',
      value: 'https://example.com/search',
      query: '[{"name":"q","value":"a b"},{"key":"k","value":"v"},{"name":"skip","value":""}]',
    });
    expect((await runNodes(rows))[0].json.data).toBe('https://example.com/search?q=a+b&k=v');

    const bad = makeNode('core.url', 'Bad query', {
      operation: 'build',
      value: 'https://example.com',
      query: '"not-an-object"',
    });
    await expect(runNodes(bad)).rejects.toThrow(/Query parameters must be a JSON object or a list/);
  });

  it('rss and gzip nodes run in the engine', async () => {
    const rss = makeNode('core.rss', 'RSS', { value: '<rss><channel><title>Feed</title><item><title>One</title><link>https://example.com/1</link></item></channel></rss>' });
    const feed = await runNodes(rss);
    expect(feed[0].json).toMatchObject({ title: 'One', feedTitle: 'Feed', feedFormat: 'rss' });

    if (typeof CompressionStream !== 'undefined') {
      const gzip = makeNode('core.gzip', 'Gzip', { operation: 'gzip', value: '{{ $json.text }}' });
      const zipped = await runNodes(gzip, { text: 'wrap me' });
      const gunzip = makeNode('core.gzip', 'Gunzip', { operation: 'gunzip', value: '{{ $json.data }}' });
      const unzipped = await runNodes(gunzip, { data: zipped[0].json.data });
      expect(unzipped[0].json.data).toBe('wrap me');
    }
  });

  it('file node works in the server test runtime and rejects traversal', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'terr-file-node-'));
    const write = makeNode('core.file', 'Write', { operation: 'write', path: 'notes/test.txt', content: '{{ $json.text }}' });
    const written = await runNodes(write, { text: 'stored' }, dataDir);
    expect(written[0].json.data).toEqual({ path: 'notes/test.txt', bytes: 6 });
    const read = makeNode('core.file', 'Read', { operation: 'read', path: 'notes/test.txt' });
    expect((await runNodes(read, {}, dataDir))[0].json.data).toBe('stored');
    const list = makeNode('core.file', 'List', { operation: 'list', path: '' });
    expect((await runNodes(list, {}, dataDir))[0].json.data).toEqual([{ path: 'notes/test.txt', size: 6 }]);

    const bad = makeNode('core.file', 'Bad', { operation: 'read', path: '../secret.txt' });
    await expect(runNodes(bad, {}, dataDir)).rejects.toThrow(/\.\./);
    const absolute = makeNode('core.file', 'Absolute', { operation: 'read', path: '/etc/passwd' });
    await expect(runNodes(absolute, {}, dataDir)).rejects.toThrow(/leading/);
    const drive = makeNode('core.file', 'Drive', { operation: 'read', path: 'C:\\Windows\\win.ini' });
    await expect(runNodes(drive, {}, dataDir)).rejects.toThrow(/drive letter/);
    const unc = makeNode('core.file', 'UNC', { operation: 'read', path: '\\\\server\\share\\file.txt' });
    await expect(runNodes(unc, {}, dataDir)).rejects.toThrow(/leading/);
  });

  it('catalog and node docs cover every new node', () => {
    for (const type of ['core.base64', 'core.jwt', 'core.url', 'core.text', 'core.regex', 'core.number', 'core.list', 'core.htmlTable', 'core.textTable', 'core.file', 'core.gzip', 'core.rss']) {
      expect(getNodeType(type), type).toBeTruthy();
      expect(getNodeDoc(type), type).toBeTruthy();
    }
  });

  it('jwt secret field is masked and does not raise a lint warning', () => {
    expect(getNodeType('core.jwt')?.fields.find((field) => field.key === 'secret')?.secret).toBe(true);
    const trigger = makeNode('trigger.manual', 'Start');
    const jwt = makeNode('core.jwt', 'Sign', { secret: 'plain-jwt-secret-value-123' });
    const issues = lintWorkflow(makeWorkflow([trigger, jwt], [link(trigger, jwt)]));
    expect(issues.filter((issue) => issue.code === 'possible-secret')).toEqual([]);
  });
});
