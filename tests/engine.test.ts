import { describe, expect, it } from 'vitest';
import type { Item, Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { TEMPLATES, instantiateTemplate } from '../shared/templates';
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

function link(
  source: WorkflowNode,
  target: WorkflowNode,
  sourceHandle = 'main',
  targetHandle = 'main',
): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle, targetHandle };
}

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  settings: WorkflowSettings = {},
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

function jsonResponse(body: unknown, status = 200, statusText = 'OK', contentType = 'application/json'): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': contentType },
  });
}

function templateWorkflow(id: string): Workflow {
  const template = TEMPLATES.find((entry) => entry.id === id);
  if (!template) throw new Error(`Missing template ${id}`);
  return instantiateTemplate(template, `wf_${id}`, '2027-01-01T00:00:00.000Z');
}

function firstJson(items: Item[]): Record<string, unknown> {
  expect(items.length).toBeGreaterThan(0);
  return items[0].json;
}

/* ---------------------------------------------------------------------- */

describe('runWorkflow: core flow and expressions', () => {
  it('runs a linear workflow, resolves expressions, and preserves typed values', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"name":"Ada","score":12,"active":true}',
    });
    const enrich = makeNode('core.set', 'Enrich', {
      fields: [
        { name: 'greeting', value: 'Hi {{ $json.name }} ({{ $json.score }})' },
        { name: 'score', value: '{{ $json.score }}' },
        { name: 'copiedFromNode', value: '{{ $node["Start"].json.name }}' },
      ],
      includeOtherFields: true,
    });
    const execution = await runWorkflow(makeWorkflow('Linear', [trigger, enrich], [link(trigger, enrich)]));

    expect(execution.status).toBe('success');
    expect(execution.error).toBeUndefined();
    expect(execution.workflowName).toBe('Linear');
    expect(execution.mode).toBe('manual');
    expect(execution.triggerNodeId).toBe(trigger.id);
    expect(execution.steps.map((step) => step.status)).toEqual(['success', 'success']);
    expect(execution.steps[0].nodeName).toBe('Start');
    expect(execution.output).toHaveLength(1);
    const json = firstJson(execution.output);
    expect(json.greeting).toBe('Hi Ada (12)');
    expect(json.score).toBe(12);
    expect(json.copiedFromNode).toBe('Ada');
    expect(json.active).toBe(true);
  });

  it('uses triggerData for manual runs and falls back to the sample payload', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Sample"}' });
    const wf = makeWorkflow('Manual', [trigger], []);
    const fromSample = await runWorkflow(wf);
    expect(firstJson(fromSample.output)).toEqual({ name: 'Sample' });
    const fromData = await runWorkflow(wf, { triggerData: { name: 'Grace', count: 2 } });
    expect(firstJson(fromData.output)).toEqual({ name: 'Grace', count: 2 });
  });

  it('wraps webhook payloads and uses the sample body when testing', async () => {
    const webhook = makeNode('trigger.webhook', 'Hook', {
      path: 'incoming',
      method: 'POST',
      sampleBody: '{"hello":"world"}',
    });
    const wf = makeWorkflow('Webhook', [webhook], []);
    const sampled = await runWorkflow(wf, { mode: 'manual' });
    expect(firstJson(sampled.output)).toEqual({
      body: { hello: 'world' },
      query: {},
      headers: {},
      method: 'POST',
    });
    const wrapper = await runWorkflow(wf, {
      mode: 'webhook',
      triggerData: { body: { a: 1 }, query: { q: 'x' }, headers: { 'x-test': '1' }, method: 'POST' },
    });
    expect(firstJson(wrapper.output)).toEqual({
      body: { a: 1 },
      query: { q: 'x' },
      headers: { 'x-test': '1' },
      method: 'POST',
    });
    const direct = await runWorkflow(wf, { mode: 'webhook', triggerData: { message: 'direct' } });
    expect(firstJson(direct.output)).toEqual({
      body: { message: 'direct' },
      query: {},
      headers: {},
      method: 'POST',
    });
  });

  it('emits timestamps from a schedule trigger', async () => {
    const schedule = makeNode('trigger.schedule', 'Every hour', { frequency: 'hours', interval: 1 });
    const execution = await runWorkflow(makeWorkflow('Scheduled', [schedule], []), { mode: 'schedule' });
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(typeof json.executedAt).toBe('string');
    expect(json.scheduledAt).toBe(json.executedAt);
    expect(Number.isNaN(Date.parse(String(json.executedAt)))).toBe(false);
  });

  it('throws a clear error when the sample payload is invalid JSON', async () => {
    const trigger = makeNode('trigger.manual', 'Bad payload', { samplePayload: '{oops' });
    const execution = await runWorkflow(makeWorkflow('Bad payload', [trigger], []));
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Sample payload is not valid JSON/);
  });
});

describe('runWorkflow: branching and merging', () => {
  function buildBranchWorkflow() {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada","type":"vip"}' });
    const gate = makeNode('logic.if', 'VIP gate', {
      conditions: [{ left: '{{ $json.type }}', operator: 'equals', right: 'vip' }],
    });
    const vip = makeNode('core.set', 'VIP path', {
      fields: [
        { name: 'tier', value: 'vip' },
        { name: 'label', value: 'VIP' },
      ],
    });
    const standard = makeNode('core.set', 'Standard path', {
      fields: [
        { name: 'tier', value: 'standard' },
        { name: 'label', value: 'Standard' },
      ],
    });
    const merge = makeNode('core.merge', 'Join', { mode: 'append' });
    const edges = [
      link(trigger, gate),
      link(gate, vip, 'true'),
      link(gate, standard, 'false'),
      link(vip, merge, 'main', 'input1'),
      link(standard, merge, 'main', 'input2'),
    ];
    return makeWorkflow('Branches', [trigger, gate, vip, standard, merge], edges);
  }

  it('routes a VIP item down the true branch and skips the false branch', async () => {
    const execution = await runWorkflow(buildBranchWorkflow());
    expect(execution.status).toBe('success');
    expect(execution.output).toHaveLength(1);
    const json = firstJson(execution.output);
    expect(json).toMatchObject({ name: 'Ada', tier: 'vip', label: 'VIP' });
    expect(json).not.toHaveProperty('tier', 'standard');

    const byName = Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
    expect(byName['VIP gate'].output.true).toHaveLength(1);
    expect(byName['VIP gate'].output.false).toHaveLength(0);
    expect(byName['VIP path'].status).toBe('success');
    expect(byName['Standard path'].status).toBe('skipped');
    expect(byName['Join'].status).toBe('success');
  });

  it('routes other items down the false branch', async () => {
    const execution = await runWorkflow(buildBranchWorkflow(), {
      triggerData: { name: 'Bob', type: 'regular' },
    });
    expect(execution.status).toBe('success');
    expect(firstJson(execution.output)).toMatchObject({ name: 'Bob', tier: 'standard', label: 'Standard' });
    const standardStep = execution.steps.find((step) => step.nodeName === 'Standard path');
    expect(standardStep?.status).toBe('success');
    const vipStep = execution.steps.find((step) => step.nodeName === 'VIP path');
    expect(vipStep?.status).toBe('skipped');
  });

  it('filters items, switches on cases, and keeps only non-reject terminal outputs', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make tickets', {
      code: "return [{category:'urgent',score:90},{category:'billing',score:40},{category:'general',score:70},{category:'other',score:80}];",
    });
    const filter = makeNode('logic.filter', 'Above 50', {
      conditions: [{ left: '{{ $json.score }}', operator: 'gte', right: '50' }],
    });
    const router = makeNode('logic.switch', 'Route', {
      value: '{{ $json.category }}',
      case1: 'urgent',
      case2: 'billing',
      case3: 'general',
    });
    const urgent = makeNode('core.set', 'Urgent queue', { fields: [{ name: 'label', value: 'urgent' }] });
    const billing = makeNode('core.set', 'Billing queue', { fields: [{ name: 'label', value: 'billing' }] });
    const general = makeNode('core.set', 'General queue', { fields: [{ name: 'label', value: 'general' }] });
    const other = makeNode('core.set', 'Review queue', { fields: [{ name: 'label', value: 'other' }] });
    const edges = [
      link(trigger, code),
      link(code, filter),
      link(filter, router, 'kept'),
      link(router, urgent, 'case1'),
      link(router, billing, 'case2'),
      link(router, general, 'case3'),
      link(router, other, 'fallback'),
    ];
    const execution = await runWorkflow(
      makeWorkflow('Routing', [trigger, code, filter, router, urgent, billing, general, other], edges),
    );
    expect(execution.status).toBe('success');

    const byName = Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
    expect(byName['Above 50'].output.kept).toHaveLength(3);
    expect(byName['Above 50'].output.discarded).toHaveLength(1);
    expect(byName['Route'].output.case1).toHaveLength(1);
    expect(byName['Route'].output.case2).toHaveLength(0);
    expect(byName['Route'].output.case3).toHaveLength(1);
    expect(byName['Route'].output.fallback).toHaveLength(1);
    expect(byName['Billing queue'].status).toBe('skipped');

    const labels = execution.output.map((item) => item.json.label).sort();
    expect(labels).toEqual(['general', 'other', 'urgent']);
  });

  it('does not count discarded filter items as final output when the filter is terminal', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: "return [{score:90},{score:10},{score:60}];",
    });
    const filter = makeNode('logic.filter', 'Keep high scores', {
      conditions: [{ left: '{{ $json.score }}', operator: 'gte', right: '50' }],
    });
    const execution = await runWorkflow(
      makeWorkflow('Filter only', [trigger, code, filter], [link(trigger, code), link(code, filter)]),
    );
    expect(execution.status).toBe('success');
    expect(execution.output.map((item) => item.json.score)).toEqual([90, 60]);
  });

  it('supports OR conditions and several operators', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"tags":["beta","paid"],"name":"Ada Lovelace","score":5,"empty":""}',
    });
    const gate = makeNode('logic.if', 'Check', {
      combinator: 'OR',
      conditions: [
        { left: '{{ $json.name }}', operator: 'contains', right: 'LOVE' },
        { left: '{{ $json.tags }}', operator: 'contains', right: 'vip' },
        { left: '{{ $json.name }}', operator: 'notContains', right: 'zzz' },
      ],
    });
    const yay = makeNode('core.set', 'Yay', { fields: [{ name: 'passed', value: 'yes' }] });
    const nay = makeNode('core.set', 'Nay', { fields: [{ name: 'passed', value: 'no' }] });
    const execution = await runWorkflow(
      makeWorkflow('Conditions', [trigger, gate, yay, nay], [
        link(trigger, gate),
        link(gate, yay, 'true'),
        link(gate, nay, 'false'),
      ]),
    );
    expect(execution.status).toBe('success');
    expect(firstJson(execution.output).passed).toBe('yes');
  });
});

describe('runWorkflow: data nodes', () => {
  it('splits, sorts, deduplicates, limits, and sums', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: JSON.stringify({
        items: [
          { n: 3, name: 'a' },
          { n: 1, name: 'b' },
          { n: 2, name: 'a' },
          { n: 5, name: 'c' },
        ],
      }),
    });
    const split = makeNode('core.splitOut', 'Explode', { field: '{{ $json.items }}' });
    const sort = makeNode('core.sort', 'Highest first', { field: '{{ $json.n }}', order: 'desc' });
    const dedupe = makeNode('core.dedupe', 'Unique names', { field: '{{ $json.name }}' });
    const limit = makeNode('core.limit', 'Top two', { max: 2, from: 'first' });
    const sum = makeNode('core.aggregate', 'Total', {
      mode: 'sum',
      valueExpression: '{{ $json.n }}',
      outputField: 'total',
    });
    const edges = [
      link(trigger, split),
      link(split, sort),
      link(sort, dedupe),
      link(dedupe, limit),
      link(limit, sum),
    ];
    const execution = await runWorkflow(
      makeWorkflow('Data chain', [trigger, split, sort, dedupe, limit, sum], edges),
    );
    expect(execution.status).toBe('success');
    const byName = Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
    expect(byName['Explode'].output.main).toHaveLength(4);
    expect(byName['Highest first'].output.main.map((item) => item.json.name)).toEqual(['c', 'a', 'a', 'b']);
    expect(byName['Unique names'].output.main.map((item) => item.json.name)).toEqual(['c', 'a', 'b']);
    expect(byName['Top two'].output.main.map((item) => item.json.name)).toEqual(['c', 'a']);
    expect(firstJson(execution.output)).toEqual({ total: 8 });
  });

  async function runAggregate(items: unknown[], config: Record<string, unknown>) {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ items }) });
    const split = makeNode('core.splitOut', 'Split', { field: '{{ $json.items }}' });
    const aggregate = makeNode('core.aggregate', 'Aggregate', { outputField: 'result', ...config });
    const execution = await runWorkflow(
      makeWorkflow('Aggregate', [trigger, split, aggregate], [link(trigger, split), link(split, aggregate)]),
    );
    expect(execution.status).toBe('success');
    return firstJson(execution.output).result;
  }

  it('supports all aggregate modes', async () => {
    expect(await runAggregate(['a', 'b', 'c'], { mode: 'collect' })).toEqual([
      { value: 'a' },
      { value: 'b' },
      { value: 'c' },
    ]);
    expect(await runAggregate(['a', 'b', 'c'], { mode: 'count' })).toBe(3);
    expect(await runAggregate([1, 2, 3, 4], { mode: 'sum', valueExpression: '{{ $json.value }}' })).toBe(10);
    expect(await runAggregate(['a', 'b', 'c'], { mode: 'join', valueExpression: '{{ $json.value }}', separator: ' | ' })).toBe(
      'a | b | c',
    );

    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"items":["a","b","c"]}' });
    const split = makeNode('core.splitOut', 'Split', { field: '{{ $json.items }}' });
    const first = makeNode('core.aggregate', 'First', { mode: 'first', outputField: 'result' });
    const firstRun = await runWorkflow(
      makeWorkflow('First', [trigger, split, first], [link(trigger, split), link(split, first)]),
    );
    expect(firstRun.status).toBe('success');
    expect(firstJson(firstRun.output)).toEqual({ value: 'a' });
  });

  it('limits from the end and sorts ascending', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"items":[3,1,4,2]}' });
    const split = makeNode('core.splitOut', 'Split', { field: '{{ $json.items }}' });
    const sort = makeNode('core.sort', 'Sort', { field: '{{ $json.value }}', order: 'asc' });
    const limit = makeNode('core.limit', 'Last two', { max: 2, from: 'last' });
    const execution = await runWorkflow(
      makeWorkflow('Ascending', [trigger, split, sort, limit], [link(trigger, split), link(split, sort), link(sort, limit)]),
    );
    expect(execution.status).toBe('success');
    expect(execution.output.map((item) => item.json.value)).toEqual([3, 4]);
  });

  it('merges by append and by position', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Two items', { code: 'return [{v: 1}, {v: 2}];' });
    const append = makeNode('core.merge', 'Append', { mode: 'append' });
    const appendRun = await runWorkflow(
      makeWorkflow('Append', [trigger, code, append], [
        link(trigger, code),
        link(code, append, 'main', 'input1'),
        link(code, append, 'main', 'input2'),
      ]),
    );
    expect(appendRun.status).toBe('success');
    expect(appendRun.output.map((item) => item.json.v)).toEqual([1, 2, 1, 2]);

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code2 = makeNode('core.code', 'Kinds', { code: "return [{kind:'x', v: 1}, {kind:'y', v: 2}];" });
    const gate = makeNode('logic.if', 'Is x', {
      conditions: [{ left: '{{ $json.kind }}', operator: 'equals', right: 'x' }],
    });
    const left = makeNode('core.set', 'Left', { fields: [{ name: 't', value: 'T' }] });
    const right = makeNode('core.set', 'Right', { fields: [{ name: 'f', value: 'F' }] });
    const combine = makeNode('core.merge', 'Combine', { mode: 'combineByPosition' });
    const combineRun = await runWorkflow(
      makeWorkflow('Combine', [trigger2, code2, gate, left, right, combine], [
        link(trigger2, code2),
        link(code2, gate),
        link(gate, left, 'true'),
        link(gate, right, 'false'),
        link(left, combine, 'main', 'input1'),
        link(right, combine, 'main', 'input2'),
      ]),
    );
    expect(combineRun.status).toBe('success');
    expect(combineRun.output).toHaveLength(1);
    expect(combineRun.output[0].json).toEqual({ kind: 'y', v: 2, t: 'T', f: 'F' });
  });

  it('parses and stringifies JSON values', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"payload":"{\\"name\\":\\"Maya\\",\\"n\\":3}"}',
    });
    const parse = makeNode('core.json', 'Parse', { mode: 'parse', value: '{{ $json.payload }}', outputField: 'data' });
    const stringify = makeNode('core.json', 'Stringify', {
      mode: 'stringify',
      value: '{{ $json.data }}',
      outputField: 'encoded',
    });
    const execution = await runWorkflow(
      makeWorkflow('JSON', [trigger, parse, stringify], [link(trigger, parse), link(parse, stringify)]),
    );
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.data).toEqual({ name: 'Maya', n: 3 });
    expect(json.encoded).toBe('{"name":"Maya","n":3}');
  });
});

describe('runWorkflow: code node', () => {
  it('runs once for all items, allows await, and captures console logs', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"hello","n":2}' });
    const code = makeNode('core.code', 'Uppercase', {
      mode: 'all',
      code:
        "console.log('items', $input.all().length);\nawait Promise.resolve();\nreturn $input.all().map((item) => ({ ...item.json, upper: String(item.json.message).toUpperCase() }));",
    });
    const execution = await runWorkflow(
      makeWorkflow('Code all', [trigger, code], [link(trigger, code)]),
    );
    expect(execution.status).toBe('success');
    expect(firstJson(execution.output)).toEqual({ message: 'hello', n: 2, upper: 'HELLO' });
    expect(execution.steps[1].logs).toEqual(['items 1']);
  });

  it('runs once per item, supports arrays, and preserves items on undefined', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"n":2}' });
    const code = makeNode('core.code', 'Double', {
      mode: 'each',
      code: "console.warn('n', $json.n);\nreturn { doubled: $json.n * 2 };",
    });
    const run = await runWorkflow(makeWorkflow('Code each', [trigger, code], [link(trigger, code)]));
    expect(run.status).toBe('success');
    expect(firstJson(run.output)).toEqual({ doubled: 4 });
    expect(run.steps[1].logs).toEqual(['[warn] n 2']);

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{"n":5}' });
    const multi = makeNode('core.code', 'Explode', {
      mode: 'each',
      code: 'return [{ v: $json.n }, { v: $json.n + 1 }];',
    });
    const multiRun = await runWorkflow(makeWorkflow('Code explode', [trigger2, multi], [link(trigger2, multi)]));
    expect(multiRun.status).toBe('success');
    expect(multiRun.output.map((item) => item.json.v)).toEqual([5, 6]);

    const trigger3 = makeNode('trigger.manual', 'Start', { samplePayload: '{"keep":true}' });
    const unchanged = makeNode('core.code', 'Noop', { mode: 'each', code: 'if ($json.keep) return undefined;' });
    const keepRun = await runWorkflow(
      makeWorkflow('Code keep', [trigger3, unchanged], [link(trigger3, unchanged)]),
    );
    expect(firstJson(keepRun.output)).toEqual({ keep: true });
  });

  it('reports syntax and runtime errors clearly', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const syntax = makeNode('core.code', 'Syntax', { code: 'return (' });
    const syntaxRun = await runWorkflow(makeWorkflow('Syntax', [trigger, syntax], [link(trigger, syntax)]));
    expect(syntaxRun.status).toBe('error');
    expect(syntaxRun.error).toMatch(/Syntax: Code has a syntax error/);

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const boom = makeNode('core.code', 'Boom', { code: "throw new Error('boom');" });
    const boomRun = await runWorkflow(makeWorkflow('Boom', [trigger2, boom], [link(trigger2, boom)]));
    expect(boomRun.status).toBe('error');
    expect(boomRun.error).toMatch(/Boom: Code failed: boom/);
  });
});

describe('runWorkflow: HTTP node', () => {
  it('builds URL, query, headers, credential headers, and JSON body', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"id":7,"name":"Ada","count":4,"query":"hello"}',
    });
    const http = makeNode('core.http', 'Call API', {
      method: 'POST',
      url: 'https://api.example.test/v1/users/{{ $json.id }}',
      headers: [
        { name: 'X-Trace', value: 'trace-{{ $json.id }}' },
        { name: 'X-Secret', value: 'override' },
      ],
      query: [
        { name: 'q', value: '{{ $json.query }}' },
        { name: 'empty', value: '{{ $json.missing }}' },
      ],
      bodyType: 'json',
      body: '{"name":"{{ $json.name }}","count":{{ $json.count }}}',
      credentialId: 'cred_http',
      timeout: 15,
    });
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return jsonResponse({ id: 7, ok: true }, 201, 'Created');
    }) as typeof fetch;

    const execution = await runWorkflow(
      makeWorkflow('HTTP', [trigger, http], [link(trigger, http)]),
      {
        fetchImpl,
        credentials: {
          cred_http: {
            id: 'cred_http',
            name: 'API auth',
            type: 'http',
            data: { headers: { Authorization: 'Bearer secret', 'X-Secret': 'from-cred', 'X-Cred': 'yes' } },
          },
        },
      },
    );

    expect(execution.status).toBe('success');
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.example.test/v1/users/7');
    expect(url.searchParams.get('q')).toBe('hello');
    expect(url.searchParams.get('empty')).toBe('');
    expect(calls[0].init?.method).toBe('POST');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret');
    expect(headers['X-Cred']).toBe('yes');
    expect(headers['X-Secret']).toBe('override');
    expect(headers['X-Trace']).toBe('trace-7');
    expect(headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ name: 'Ada', count: 4 });
    expect(firstJson(execution.output)).toEqual({ id: 7, ok: true, _http: { statusCode: 201 } });
  });

  it('wraps array responses under data', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const http = makeNode('core.http', 'List', { method: 'GET', url: 'https://api.example.test/list' });
    const fetchImpl = (async () => jsonResponse([1, 2, 3])) as typeof fetch;
    const execution = await runWorkflow(makeWorkflow('HTTP array', [trigger, http], [link(trigger, http)]), { fetchImpl });
    expect(execution.status).toBe('success');
    expect(firstJson(execution.output)).toEqual({ data: [1, 2, 3], _http: { statusCode: 200 } });
  });

  it('encodes form bodies', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
    const http = makeNode('core.http', 'Form', {
      method: 'POST',
      url: 'https://api.example.test/form',
      bodyType: 'form',
      body: '{"name":"{{ $json.name }}","role":"builder"}',
    });
    let captured: RequestInit | undefined;
    const fetchImpl = (async (_input: unknown, init?: RequestInit) => {
      captured = init;
      return jsonResponse({ ok: true });
    }) as typeof fetch;
    const execution = await runWorkflow(makeWorkflow('Form', [trigger, http], [link(trigger, http)]), { fetchImpl });
    expect(execution.status).toBe('success');
    expect(captured?.body).toBe('name=Ada&role=builder');
    expect((captured?.headers as Record<string, string>)['Content-Type']).toMatch(/application\/x-www-form-urlencoded/);
  });

  it('reports HTTP errors, network failures, and missing credentials', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const failing = makeNode('core.http', 'Call API', { url: 'https://api.example.test/fail' });
    const wf = makeWorkflow('HTTP fail', [trigger, failing], [link(trigger, failing)]);

    const httpError = (async () => jsonResponse({ error: 'nope' }, 422, 'Unprocessable Entity')) as typeof fetch;
    const errorRun = await runWorkflow(wf, { fetchImpl: httpError });
    expect(errorRun.status).toBe('error');
    expect(errorRun.error).toMatch(/Call API: HTTP 422 Unprocessable Entity: \{"error":"nope"\}/);
    expect(errorRun.steps[1].status).toBe('error');

    const offline = (async () => {
      throw new TypeError('socket closed');
    }) as unknown as typeof fetch;
    const offlineRun = await runWorkflow(wf, { fetchImpl: offline });
    expect(offlineRun.status).toBe('error');
    expect(offlineRun.error).toMatch(/HTTP GET api\.example\.test failed: socket closed/);

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const missingCred = makeNode('core.http', 'Protected', {
      url: 'https://api.example.test/protected',
      credentialId: 'cred_missing',
    });
    const credRun = await runWorkflow(
      makeWorkflow('HTTP cred', [trigger2, missingCred], [link(trigger2, missingCred)]),
      { fetchImpl: jsonResponse as unknown as typeof fetch },
    );
    expect(credRun.status).toBe('error');
    expect(credRun.error).toMatch(/Connection not found for "Protected"/);
  });

  it('rejects a JSON body that is not valid JSON', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const http = makeNode('core.http', 'Bad body', {
      method: 'POST',
      url: 'https://api.example.test/bad',
      bodyType: 'json',
      body: '{oops}',
    });
    const fetchImpl = (async () => jsonResponse({})) as typeof fetch;
    const execution = await runWorkflow(makeWorkflow('Bad body', [trigger, http], [link(trigger, http)]), { fetchImpl });
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/HTTP JSON body is not valid JSON/);
  });
});

describe('runWorkflow: wait, errors, disabled nodes, and graph guards', () => {
  it('waits for the configured time and caps it at 60 seconds', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"go":true}' });
    const wait = makeNode('core.wait', 'Hold', { seconds: 100 });
    const calls: number[] = [];
    const execution = await runWorkflow(makeWorkflow('Wait', [trigger, wait], [link(trigger, wait)]), {
      sleep: async (ms) => {
        calls.push(ms);
      },
    });
    expect(execution.status).toBe('success');
    expect(calls).toEqual([60000]);
    expect(firstJson(execution.output)).toEqual({ go: true });
  });

  it('stops at the failing node by default', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
    const explode = makeNode('core.set', 'Explode', {
      fields: [{ name: 'x', value: '{{ $json.missing.deep }}' }],
    });
    const after = makeNode('core.set', 'After', { fields: [{ name: 'y', value: 1 }] });
    const execution = await runWorkflow(
      makeWorkflow('Stop', [trigger, explode, after], [link(trigger, explode), link(explode, after)]),
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/^Explode: Expression error/);
    expect(execution.steps.map((step) => step.status)).toEqual(['success', 'error']);
    expect(execution.output).toEqual([]);
  });

  it('continues with error items when errorMode is continue', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
    const explode = makeNode('core.set', 'Explode', {
      fields: [{ name: 'x', value: '{{ $json.missing.deep }}' }],
    });
    const after = makeNode('core.set', 'Recover', { fields: [{ name: 'recovered', value: 'yes' }] });
    const execution = await runWorkflow(
      makeWorkflow(
        'Continue',
        [trigger, explode, after],
        [link(trigger, explode), link(explode, after)],
        { errorMode: 'continue' },
      ),
    );
    expect(execution.status).toBe('success');
    expect(execution.error).toBeUndefined();
    expect(execution.steps.map((step) => step.status)).toEqual(['success', 'error', 'success']);
    const json = firstJson(execution.output);
    expect(String(json.error)).toMatch(/Expression error/);
    expect(json.recovered).toBe('yes');
    expect(json.name).toBe('Ada');
  });

  it('passes items through disabled nodes', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"hi"}' });
    const disabled = makeNode(
      'core.set',
      'Turned off',
      { fields: [{ name: 'x', value: 'should not appear' }] },
      { disabled: true },
    );
    const after = makeNode('core.set', 'After', { fields: [{ name: 'y', value: 'done' }] });
    const execution = await runWorkflow(
      makeWorkflow('Disabled', [trigger, disabled, after], [link(trigger, disabled), link(disabled, after)]),
    );
    expect(execution.status).toBe('success');
    expect(execution.steps.map((step) => `${step.nodeName}:${step.status}`)).toEqual([
      'Start:success',
      'Turned off:skipped',
      'After:success',
    ]);
    const json = firstJson(execution.output);
    expect(json).toEqual({ message: 'hi', y: 'done' });
  });

  it('detects loops, unknown nodes, and empty workflows', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const a = makeNode('core.set', 'A', { fields: [{ name: 'a', value: 1 }] });
    const b = makeNode('core.set', 'B', { fields: [{ name: 'b', value: 1 }] });
    const loop = await runWorkflow(
      makeWorkflow('Loop', [trigger, a, b], [link(trigger, a), link(a, b), link(b, a)]),
    );
    expect(loop.status).toBe('error');
    expect(loop.error).toMatch(/has a loop/);
    expect(loop.steps).toEqual([]);

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const mystery: WorkflowNode = {
      id: 'mystery',
      type: 'mystery.node',
      name: 'Mystery',
      position: { x: 0, y: 0 },
      config: {},
    };
    const unknown = await runWorkflow(
      makeWorkflow('Unknown', [trigger2, mystery], [link(trigger2, mystery)]),
    );
    expect(unknown.status).toBe('error');
    expect(unknown.error).toMatch(/Mystery: Unknown node type "mystery\.node"/);

    const empty = await runWorkflow(makeWorkflow('Empty', [], []));
    expect(empty.status).toBe('error');
    expect(empty.error).toMatch(/no nodes/);
  });

  it('starts from a specific non-trigger node and ignores disconnected nodes', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ignored"}' });
    const a = makeNode('core.set', 'A', { fields: [{ name: 'stage', value: 'A' }] });
    const b = makeNode('core.set', 'B', { fields: [{ name: 'stage', value: 'B' }] });
    const disconnected = makeNode('core.set', 'Island', { fields: [{ name: 'c', value: true }] });
    const wf = makeWorkflow(
      'Partial',
      [trigger, a, b, disconnected],
      [link(trigger, a), link(a, b)],
    );
    const execution = await runWorkflow(wf, { startNodeId: a.id, triggerData: { name: 'Injected' } });
    expect(execution.status).toBe('success');
    expect(execution.steps.map((step) => step.nodeName)).toEqual(['A', 'B']);
    expect(firstJson(execution.output)).toEqual({ name: 'Injected', stage: 'B' });
    expect(firstJson(execution.output)).not.toHaveProperty('c');

    const missing = await runWorkflow(wf, { startNodeId: 'does_not_exist' });
    expect(missing.status).toBe('error');
    expect(missing.error).toMatch(/Start node "does_not_exist" was not found/);
  });
});

describe('runWorkflow: AI demo nodes', () => {
  it('extracts requested fields, coerces numbers, and respects the schema', async () => {
    const message =
      'Name: Maya Chen\nEmail: maya@northwind.co\nCompany: Northwind Labs\nBudget: $24,000\nPriority: high';
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ message }) });
    const extract = makeNode('ai.extract', 'Extract', {
      text: '{{ $json.message }}',
      schema: 'name, email, company, priority',
      outputField: 'data',
      provider: 'demo',
    });
    const execution = await runWorkflow(
      makeWorkflow('Extract', [trigger, extract], [link(trigger, extract)]),
    );
    expect(execution.status).toBe('success');
    const first = firstJson(execution.output);
    expect(first.data).toEqual({
      name: 'Maya Chen',
      email: 'maya@northwind.co',
      company: 'Northwind Labs',
      priority: 'high',
    });
    expect(first.data).not.toHaveProperty('budget');

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ message }) });
    const extract2 = makeNode('ai.extract', 'Extract budget', {
      text: '{{ $json.message }}',
      schema: 'name, budget, priority',
      outputField: 'lead',
      provider: 'demo',
    });
    const run2 = await runWorkflow(makeWorkflow('Extract 2', [trigger2, extract2], [link(trigger2, extract2)]));
    expect(run2.status).toBe('success');
    expect(firstJson(run2.output).lead).toEqual({ name: 'Maya Chen', budget: 24000, priority: 'high' });
  });

  async function classify(text: string, categories = 'urgent, billing, general') {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ message: text }) });
    const classifier = makeNode('ai.classify', 'Classify', {
      text: '{{ $json.message }}',
      categories,
      outputField: 'category',
      provider: 'demo',
    });
    const execution = await runWorkflow(
      makeWorkflow('Classify', [trigger, classifier], [link(trigger, classifier)]),
    );
    expect(execution.status).toBe('success');
    return firstJson(execution.output);
  }

  it('classifies with deterministic keyword scoring', async () => {
    const urgent = await classify(
      'I was charged twice and now my whole team is locked out. This is urgent — please help today.',
    );
    expect(urgent.category).toBe('urgent');
    expect(Number(urgent.confidence)).toBeGreaterThanOrEqual(0.55);
    expect(Number(urgent.confidence)).toBeLessThanOrEqual(0.95);
    expect(String(urgent.reason)).toMatch(/^Demo classifier:/);

    const billing = await classify('Please send my invoice and process a refund.');
    expect(billing.category).toBe('billing');

    const general = await classify('Just saying hello, I have a question about a feature request.');
    expect(general.category).toBe('general');

    const custom = await classify('I want to reset my password', 'reset, sales, other');
    expect(['reset', 'sales', 'other']).toContain(custom.category);
    expect(custom.category).toBe('reset');
  });

  async function sentiment(text: string) {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ message: text }) });
    const node = makeNode('ai.sentiment', 'Read mood', {
      text: '{{ $json.message }}',
      outputField: 'sentiment',
      provider: 'demo',
    });
    const execution = await runWorkflow(makeWorkflow('Sentiment', [trigger, node], [link(trigger, node)]));
    expect(execution.status).toBe('success');
    return firstJson(execution.output);
  }

  it('scores positive, neutral, and negative sentiment', async () => {
    const positive = await sentiment('I love this, thank you so much!');
    expect(positive.sentiment).toBe('positive');
    expect(Number(positive.score)).toBeGreaterThan(0);

    const negative = await sentiment('This is terrible and broken, I hate it.');
    expect(negative.sentiment).toBe('negative');
    expect(Number(negative.score)).toBeLessThan(0);

    const neutral = await sentiment('The package arrived on Tuesday.');
    expect(neutral.sentiment).toBe('neutral');
    expect(neutral.score).toBe(0);
  });

  it('is honest in Demo AI translate mode and reports configuration errors', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"Hello world"}' });
    const translate = makeNode('ai.translate', 'Translate', {
      text: '{{ $json.message }}',
      targetLanguage: 'French',
      outputField: 'translation',
      provider: 'demo',
    });
    const execution = await runWorkflow(
      makeWorkflow('Translate', [trigger, translate], [link(trigger, translate)]),
    );
    expect(execution.status).toBe('success');
    const translation = String(firstJson(execution.output).translation);
    expect(translation).toMatch(/French/);
    expect(translation).toContain('Hello world');
    expect(translation).toMatch(/Connect Ollama/);

    const trigger2 = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"Hi"}' });
    const badProvider = makeNode('ai.agent', 'Bad provider', { provider: 'mystery', prompt: 'Say hi' });
    const badRun = await runWorkflow(
      makeWorkflow('Bad provider', [trigger2, badProvider], [link(trigger2, badProvider)]),
    );
    expect(badRun.status).toBe('error');
    expect(badRun.error).toMatch(/Unknown AI provider "mystery"/);

    const trigger3 = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"Hi"}' });
    const missingCred = makeNode('ai.agent', 'No connection', {
      provider: 'openai',
      credentialId: 'cred_missing',
      prompt: 'Say hi',
    });
    const missingRun = await runWorkflow(
      makeWorkflow('Missing credential', [trigger3, missingCred], [link(trigger3, missingCred)]),
    );
    expect(missingRun.status).toBe('error');
    expect(missingRun.error).toMatch(/Connection not found for "No connection"/);
  });

  it('summarizes offline within the word limit', async () => {
    const text =
      'Remote teams do their best work when meetings have a clear owner and a written outcome. Async updates give quiet teammates a way to contribute before the call. The best teams treat documents as the source of truth, then use meetings only for decisions that need a live conversation.';
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ article: text }) });
    const summarize = makeNode('ai.summarize', 'Summarize', {
      text: '{{ $json.article }}',
      maxWords: 20,
      outputField: 'summary',
      provider: 'demo',
    });
    const execution = await runWorkflow(
      makeWorkflow('Summarize', [trigger, summarize], [link(trigger, summarize)]),
    );
    expect(execution.status).toBe('success');
    const summary = String(firstJson(execution.output).summary);
    expect(summary.length).toBeGreaterThan(10);
    expect(summary.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(20);
  });
});

describe('shipped templates run end to end in demo mode', () => {
  it('AI Lead Qualifier: qualified lead gets a personal reply', async () => {
    const execution = await runWorkflow(templateWorkflow('lead-qualifier'));
    expect(execution.status).toBe('success');
    expect(execution.error).toBeUndefined();
    expect(execution.output).toHaveLength(1);
    const json = firstJson(execution.output);
    expect(json.status).toBe('qualified');
    expect(json.owner).toBe('Growth team');
    expect(json.data).toMatchObject({
      name: 'Maya Chen',
      email: 'maya@northwind.co',
      company: 'Northwind Labs',
      budget: 24000,
      timeline: '3 weeks',
    });
    const reply = String(json.reply);
    expect(reply).toContain('Maya');
    expect(reply).toContain('Northwind Labs');
    expect(reply).toContain('3 weeks');
    expect(reply).toMatch(/20-minute call/);
    expect(reply).not.toMatch(/\[Name\]|\[Company\]/);

    const byName = Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
    expect(byName['Nurture'].status).toBe('skipped');
    expect(byName['Mark qualified'].status).toBe('success');
  });

  it('AI Lead Qualifier: a smaller lead goes to nurture', async () => {
    const execution = await runWorkflow(templateWorkflow('lead-qualifier'), {
      triggerData: {
        message:
          'Name: Sam Rivera\nEmail: sam@smallco.io\nCompany: Small Co\nBudget: 4000\nTimeline: 6 months\nNeed: tidy up a messy inbox',
      },
    });
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.status).toBe('nurture');
    expect(String(json.reply)).toContain('Sam Rivera');
    const byName = Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
    expect(byName['Draft outreach'].status).toBe('skipped');
    expect(byName['Mark qualified'].status).toBe('skipped');
  });

  it('Support Ticket Triage: urgent ticket escalates with a drafted apology', async () => {
    const execution = await runWorkflow(templateWorkflow('support-triage'), { mode: 'webhook' });
    expect(execution.status).toBe('success');
    expect(execution.output).toHaveLength(1);
    const json = firstJson(execution.output);
    expect(json.category).toBe('urgent');
    expect(json.priority).toBe('P1');
    expect(json.status).toBe('escalated');
    expect(json.owner).toBe('On-call support');
    const reply = String(json.reply);
    expect(reply).toContain('Jordan');
    expect(reply).toMatch(/billing lead/i);
    expect(reply).not.toMatch(/\[Name\]/);

    const byName = Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
    expect(byName['Billing queue'].status).toBe('skipped');
    expect(byName['General queue'].status).toBe('skipped');
    expect(byName['Needs review'].status).toBe('skipped');
  });

  it('Daily Signal: fetches stories through HTTP and Code, then writes a brief', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/topstories.json')) return jsonResponse([101, 102, 103, 104, 105]);
      const match = /\/item\/(\d+)\.json/.exec(url);
      if (match) {
        const id = Number(match[1]);
        return jsonResponse({ id, title: `Story ${id}`, url: `https://example.test/${id}`, score: id - 100 });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    const execution = await runWorkflow(templateWorkflow('daily-signal'), {
      mode: 'schedule',
      fetchImpl,
    });
    expect(execution.status).toBe('success');
    expect(execution.error).toBeUndefined();
    expect(urls[0]).toMatch(/topstories\.json$/);
    expect(urls).toHaveLength(4);
    expect(execution.output).toHaveLength(1);
    const json = firstJson(execution.output);
    expect(Array.isArray(json.stories)).toBe(true);
    expect(json.stories as unknown[]).toHaveLength(3);
    const brief = String(json.brief);
    expect(brief).toContain('Story 101');
    expect(brief).toContain('Story 102');
    expect(brief).toContain('Story 103');
    expect(json.digest).toBe(brief);
    expect(json.edition).toBe('Daily Signal');
  });

  it('Content Repurposer: summarizes and writes a social post', async () => {
    const execution = await runWorkflow(templateWorkflow('content-repurposer'));
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.format).toBe('LinkedIn post');
    expect(json.status).toBe('ready');
    const summary = String(json.summary);
    expect(summary.length).toBeGreaterThan(20);
    expect(summary.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(45);
    const post = String(json.post);
    expect(post.length).toBeGreaterThan(60);
    expect(post).toContain('•');
    expect(post).toMatch(/\?/);
    expect(post).not.toMatch(/\[[A-Za-z ]+\]/);
  });

  it('Invoice Approver: amounts over 2,500 need manual approval', async () => {
    const execution = await runWorkflow(templateWorkflow('invoice-approver'));
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.data).toMatchObject({
      vendor: 'Northwind Studio',
      invoice: 'INV-2048',
      amount: 4800,
      category: 'Design',
    });
    expect(json.decision).toBe('manual approval');
    expect(json.approver).toBe('Finance lead');
    const byName = Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
    expect(byName['Auto-approve'].status).toBe('skipped');

    const smallRun = await runWorkflow(templateWorkflow('invoice-approver'), {
      triggerData: {
        message: 'Vendor: Tiny Tools\nInvoice: INV-1\nAmount: 250\nDue: 2027-02-01\nCategory: Software',
      },
    });
    expect(smallRun.status).toBe('success');
    const small = firstJson(smallRun.output);
    expect(small.decision).toBe('auto-approved');
    expect(small.status).toBe('scheduled for payment');
  });

  it('Meeting Follow-up: turns notes into a recap email with owners', async () => {
    const execution = await runWorkflow(templateWorkflow('meeting-followup'));
    expect(execution.status).toBe('success');
    const json = firstJson(execution.output);
    expect(json.status).toBe('draft ready');
    expect(json.subject).toBe('Recap and next steps');
    const email = String(json.email);
    expect(email).toMatch(/Hi Maya, Jordan, and Sam/);
    expect(email).toContain('Jordan will finish the email sequence by Tuesday');
    expect(email).toContain('Sam will review the pricing copy');
    expect(email).toContain('•');
    expect(email).not.toMatch(/\[Your name\]|\[Name\]/);
  });
});
