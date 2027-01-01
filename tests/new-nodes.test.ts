import { describe, expect, it } from 'vitest';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType, NODE_TYPES, describeNode } from '../shared/catalog';
import { getNodeDoc } from '../shared/node-docs';
import { htmlToMarkdown, markdownToHtml, sanitizeLinkUrl } from '../shared/markdown';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
    ...extra,
  };
}

function link(source: WorkflowNode, target: WorkflowNode, sourceHandle = 'main', targetHandle = 'main'): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle, targetHandle };
}

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  settings: Workflow['settings'] = {},
): Workflow {
  return {
    id: 'wf_test',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

function firstJson(items: Item[]): Record<string, unknown> {
  expect(items.length).toBeGreaterThan(0);
  return items[0].json;
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

describe('new node catalog entries', () => {
  it('registers the three nodes with defaults, docs, and descriptions', () => {
    const types = NODE_TYPES.map((def) => def.type);
    expect(types).toEqual(expect.arrayContaining(['core.graphql', 'core.markdown', 'core.stopError']));
    expect(getNodeType('core.stopError')?.outputs.length).toBe(1);
    expect(getNodeType('core.stopError')?.defaults.message).toBeTruthy();
    expect(getNodeType('core.graphql')?.fields.find((field) => field.key === 'url')?.required).toBe(true);
    expect(getNodeType('core.graphql')?.fields.find((field) => field.key === 'query')?.required).toBe(true);
    expect(getNodeType('core.markdown')?.defaults.mode).toBe('markdownToHtml');
    for (const type of ['core.graphql', 'core.markdown', 'core.stopError']) {
      expect(getNodeDoc(type), `docs for ${type}`).toBeTruthy();
    }
    expect(describeNode(makeNode('core.stopError', 'Stop', { message: 'Nope' }))).toBe('Nope');
    expect(describeNode(makeNode('core.markdown', 'MD', { mode: 'htmlToMarkdown' }))).toBe('HTML → Markdown');
    expect(describeNode(makeNode('core.graphql', 'GQL', { url: 'https://api.example.com/graphql' }))).toContain('POST');
  });
});

describe('Stop and Error node', () => {
  it('stops the workflow with a literal message and skips later steps', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"orderId":"A-17"}' });
    const stop = makeNode('core.stopError', 'Reject order', { message: 'Order {{ $json.orderId }} was rejected.' });
    const after = makeNode('core.set', 'After', { fields: [{ name: 'ran', value: true }] });
    const execution = await runWorkflow(
      makeWorkflow('Stop flow', [trigger, stop, after], [link(trigger, stop), link(stop, after)]),
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toBe('Reject order: Order A-17 was rejected.');
    expect(execution.steps.map((step) => step.status)).toEqual(['success', 'error']);
    expect(execution.steps[1].error).toBe('Order A-17 was rejected.');
    expect(execution.output).toEqual([]);
  });

  it('uses a default message when the configured message is blank', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"x":1}' });
    const stop = makeNode('core.stopError', 'Stop', { message: '   ' });
    const execution = await runWorkflow(makeWorkflow('Blank stop', [trigger, stop], [link(trigger, stop)]));
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Workflow stopped by Stop and Error node\./);
  });

  it('works with continue error handling by passing an error field on', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"x":1}' });
    const stop = makeNode('core.stopError', 'Stop', { message: 'Soft failure' });
    const after = makeNode('core.set', 'After', { fields: [{ name: 'seen', value: '{{ $json.error }}' }] });
    const execution = await runWorkflow(
      makeWorkflow('Continue flow', [trigger, stop, after], [link(trigger, stop), link(stop, after)], {
        errorMode: 'continue',
      }),
    );
    expect(execution.status).toBe('success');
    expect(execution.steps.map((step) => step.status)).toEqual(['success', 'error', 'success']);
    expect(firstJson(execution.output)).toMatchObject({ x: 1, error: 'Soft failure', seen: 'Soft failure' });
  });
});

describe('GraphQL Request node', () => {
  it('posts the rendered query and variables and returns data, errors, and status', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return jsonResponse({ data: { item: { id: 7, name: 'Widget' } }, errors: [] });
    }) as typeof fetch;

    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"id":7}' });
    const graphql = makeNode('core.graphql', 'Fetch item', {
      url: 'https://api.example.com/graphql',
      query: 'query Item($id: ID!) { item(id: $id) { id name } }',
      variables: '{ "id": "{{ $json.id }}" }',
      headers: [{ name: 'X-Trace', value: 'run-{{ $json.id }}' }],
    });
    const execution = await runWorkflow(
      makeWorkflow('GraphQL flow', [trigger, graphql], [link(trigger, graphql)]),
      { fetchImpl },
    );
    expect(execution.status).toBe('success');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.example.com/graphql');
    expect(calls[0].init.method).toBe('POST');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-Trace']).toBe('run-7');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toEqual({
      query: 'query Item($id: ID!) { item(id: $id) { id name } }',
      variables: { id: '7' },
    });
    expect(firstJson(execution.output)).toEqual({
      data: { item: { id: 7, name: 'Widget' } },
      errors: [],
      _http: { statusCode: 200 },
    });
  });

  it('merges saved header credentials while letting node headers win', async () => {
    let seenHeaders: Record<string, string> = {};
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      seenHeaders = init?.headers as Record<string, string>;
      return jsonResponse({ data: { ok: true } });
    }) as typeof fetch;
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const graphql = makeNode('core.graphql', 'GQL', {
      url: 'https://api.example.com/graphql',
      query: '{ ok }',
      headers: [{ name: 'Authorization', value: 'Bearer node-wins' }],
      credentialId: 'cred_1',
    });
    const execution = await runWorkflow(
      makeWorkflow('GQL auth', [trigger, graphql], [link(trigger, graphql)]),
      {
        fetchImpl,
        credentials: {
          cred_1: {
            id: 'cred_1',
            name: 'Headers',
            type: 'http',
            data: { headers: { Authorization: 'Bearer saved', 'X-Team': 'ops' } },
          },
        },
      },
    );
    expect(execution.status).toBe('success');
    expect(seenHeaders.Authorization).toBe('Bearer node-wins');
    expect(seenHeaders['X-Team']).toBe('ops');
  });

  it('keeps GraphQL errors from a 200 response and adds a log note', async () => {
    const fetchImpl = (async () =>
      jsonResponse({ data: { item: null }, errors: [{ message: 'Item not found' }] })) as typeof fetch;
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const graphql = makeNode('core.graphql', 'GQL', {
      url: 'https://api.example.com/graphql',
      query: '{ item { id } }',
    });
    const execution = await runWorkflow(
      makeWorkflow('GQL errors', [trigger, graphql], [link(trigger, graphql)]),
      { fetchImpl },
    );
    expect(execution.status).toBe('success');
    expect(firstJson(execution.output)).toMatchObject({
      data: { item: null },
      errors: [{ message: 'Item not found' }],
    });
    expect(execution.steps[1].logs?.join('\n')).toMatch(/GraphQL returned 1 error: Item not found/);
  });

  it('rejects bad variables, non-http endpoints, HTTP failures, and blocked private targets', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const badVariables = makeNode('core.graphql', 'Bad vars', {
      url: 'https://api.example.com/graphql',
      query: '{ ok }',
      variables: '{bad',
    });
    let execution = await runWorkflow(
      makeWorkflow('Bad vars', [trigger, badVariables], [link(trigger, badVariables)]),
      { fetchImpl: (async () => jsonResponse({ data: {} })) as typeof fetch },
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/GraphQL variables are not valid JSON/);

    const badScheme = makeNode('core.graphql', 'Bad scheme', {
      url: 'ftp://api.example.com/graphql',
      query: '{ ok }',
    });
    execution = await runWorkflow(
      makeWorkflow('Bad scheme', [trigger, badScheme], [link(trigger, badScheme)]),
      { fetchImpl: (async () => jsonResponse({ data: {} })) as typeof fetch },
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/GraphQL endpoint must start with http:\/\/ or https:\/\//);

    const missingQuery = makeNode('core.graphql', 'No query', { url: 'https://api.example.com/graphql', query: '   ' });
    execution = await runWorkflow(
      makeWorkflow('No query', [trigger, missingQuery], [link(trigger, missingQuery)]),
      { fetchImpl: (async () => jsonResponse({ data: {} })) as typeof fetch },
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/GraphQL Request needs a query/);

    const httpFail = makeNode('core.graphql', 'Fail', {
      url: 'https://api.example.com/graphql',
      query: '{ ok }',
    });
    execution = await runWorkflow(
      makeWorkflow('HTTP fail', [trigger, httpFail], [link(trigger, httpFail)]),
      { fetchImpl: (async () => jsonResponse({ errors: [{ message: 'Unauthorized' }] }, 401, 'Unauthorized')) as typeof fetch },
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/GraphQL request failed \(HTTP 401\): Unauthorized/);

    const privateTarget = makeNode('core.graphql', 'Private', {
      url: 'http://127.0.0.1/graphql',
      query: '{ ok }',
    });
    const called = { value: false };
    execution = await runWorkflow(
      makeWorkflow('Private target', [trigger, privateTarget], [link(trigger, privateTarget)]),
      {
        fetchImpl: (async () => {
          called.value = true;
          return jsonResponse({ data: {} });
        }) as typeof fetch,
      },
    );
    expect(execution.status).toBe('error');
    expect(called.value).toBe(false);
    expect(execution.error).toMatch(/blocked|private|loopback/i);
  });
});

describe('Markdown node and converters', () => {
  it('converts Markdown to HTML and keeps incoming fields', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada","id":3}' });
    const markdown = makeNode('core.markdown', 'Format', {
      mode: 'markdownToHtml',
      text: '# Hello {{ $json.name }}\n\nThis is **bold**, *soft*, and a [link](https://example.com/a?b=1&c=2).',
      outputField: 'html',
    });
    const execution = await runWorkflow(
      makeWorkflow('Markdown flow', [trigger, markdown], [link(trigger, markdown)]),
      { fetchImpl: (async () => new Response('')) as typeof fetch },
    );
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.id).toBe(3);
    expect(json.format).toBe('html');
    expect(String(json.html)).toContain('<h1>Hello Ada</h1>');
    expect(String(json.html)).toContain('<strong>bold</strong>');
    expect(String(json.html)).toContain('<em>soft</em>');
    expect(String(json.html)).toContain(
      '<a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer">link</a>',
    );
  });

  it('converts HTML to Markdown with the default output field', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const markdown = makeNode('core.markdown', 'To markdown', {
      mode: 'htmlToMarkdown',
      text: '<h2>Title</h2><p>Hello <strong>world</strong> and <a href="https://example.com">site</a>.</p><ul><li>One</li><li>Two</li></ul>',
    });
    const execution = await runWorkflow(
      makeWorkflow('HTML flow', [trigger, markdown], [link(trigger, markdown)]),
      { fetchImpl: (async () => new Response('')) as typeof fetch },
    );
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.format).toBe('markdown');
    expect(json.output).toContain('## Title');
    expect(json.output).toContain('Hello **world** and [site](https://example.com).');
    expect(json.output).toContain('- One');
    expect(json.output).toContain('- Two');
  });

  it('rejects an unknown mode', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const markdown = makeNode('core.markdown', 'Bad mode', { mode: 'bogus', text: 'Hi' });
    const execution = await runWorkflow(
      makeWorkflow('Bad markdown', [trigger, markdown], [link(trigger, markdown)]),
      { fetchImpl: (async () => new Response('')) as typeof fetch },
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Unknown Markdown mode/);
  });

  it('escapes raw HTML and drops dangerous links when converting Markdown to HTML', () => {
    const html = markdownToHtml(
      [
        '<script>alert("xss")</script>',
        '',
        '<img src=x onerror=alert(1)>',
        '',
        '[safe](https://example.com)',
        '[js](javascript:alert(1))',
        '[obf](&#106;avascript:alert(1))',
        '[data](data:text/html,<script>alert(1)</script>)',
        '[ws](java script:alert(1))',
        '[mail](mailto:test@example.com)',
        '[rel](/docs/page)',
        '[quote](https://example.com/"onmouseover="alert(1))',
      ].join('\n'),
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('<a href="https://example.com" rel="noopener noreferrer">safe</a>');
    expect(html).toContain('js');
    expect(html).not.toContain('href="javascript');
    expect(html).not.toContain('href="data:');
    expect(html).not.toContain('href="java script');
    expect(html).toContain('href="mailto:test@example.com"');
    expect(html).toContain('href="/docs/page"');
    expect(html).not.toContain('onmouseover="alert(1)"');
  });

  it('supports Markdown blocks: code fences, lists, quotes, rules', () => {
    const html = markdownToHtml(
      [
        '## Plan',
        '',
        '- first',
        '- second **bold**',
        '',
        '1. one',
        '2. two',
        '',
        '> quoted line',
        '',
        '---',
        '',
        '```js',
        'const x = "<tag>";',
        '```',
      ].join('\n'),
    );
    expect(html).toContain('<h2>Plan</h2>');
    expect(html).toContain('<ul><li>first</li><li>second <strong>bold</strong></li></ul>');
    expect(html).toContain('<ol><li>one</li><li>two</li></ol>');
    expect(html).toContain('<blockquote><p>quoted line</p></blockquote>');
    expect(html).toContain('<hr>');
    expect(html).toContain('<pre><code class="language-js">const x = &quot;&lt;tag&gt;&quot;;</code></pre>');
  });

  it('removes scripts, styles, unsafe links, and tags when converting HTML to Markdown', () => {
    const markdown = htmlToMarkdown(
      '<style>body{color:red}</style><script>alert(1)</script><p>Safe <em>text</em></p>' +
        '<p><a href="javascript:alert(1)">bad link</a> and <a href="https://example.com/x" onclick="evil()">good</a></p>' +
        '<pre><code>const a = 1 &lt; 2;</code></pre>',
    );
    expect(markdown).not.toMatch(/<[a-z]/i);
    expect(markdown).not.toContain('alert(1)');
    expect(markdown).not.toContain('color:red');
    expect(markdown).toContain('Safe *text*');
    expect(markdown).toContain('bad link');
    expect(markdown).not.toContain('javascript:');
    expect(markdown).toContain('[good](https://example.com/x)');
    expect(markdown).toContain('const a = 1 < 2;');
    expect(markdown).not.toContain('onclick');
  });

  it('validates link targets directly', () => {
    expect(sanitizeLinkUrl('https://example.com')).toBe('https://example.com');
    expect(sanitizeLinkUrl('mailto:a@b.com')).toBe('mailto:a@b.com');
    expect(sanitizeLinkUrl('/relative/path?x=1')).toBe('/relative/path?x=1');
    expect(sanitizeLinkUrl('#anchor')).toBe('#anchor');
    expect(sanitizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeLinkUrl('JaVaScRiPt:alert(1)')).toBeNull();
    expect(sanitizeLinkUrl('java\tscript:alert(1)')).toBeNull();
    expect(sanitizeLinkUrl('data:text/html,hi')).toBeNull();
    expect(sanitizeLinkUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeLinkUrl('//evil.example')).toBeNull();
    expect(sanitizeLinkUrl('https://example.com/\nnewline')).toBeNull();
  });
});
