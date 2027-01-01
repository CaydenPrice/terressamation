import { describe, expect, it } from 'vitest';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { describeNode, getNodeType, matchesNodeSearch, NODE_TYPES } from '../shared/catalog';
import { getNodeDoc } from '../shared/node-docs';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode, sourceHandle = 'main', targetHandle = 'main'): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle, targetHandle };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_ai_nodes',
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

function stepFor(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeId: string) {
  const step = execution.steps.find((entry) => entry.nodeId === nodeId);
  if (!step) throw new Error(`Missing step ${nodeId}`);
  return step;
}

describe('new AI and core nodes', () => {
  it('registers the new nodes with docs, summaries, and search support', () => {
    const types = NODE_TYPES.map((def) => def.type);
    for (const type of ['ai.route', 'ai.knowledge', 'ai.safety', 'core.webReader', 'core.template']) {
      expect(types).toContain(type);
      expect(getNodeDoc(type), `docs for ${type}`).toBeTruthy();
      expect(describeNode(makeNode(type, 'Step')).length).toBeGreaterThan(1);
    }
    expect(describeNode(makeNode('ai.route', 'Router'))).toContain('urgent');
    expect(describeNode(makeNode('ai.knowledge', 'KB'))).toContain('3 notes');
    expect(describeNode(makeNode('core.template', 'Fill'))).toContain('text');
    expect(matchesNodeSearch(getNodeType('ai.knowledge')!, 'faq')).toBe(true);
    expect(matchesNodeSearch(getNodeType('core.webReader')!, 'scrape')).toBe(true);
  });

  it('routes items to AI Router outputs by category', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make messages', {
      code: "return [{message:'My card was charged twice, urgent refund please'},{message:'Question about my billing invoice'},{message:'Just saying hello'}];",
    });
    const router = makeNode('ai.route', 'Triage', {
      categories: 'urgent, billing, general',
      text: '{{ $json.message }}',
    });
    const execution = await runWorkflow(
      makeWorkflow('Route', [trigger, code, router], [link(trigger, code), link(code, router)]),
    );
    expect(execution.status).toBe('success');
    const step = stepFor(execution, router.id);
    const routed =
      (step.output.category1?.length ?? 0) +
      (step.output.category2?.length ?? 0) +
      (step.output.category3?.length ?? 0);
    expect(routed).toBe(3);
    expect(step.output.fallback ?? []).toEqual([]);
  });

  it('fails clearly when AI Router has no categories or too many', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"hello"}' });
    const empty = makeNode('ai.route', 'No cats', { categories: '  ' });
    const execution = await runWorkflow(makeWorkflow('Empty', [trigger, empty], [link(trigger, empty)]));
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/at least one category/);

    const tooMany = makeNode('ai.route', 'Four cats', { categories: 'a, b, c, d' });
    const execution2 = await runWorkflow(
      makeWorkflow('Many', [trigger, tooMany], [link(trigger, tooMany)]),
    );
    expect(execution2.status).toBe('error');
    expect(execution2.error).toMatch(/up to 3 categories/);
  });

  it('answers from notes offline with Knowledge Base Answer', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"message":"How long does shipping take?"}',
    });
    const kb = makeNode('ai.knowledge', 'Answer', {
      question: '{{ $json.message }}',
      notes: 'Shipping takes 3 to 5 business days.\nReturns are free within 30 days.',
    });
    const execution = await runWorkflow(makeWorkflow('KB', [trigger, kb], [link(trigger, kb)]));
    expect(execution.status).toBe('success');
    const json = execution.output[0].json as {
      answer: string;
      score: number;
      matches: Array<{ text: string; score: number }>;
    };
    expect(json.answer).toBe('Shipping takes 3 to 5 business days.');
    expect(json.score).toBeGreaterThan(0);
    expect(json.matches[0].text).toContain('Shipping');

    const miss = makeNode('ai.knowledge', 'Answer', {
      question: 'zzzz unknown topic',
      notes: 'Shipping takes 3 to 5 business days.',
    });
    const missExecution = await runWorkflow(
      makeWorkflow('KB miss', [trigger, miss], [link(trigger, miss)]),
    );
    expect((missExecution.output[0].json as { answer: string }).answer).toMatch(/No matching note/);
  });

  it('flags private data and banned words in Check Content', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"message":"Email ada@example.com or call 555-123-4567 about this spam offer"}',
    });
    const safety = makeNode('ai.safety', 'Check', {
      text: '{{ $json.message }}',
      bannedWords: 'spam, scam',
    });
    const execution = await runWorkflow(
      makeWorkflow('Safety', [trigger, safety], [link(trigger, safety)]),
    );
    const json = execution.output[0].json as { safe: boolean; flags: string[]; redacted: string };
    expect(json.safe).toBe(false);
    expect(json.flags).toEqual(expect.arrayContaining(['email', 'phone number', 'word: spam']));
    expect(json.redacted).toContain('[email]');
    expect(json.redacted).toContain('[phone]');
    expect(json.redacted).toContain('[hidden]');
    expect(json.redacted).not.toContain('ada@example.com');

    const cleanTrigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"All good here"}' });
    const clean = makeNode('ai.safety', 'Check', { text: '{{ $json.message }}', bannedWords: 'spam' });
    const cleanExecution = await runWorkflow(
      makeWorkflow('Clean', [cleanTrigger, clean], [link(cleanTrigger, clean)]),
    );
    expect((cleanExecution.output[0].json as { safe: boolean }).safe).toBe(true);
  });

  it('fills a text template for each item', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"name":"Ada","orderId":"A-17"}',
    });
    const template = makeNode('core.template', 'Message', {
      template: 'Hi {{ $json.name }}, order {{ $json.orderId }} is ready.',
      outputField: 'message',
    });
    const execution = await runWorkflow(
      makeWorkflow('Template', [trigger, template], [link(trigger, template)]),
    );
    expect(execution.status).toBe('success');
    expect(execution.output[0].json).toEqual({
      name: 'Ada',
      orderId: 'A-17',
      message: 'Hi Ada, order A-17 is ready.',
    });
  });

  it('reads a web page into title, text, and links', async () => {
    const html =
      '<!doctype html><html><head><title>Weekly Update</title><script>alert(1)</script></head>' +
      '<body><h1>Hello</h1><p>Read <a href="https://example.test/docs">the docs</a>.</p></body></html>';
    const calls: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      calls.push(String(input));
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
    }) as typeof fetch;

    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"url":"https://example.test/page"}',
    });
    const reader = makeNode('core.webReader', 'Read', { url: '{{ $json.url }}', maxChars: 5000 });
    const execution = await runWorkflow(
      makeWorkflow('Read page', [trigger, reader], [link(trigger, reader)]),
      { fetchImpl },
    );
    expect(execution.status).toBe('success');
    expect(calls[0]).toBe('https://example.test/page');
    const json = execution.output[0].json as {
      title: string;
      text: string;
      links: Array<{ text: string; href: string }>;
      statusCode: number;
    };
    expect(json.title).toBe('Weekly Update');
    expect(json.text).toContain('Hello');
    expect(json.text).not.toContain('alert(1)');
    expect(json.links).toEqual([{ text: 'the docs', href: 'https://example.test/docs' }]);
    expect(json.statusCode).toBe(200);
  });

  it('rejects bad web page URLs and non-2xx responses with clear errors', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"url":"ftp://example.test"}' });
    const bad = makeNode('core.webReader', 'Read', { url: '{{ $json.url }}' });
    const badExecution = await runWorkflow(
      makeWorkflow('Bad URL', [trigger, bad], [link(trigger, bad)]),
    );
    expect(badExecution.status).toBe('error');
    expect(badExecution.error).toMatch(/starts with http/);

    const missingTrigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"url":"https://example.test/missing"}',
    });
    const missing = makeNode('core.webReader', 'Read', { url: '{{ $json.url }}' });
    const fetchImpl = (async () =>
      new Response('Not found', { status: 404, statusText: 'Not Found' })) as typeof fetch;
    const missingExecution = await runWorkflow(
      makeWorkflow('Missing page', [missingTrigger, missing], [link(missingTrigger, missing)]),
      { fetchImpl },
    );
    expect(missingExecution.status).toBe('error');
    expect(missingExecution.error).toMatch(/HTTP 404/);
  });
});
