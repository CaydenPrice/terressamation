import { describe, expect, it } from 'vitest';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { describeNode, getNodeType } from '../shared/catalog';
import { getNodeDoc } from '../shared/node-docs';
import {
  buildXml,
  isValidXmlName,
  MAX_XML_ATTRS,
  MAX_XML_BYTES,
  MAX_XML_DEPTH,
  parseXml,
} from '../shared/xml';
import {
  decodeHtmlEntities,
  extractHtmlLinks,
  extractHtmlTitle,
  htmlToText,
  MAX_HTML_BYTES,
  MAX_HTML_LINKS,
  MAX_HTML_TEXT_CHARS,
} from '../shared/html';
import { runWorkflow } from '../server/engine';
import { exportN8nJson, importWorkflowJson, toN8nWorkflow } from '../src/lib/n8n';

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

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_test',
    name,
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

function firstJson(items: Item[]): Record<string, unknown> {
  expect(items.length).toBeGreaterThan(0);
  return items[0].json;
}

describe('XML parser', () => {
  it('parses elements, attributes, repeated siblings, mixed text, CDATA, comments, and entities', () => {
    const parsed = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
      <!-- order comment -->
      <order id="42" note="Tom &amp; Jerry">
        <item sku="A1">Widget</item>
        <item sku="B2"><![CDATA[Gadget <raw>]]></item>
        <empty/>
        <vendor>North &quot;Wind&quot; &#38; Co</vendor>
        <mixed lang="en">Hello <b>world</b>!</mixed>
      </order>`);
    expect(parsed).toEqual({
      ok: true,
      value: {
        '@id': '42',
        '@note': 'Tom & Jerry',
        item: [
          { '@sku': 'A1', '#text': 'Widget' },
          { '@sku': 'B2', '#text': 'Gadget <raw>' },
        ],
        empty: '',
        vendor: 'North "Wind" & Co',
        mixed: { '@lang': 'en', b: 'world', '#text': 'Hello !' },
      },
    });
  });

  it('maps leaf text, nested children, arrays, and numeric entities', () => {
    const parsed = parseXml('<root><a> one </a><b><c>2</c><c>3</c></b><n>&#x41;&#66;</n></root>');
    expect(parsed).toEqual({
      ok: true,
      value: { a: 'one', b: { c: ['2', '3'] }, n: 'AB' },
    });
    expect(parseXml('<a/>')).toEqual({ ok: true, value: '' });
    expect(parseXml('<a>text</a>')).toEqual({ ok: true, value: 'text' });
    expect(parseXml('<a id="1"/>')).toEqual({ ok: true, value: { '@id': '1' } });
  });

  it('rejects DOCTYPE, ENTITY, and malformed XML', () => {
    const xxe = parseXml('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><foo>&xxe;</foo>');
    expect(xxe.ok).toBe(false);
    if (!xxe.ok) expect(xxe.error).toContain('DOCTYPE and ENTITY declarations are not supported.');
    const entity = parseXml('<!ENTITY x "y"><a/>');
    expect(entity.ok).toBe(false);
    expect(parseXml('<a><b></a>').ok).toBe(false);
    expect(parseXml('<a>').ok).toBe(false);
    expect(parseXml('<a/><b/>').ok).toBe(false);
    expect(parseXml('<a>&nope;</a>').ok).toBe(false);
    expect(parseXml('<a>Tom & Jerry</a>').ok).toBe(false);
    expect(parseXml('<a x="1" x="2"/>').ok).toBe(false);
    expect(parseXml('<a x=1/>').ok).toBe(false);
    expect(parseXml('<a x="<"/>').ok).toBe(false);
    expect(parseXml('<a><!-- unclosed').ok).toBe(false);
    expect(parseXml('').ok).toBe(false);
    expect(parseXml('   ').ok).toBe(false);
    expect(parseXml('text').ok).toBe(false);
    expect(parseXml('<a/> trailing').ok).toBe(false);
    expect(parseXml('<a>\u0000</a>').ok).toBe(false);
  });

  it('rejects prototype-polluting names and caps depth, attributes, and input size', () => {
    expect(parseXml('<__proto__><x>1</x></__proto__>').ok).toBe(false);
    expect(parseXml('<a constructor="1"/>').ok).toBe(false);
    expect(parseXml('<a><prototype/></a>').ok).toBe(false);
    const deep = `${'<a>'.repeat(MAX_XML_DEPTH + 1)}x${'</a>'.repeat(MAX_XML_DEPTH + 1)}`;
    const depth = parseXml(deep);
    expect(depth.ok).toBe(false);
    if (!depth.ok) expect(depth.error).toMatch(/too deep/);
    const attrs = Array.from({ length: MAX_XML_ATTRS + 1 }, (_, i) => `a${i}="1"`).join(' ');
    const attrResult = parseXml(`<x ${attrs}/>`);
    expect(attrResult.ok).toBe(false);
    if (!attrResult.ok) expect(attrResult.error).toMatch(/Too many attributes/);
    const huge = `<a>${'x'.repeat(MAX_XML_BYTES)}</a>`;
    const tooBig = parseXml(huge);
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toMatch(/too large/);
  });

  it('validates XML names', () => {
    expect(isValidXmlName('order')).toBe(true);
    expect(isValidXmlName('ns:item-1')).toBe(true);
    expect(isValidXmlName('_x.y')).toBe(true);
    expect(isValidXmlName('1bad')).toBe(false);
    expect(isValidXmlName('bad name')).toBe(false);
    expect(isValidXmlName('constructor')).toBe(false);
    expect(isValidXmlName('')).toBe(false);
    expect(isValidXmlName('x'.repeat(201))).toBe(false);
  });
});

describe('XML builder', () => {
  it('builds XML with attributes, repeated elements, text, and escaping', () => {
    const built = buildXml('order', {
      '@id': '42',
      '@note': 'Tom & "Jerry" <x>',
      '#text': 'Header',
      item: ['Widget', 'Gadget & <Co>'],
      empty: null,
      meta: { '@kind': 'test', ok: true, count: 0 },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value).toBe(
      '<order id="42" note="Tom &amp; &quot;Jerry&quot; &lt;x&gt;">Header<item>Widget</item><item>Gadget &amp; &lt;Co&gt;</item><empty/><meta kind="test"><ok>true</ok><count>0</count></meta></order>',
    );
    const parsed = parseXml(built.value);
    expect(parsed).toEqual({
      ok: true,
      value: {
        '@id': '42',
        '@note': 'Tom & "Jerry" <x>',
        '#text': 'Header',
        item: ['Widget', 'Gadget & <Co>'],
        empty: '',
        meta: { '@kind': 'test', ok: 'true', count: '0' },
      },
    });
  });

  it('builds primitives and rejects invalid names, values, nesting, arrays, and oversize output', () => {
    expect(buildXml('name', 'Maya')).toEqual({ ok: true, value: '<name>Maya</name>' });
    expect(buildXml('flag', false)).toEqual({ ok: true, value: '<flag>false</flag>' });
    expect(buildXml('empty', null)).toEqual({ ok: true, value: '<empty/>' });
    expect(buildXml('root', { list: [1, 'two', null] })).toEqual({
      ok: true,
      value: '<root><list>1</list><list>two</list><list/></root>',
    });
    expect(buildXml('bad name', {}).ok).toBe(false);
    expect(buildXml('root', { 'bad name': 'x' }).ok).toBe(false);
    expect(buildXml('root', { '@bad name': 'x' }).ok).toBe(false);
    expect(buildXml('root', { '@id': { nested: true } }).ok).toBe(false);
    expect(buildXml('root', [1, 2]).ok).toBe(false);
    expect(buildXml('root', undefined).ok).toBe(false);
    expect(buildXml('root', { bad: Number.NaN }).ok).toBe(false);
    expect(buildXml('root', { bad: 10n }).ok).toBe(false);
    expect(buildXml('root', { bad: 'a\u0000b' }).ok).toBe(false);
    expect(buildXml('root', { nested: 'x'.repeat(MAX_XML_BYTES) }).ok).toBe(false);
    const deepObject = (() => {
      let value: Record<string, unknown> = { leaf: 'x' };
      for (let i = 0; i < MAX_XML_DEPTH; i += 1) value = { child: value };
      return value;
    })();
    const deep = buildXml('root', deepObject);
    expect(deep.ok).toBe(false);
    if (!deep.ok) expect(deep.error).toMatch(/deep/);
    // Prototype-polluting keys from JSON text are rejected.
    const hostile = JSON.parse('{"__proto__":{"polluted":"yes"},"safe":"ok"}') as Record<string, unknown>;
    expect(buildXml('root', hostile).ok).toBe(false);
  });
});

describe('HTML helpers', () => {
  it('extracts visible text, drops scripts/styles/templates/comments, and decodes entities', () => {
    const html = `<!doctype html>
      <!-- hidden comment -->
      <html><head><title> Weekly &amp; Update </title>
      <style>.x { color: red; }</style>
      <script>var secret = "<p>not text</p>";</script></head>
      <body><h1>Hello&nbsp;world</h1><p>Read <a href="/docs?x=1&amp;y=2">the <b>docs</b></a>.</p>
      <ul><li>One</li><li>Two &lt;3</li></ul>
      <template><p>template text</p></template>
      <noscript>Enable JS</noscript></body></html>`;
    const text = htmlToText(html);
    expect(text).toContain('Hello world');
    expect(text).toContain('Read the docs.');
    expect(text).toContain('One\nTwo <3');
    expect(text).not.toContain('hidden comment');
    expect(text).not.toContain('color: red');
    expect(text).not.toContain('not text');
    expect(text).not.toContain('template text');
    expect(text).not.toContain('Enable JS');
    expect(text).not.toContain('Weekly & Update');
    expect(text).not.toContain('<p>');
    expect(text).not.toContain('</');
    expect(extractHtmlTitle(html)).toBe('Weekly & Update');
    expect(htmlToText('<p>Tom &amp; Jerry &mdash; &#x1F600; &#169;</p>')).toBe('Tom & Jerry — 😀 ©');
  });

  it('handles malformed HTML and entities safely', () => {
    expect(htmlToText('<p>One <b>two</p>three')).toBe('One two\nthree');
    expect(htmlToText('<a title="1 > 0">Link</a>')).toBe('Link');
    expect(htmlToText('<script>never closed <b>hidden</b>')).toBe('');
    expect(htmlToText('<p>before<!-- unclosed')).toBe('before');
    expect(decodeHtmlEntities('&amp;lt; &#0; &#xD800; &unknown; &lt;')).toBe('&lt; &#0; &#xD800; &unknown; <');
    expect(extractHtmlTitle('<html><head><title><b>Bold</b> &amp; title</title></head></html>')).toBe(
      'Bold & title',
    );
    expect(extractHtmlTitle('<p>No title</p>')).toBe('');
    expect(htmlToText('<a href="https://example.com" title="x > y">ok</a>')).toBe('ok');
  });

  it('extracts links with text and skips empty or dangerous targets', () => {
    const html = `<p><a href="https://example.com/a?x=1&amp;y=2" title="t">Docs <b>here</b></a>
      <A HREF='/local' >Local</A>
      <a href=https://unquoted.example/path>Unquoted</a>
      <a name="anchor">No href</a>
      <a href="javascript:alert(1)">Bad JS</a>
      <a href=" &#106;ava&#115;cript:alert(1)">Encoded JS</a>
      <a href="data:text/html,<script>alert(1)</script>">Data URL</a>
      <a href="vbscript:msgbox(1)">VBS</a>
      <a href="mailto:hi@example.com">Mail</a>
      <a href="https://open.example">Open no close</a>
      <script>document.write('<a href="https://fake.example">Fake</a>')</script>
    </p>`;
    const links = extractHtmlLinks(html);
    expect(links).toEqual([
      { text: 'Docs here', href: 'https://example.com/a?x=1&y=2' },
      { text: 'Local', href: '/local' },
      { text: 'Unquoted', href: 'https://unquoted.example/path' },
      { text: 'Mail', href: 'mailto:hi@example.com' },
      { text: 'Open no close', href: 'https://open.example' },
    ]);
  });

  it('caps text, link count, and input size', () => {
    const anchors = Array.from({ length: MAX_HTML_LINKS + 20 }, (_, i) => `<a href="/p/${i}">L${i}</a>`).join(' ');
    const links = extractHtmlLinks(anchors);
    expect(links).toHaveLength(MAX_HTML_LINKS);
    expect(links[0]).toEqual({ text: 'L0', href: '/p/0' });
    expect(links[MAX_HTML_LINKS - 1]).toEqual({
      text: `L${MAX_HTML_LINKS - 1}`,
      href: `/p/${MAX_HTML_LINKS - 1}`,
    });
    const paragraph = `<p>${'word '.repeat(100_000)}</p>`;
    const text = htmlToText(paragraph);
    expect(text.length).toBeLessThanOrEqual(MAX_HTML_TEXT_CHARS);
    expect(text.length).toBeGreaterThan(MAX_HTML_TEXT_CHARS - 10);
    const huge = `<p>${'x'.repeat(MAX_HTML_BYTES + 10)}</p>`;
    expect(() => htmlToText(huge)).toThrow(/too large/);
    expect(() => extractHtmlTitle(huge)).toThrow(/too large/);
    expect(() => extractHtmlLinks(huge)).toThrow(/too large/);
    expect(() => htmlToText(123 as unknown as string)).toThrow(/must be text/);
  });
});

describe('XML and HTML node catalog entries', () => {
  it('registers both nodes with defaults, fields, summaries, and docs', () => {
    const xmlDef = getNodeType('core.xml');
    const htmlDef = getNodeType('core.html');
    expect(xmlDef?.label).toBe('XML');
    expect(htmlDef?.label).toBe('HTML');
    expect(xmlDef?.defaults.operation).toBe('parse');
    expect(xmlDef?.outputs).toHaveLength(1);
    expect(htmlDef?.defaults.operation).toBe('text');
    expect(xmlDef?.fields.map((field) => field.key)).toEqual(['operation', 'value', 'rootName', 'outputField']);
    expect(htmlDef?.fields.map((field) => field.key)).toEqual(['operation', 'value', 'outputField']);
    expect(xmlDef?.fields.find((field) => field.key === 'operation')?.options?.map((o) => o.value)).toEqual([
      'parse',
      'build',
    ]);
    expect(htmlDef?.fields.find((field) => field.key === 'operation')?.options?.map((o) => o.value)).toEqual([
      'text',
      'title',
      'links',
    ]);
    for (const type of ['core.xml', 'core.html']) {
      expect(getNodeDoc(type), `docs for ${type}`).toBeTruthy();
    }
    expect(describeNode(makeNode('core.xml', 'XML', { operation: 'build', rootName: 'order' }))).toContain(
      'Build <order> XML',
    );
    expect(describeNode(makeNode('core.xml', 'XML', { operation: 'parse', outputField: 'payload' }))).toBe(
      'Parse XML → payload',
    );
    expect(describeNode(makeNode('core.html', 'HTML', { operation: 'links' }))).toBe('Extract HTML links');
    expect(describeNode(makeNode('core.html', 'HTML', { operation: 'title' }))).toBe('Extract HTML title');
    expect(describeNode(makeNode('core.html', 'HTML', { operation: 'text' }))).toBe('Extract text from HTML');
  });
});

describe('XML and HTML nodes in workflows', () => {
  it('parses XML, builds XML, and extracts HTML per item with expressions and custom output fields', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload:
        '{"xml":"<order id=\\"7\\"><item>Widget</item><item>Gadget</item></order>","html":"<html><head><title>Weekly</title></head><body><p>Hello <a href=\\"/docs\\">docs</a></p><script>bad()</script></body></html>"}',
    });
    const parse = makeNode('core.xml', 'Parse order', { operation: 'parse', value: '{{ $json.xml }}', outputField: 'order' });
    const build = makeNode('core.xml', 'Build order', {
      operation: 'build',
      value: '{"@id":"9","item":["A","B"]}',
      rootName: 'shipment',
      outputField: 'xmlOut',
    });
    const text = makeNode('core.html', 'Page text', { operation: 'text', value: '{{ $json.html }}', outputField: 'text' });
    const title = makeNode('core.html', 'Page title', { operation: 'title', value: '{{ $json.html }}', outputField: 'title' });
    const links = makeNode('core.html', 'Page links', { operation: 'links', value: '{{ $json.html }}' });
    const workflow = makeWorkflow(
      'XML HTML flow',
      [trigger, parse, build, text, title, links],
      [link(trigger, parse), link(parse, build), link(build, text), link(text, title), link(title, links)],
    );
    const execution = await runWorkflow(workflow);
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.order).toEqual({ '@id': '7', item: ['Widget', 'Gadget'] });
    expect(json.xmlOut).toBe('<shipment id="9"><item>A</item><item>B</item></shipment>');
    expect(json.text).toBe('Hello docs');
    expect(json.text).not.toContain('Weekly');
    expect(json.title).toBe('Weekly');
    expect(json.data).toEqual([{ text: 'docs', href: '/docs' }]);
  });

  it('stops with clear errors for bad XML, JSON build input, and unsupported operations', async () => {
    const cases: Array<{ node: WorkflowNode; expected: RegExp }> = [
      {
        node: makeNode('core.xml', 'Bad XML', { operation: 'parse', value: '<a><b></a>' }),
        expected: /XML parse failed:/,
      },
      {
        node: makeNode('core.xml', 'Bad JSON', { operation: 'build', value: '{nope', rootName: 'root' }),
        expected: /not valid JSON/,
      },
      {
        node: makeNode('core.xml', 'Bad root', { operation: 'build', value: '{"a":1}', rootName: 'bad name' }),
        expected: /XML build failed:/,
      },
      {
        node: makeNode('core.xml', 'Bad op', { operation: 'explode', value: '<a/>' }),
        expected: /Unknown XML operation/,
      },
      {
        node: makeNode('core.html', 'Bad op', { operation: 'explode', value: '<p>x</p>' }),
        expected: /Unknown HTML operation/,
      },
      {
        node: makeNode('core.html', 'Bad HTML size', { operation: 'text', value: 'x'.repeat(MAX_HTML_BYTES + 10) }),
        expected: /HTML input is too large/,
      },
    ];
    for (const testCase of cases) {
      const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"x":1}' });
      const execution = await runWorkflow(makeWorkflow('Error flow', [trigger, testCase.node], [link(trigger, testCase.node)]));
      expect(execution.status, testCase.node.name).toBe('error');
      expect(execution.error ?? '', testCase.node.name).toMatch(testCase.expected);
    }
  });
});

describe('XML and HTML n8n mapping', () => {
  it('exports to n8n XML and HTML nodes and imports them back', () => {
    const workflow = makeWorkflow(
      'Mapping flow',
      [
        makeNode('core.xml', 'Parse XML', { operation: 'parse', value: '<a>1</a>', outputField: 'parsed' }),
        makeNode('core.xml', 'Build XML', { operation: 'build', value: '{"a":1}', rootName: 'doc', outputField: 'xml' }),
        makeNode('core.html', 'Links', { operation: 'links', value: '<a href="/x">X</a>', outputField: 'found' }),
      ],
      [],
    );
    const n8n = toN8nWorkflow(workflow);
    expect(n8n.nodes.map((node) => node.type)).toEqual(['n8n-nodes-base.xml', 'n8n-nodes-base.xml', 'n8n-nodes-base.html']);
    expect(n8n.nodes[0].parameters).toMatchObject({ mode: 'xmlToJson', outputField: 'parsed' });
    expect(n8n.nodes[1].parameters).toMatchObject({ mode: 'jsonToXml', rootName: 'doc' });
    expect(n8n.nodes[2].parameters).toMatchObject({ operation: 'extractLinks', outputField: 'found' });

    const roundTrip = importWorkflowJson(exportN8nJson(workflow));
    expect(roundTrip.workflow.nodes?.map((node) => node.type)).toEqual(['core.xml', 'core.xml', 'core.html']);
    expect(roundTrip.workflow.nodes?.[0].config).toMatchObject({ operation: 'parse', value: '<a>1</a>', outputField: 'parsed' });
    expect(roundTrip.workflow.nodes?.[1].config).toMatchObject({
      operation: 'build',
      value: '{"a":1}',
      rootName: 'doc',
      outputField: 'xml',
    });
    expect(roundTrip.workflow.nodes?.[2].config).toMatchObject({ operation: 'links', outputField: 'found' });

    const raw = {
      name: 'Raw XML HTML',
      nodes: [
        {
          id: 'a',
          name: 'XML parse',
          type: 'n8n-nodes-base.xml',
          typeVersion: 1,
          position: [0, 0],
          parameters: { mode: 'xmlToJson', data: '<a>1</a>', outputField: 'out', options: {} },
        },
        {
          id: 'b',
          name: 'XML build',
          type: 'n8n-nodes-base.xml',
          typeVersion: 1,
          position: [200, 0],
          parameters: { mode: 'jsonToXml', data: '{"a":1}', rootName: 'doc', options: {} },
        },
        {
          id: 'c',
          name: 'HTML title',
          type: 'n8n-nodes-base.html',
          typeVersion: 1.1,
          position: [400, 0],
          parameters: { operation: 'extractTitle', data: '<title>Hi</title>' },
        },
        {
          id: 'd',
          name: 'HTML links',
          type: 'n8n-nodes-base.html',
          typeVersion: 1.1,
          position: [600, 0],
          parameters: { operation: 'extractLinks', data: '<a href="/">x</a>', outputField: 'linksOut' },
        },
      ],
      connections: {},
      settings: {},
    };
    const rawImported = importWorkflowJson(JSON.stringify(raw));
    expect(rawImported.source).toBe('n8n');
    const byName = new Map(rawImported.workflow.nodes?.map((node) => [node.name, node]));
    expect(byName.get('XML parse')?.type).toBe('core.xml');
    expect(byName.get('XML parse')?.config).toMatchObject({ operation: 'parse', value: '<a>1</a>', outputField: 'out' });
    expect(byName.get('XML build')?.type).toBe('core.xml');
    expect(byName.get('XML build')?.config).toMatchObject({ operation: 'build', value: '{"a":1}', rootName: 'doc' });
    expect(byName.get('HTML title')?.type).toBe('core.html');
    expect(byName.get('HTML title')?.config).toMatchObject({ operation: 'title', value: '<title>Hi</title>' });
    expect(byName.get('HTML links')?.type).toBe('core.html');
    expect(byName.get('HTML links')?.config).toMatchObject({ operation: 'links', outputField: 'linksOut' });
  });
});
