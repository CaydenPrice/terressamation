import { describe, expect, it } from 'vitest';
import type { Item, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { describeNode, getNodeType, matchesNodeSearch, NODE_TYPES } from '../shared/catalog';
import { getNodeDoc } from '../shared/node-docs';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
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
  };
}

function link(source: WorkflowNode, target: WorkflowNode, sourceHandle = 'main', targetHandle = 'main'): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle, targetHandle };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_logic',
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

describe('new logic nodes', () => {
  it('registers all new logic nodes with docs, summaries, and search support', () => {
    const types = NODE_TYPES.map((def) => def.type);
    for (const type of [
      'logic.noop',
      'logic.chance',
      'logic.errorCheck',
      'logic.compare',
      'logic.waitUntil',
      'logic.lookup',
      'logic.timeWindow',
      'logic.topPerGroup',
      'logic.firstValue',
    ]) {
      expect(types).toContain(type);
      expect(getNodeDoc(type), `docs for ${type}`).toBeTruthy();
      const def = getNodeType(type)!;
      expect(def.category).toBe('logic');
      expect(describeNode(makeNode(type, 'Step')).length).toBeGreaterThan(1);
    }
    expect(describeNode(makeNode('logic.chance', 'Coin', { percent: 25 }))).toBe('25% chance');
    expect(describeNode(makeNode('logic.compare', 'Diff', { key1: '{{ $json.email }}' }))).toContain('email');
    expect(describeNode(makeNode('core.merge', 'Join', { mode: 'combineByKey' }))).toContain('Match by');
    // Search now looks at field labels and help, so task words find logic nodes.
    expect(matchesNodeSearch(getNodeType('logic.errorCheck')!, 'error field')).toBe(true);
    expect(matchesNodeSearch(getNodeType('logic.chance')!, 'random')).toBe(true);
    expect(matchesNodeSearch(getNodeType('logic.lookup')!, 'dictionary')).toBe(true);
    expect(matchesNodeSearch(getNodeType('logic.timeWindow')!, 'business hours')).toBe(true);
    expect(matchesNodeSearch(getNodeType('logic.topPerGroup')!, 'per group')).toBe(true);
    expect(matchesNodeSearch(getNodeType('logic.firstValue')!, 'coalesce')).toBe(true);
    expect(describeNode(makeNode('logic.lookup', 'Lookup')).length).toBeGreaterThan(1);
    expect(describeNode(makeNode('logic.lookup', 'Lookup'))).toContain('label');
    expect(describeNode(makeNode('logic.timeWindow', 'Hours'))).toContain('09:00');
    expect(describeNode(makeNode('logic.topPerGroup', 'Top', { max: 3 }))).toBe('Top 3 per {{ $json.customer }}');
    expect(describeNode(makeNode('logic.firstValue', 'First'))).toBe('First {{ $json.email }} → value');
  });

  it('passes items through unchanged with Do Nothing', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
    const noop = makeNode('logic.noop', 'Pass');
    const after = makeNode('core.set', 'After', { fields: [{ name: 'seen', value: 'yes' }] });
    const execution = await runWorkflow(
      makeWorkflow('Noop', [trigger, noop, after], [link(trigger, noop), link(noop, after)]),
    );
    expect(execution.status).toBe('success');
    expect(execution.output).toEqual([{ json: { name: 'Ada', seen: 'yes' } }]);
  });

  it('splits items by chance and respects 0 and 100 percent', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{id:1},{id:2},{id:3},{id:4},{id:5}];',
    });
    const allTrue = makeNode('logic.chance', 'Always', { percent: 100 });
    const execution = await runWorkflow(
      makeWorkflow('Chance 100', [trigger, code, allTrue], [link(trigger, code), link(code, allTrue)]),
    );
    expect(execution.status).toBe('success');
    const step = stepFor(execution, allTrue.id);
    expect(step.output.true?.length).toBe(5);
    expect(step.output.false ?? []).toEqual([]);

    const allFalse = makeNode('logic.chance', 'Never', { percent: 0 });
    const execution2 = await runWorkflow(
      makeWorkflow('Chance 0', [trigger, code, allFalse], [link(trigger, code), link(code, allFalse)]),
    );
    const step2 = stepFor(execution2, allFalse.id);
    expect(step2.output.true ?? []).toEqual([]);
    expect(step2.output.false?.length).toBe(5);
  });

  it('routes items that have an error value to the error output', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{id:1},{id:2,error:"Network failed"},{id:3,error:""}];',
    });
    const check = makeNode('logic.errorCheck', 'Check');
    const execution = await runWorkflow(
      makeWorkflow('Errors', [trigger, code, check], [link(trigger, code), link(code, check)]),
    );
    const step = stepFor(execution, check.id);
    expect(step.output.error?.map((item) => (item.json as { id: number }).id)).toEqual([2]);
    expect(step.output.ok?.map((item) => (item.json as { id: number }).id)).toEqual([1, 3]);
  });

  it('compares two lists by key and reports each group', async () => {
    const compare = makeNode('logic.compare', 'Compare', {
      key1: '{{ $json.id }}',
      key2: '{{ $json.id }}',
    });
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{side:"a",id:1,name:"Ada"},{side:"b",id:2},{side:"a",id:2,label:"x"},{side:"a",id:3,name:"Cy"},{side:"b",id:4}];',
    });
    const gate = makeNode('logic.if', 'Split sides', {
      conditions: [{ left: '{{ $json.side }}', operator: 'equals', right: 'a' }],
    });
    const execution = await runWorkflow(
      makeWorkflow('Compare', [trigger, code, gate, compare], [
        link(trigger, code),
        link(code, gate),
        link(gate, compare, 'true', 'input1'),
        link(gate, compare, 'false', 'input2'),
      ]),
    );
    expect(execution.status).toBe('success');
    const step = stepFor(execution, compare.id);
    expect((step.output.onlyInFirst ?? []).map((item: Item) => item.json.id)).toEqual([1, 3]);
    expect((step.output.onlyInSecond ?? []).map((item: Item) => item.json.id)).toEqual([4]);
    expect((step.output.same ?? []).map((item: Item) => item.json.id)).toEqual([2]);
  });

  it('compares whole items when both match fields are empty', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{side:"a",a:1},{side:"b",a:2},{side:"a",a:2},{side:"b",a:3}];',
    });
    const gate = makeNode('logic.if', 'Split sides', {
      conditions: [{ left: '{{ $json.side }}', operator: 'equals', right: 'a' }],
    });
    const compare = makeNode('logic.compare', 'Compare', { key1: '', key2: '' });
    const cleanA = makeNode('core.set', 'Keep a only', {
      fields: [{ name: 'a', value: '{{ $json.a }}' }],
      includeOtherFields: false,
    });
    const cleanB = makeNode('core.set', 'Keep a only B', {
      fields: [{ name: 'a', value: '{{ $json.a }}' }],
      includeOtherFields: false,
    });
    const execution = await runWorkflow(
      makeWorkflow('Compare whole', [trigger, code, gate, cleanA, cleanB, compare], [
        link(trigger, code),
        link(code, gate),
        link(gate, cleanA, 'true'),
        link(gate, cleanB, 'false'),
        link(cleanA, compare, 'main', 'input1'),
        link(cleanB, compare, 'main', 'input2'),
      ]),
    );
    const step = stepFor(execution, compare.id);
    expect((step.output.same ?? []).map((item: Item) => item.json)).toEqual([{ a: 2 }]);
    expect((step.output.onlyInFirst ?? []).map((item: Item) => item.json.a)).toEqual([1]);
    expect((step.output.onlyInSecond ?? []).map((item: Item) => item.json.a)).toEqual([3]);
  });

  it('waits until a future time and skips the wait for past times', async () => {
    const waits: number[] = [];
    const future = new Date(Date.now() + 5000).toISOString();
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: `{"sendAt":"${future}"}`,
    });
    const waitUntil = makeNode('logic.waitUntil', 'Wait', { until: '{{ $json.sendAt }}', maxSeconds: 60 });
    const execution = await runWorkflow(
      makeWorkflow('Wait future', [trigger, waitUntil], [link(trigger, waitUntil)]),
      { sleep: async (ms) => { waits.push(ms); } },
    );
    expect(execution.status).toBe('success');
    expect(waits.length).toBe(1);
    expect(waits[0]).toBeGreaterThan(0);
    expect(waits[0]).toBeLessThanOrEqual(5000);

    const pastTrigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"sendAt":"2020-01-01T00:00:00Z"}',
    });
    const pastWait = makeNode('logic.waitUntil', 'Wait', { until: '{{ $json.sendAt }}', maxSeconds: 60 });
    const pastExecution = await runWorkflow(
      makeWorkflow('Wait past', [pastTrigger, pastWait], [link(pastTrigger, pastWait)]),
      { sleep: async (ms) => { waits.push(ms); } },
    );
    expect(pastExecution.status).toBe('success');
    expect(waits.length).toBe(1);
  });

  it('fails with clear messages for bad or too-long Wait Until times', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"sendAt":"soon"}' });
    const bad = makeNode('logic.waitUntil', 'Wait', { until: '{{ $json.sendAt }}' });
    const badExecution = await runWorkflow(
      makeWorkflow('Bad time', [trigger, bad], [link(trigger, bad)]),
    );
    expect(badExecution.status).toBe('error');
    expect(badExecution.error).toMatch(/could not read a time/);

    const farTrigger = makeNode('trigger.manual', 'Start', {
      samplePayload: `{"sendAt":"${new Date(Date.now() + 3600_000).toISOString()}"}`,
    });
    const far = makeNode('logic.waitUntil', 'Wait', { until: '{{ $json.sendAt }}', maxSeconds: 10 });
    const farExecution = await runWorkflow(
      makeWorkflow('Far time', [farTrigger, far], [link(farTrigger, far)]),
      { sleep: async () => {} },
    );
    expect(farExecution.status).toBe('error');
    expect(farExecution.error).toMatch(/longest wait is 10 seconds/);
  });

  it('merges two lists by a matching key', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{side:"a",id:1,name:"Ada"},{side:"b",id:2,plan:"pro"},{side:"a",id:2,name:"Bo"},{side:"b",id:3,plan:"free"}];',
    });
    const gate = makeNode('logic.if', 'Split sides', {
      conditions: [{ left: '{{ $json.side }}', operator: 'equals', right: 'a' }],
    });
    const merge = makeNode('core.merge', 'Join', {
      mode: 'combineByKey',
      key1: '{{ $json.id }}',
      key2: '{{ $json.id }}',
    });
    const execution = await runWorkflow(
      makeWorkflow('Merge by key', [trigger, code, gate, merge], [
        link(trigger, code),
        link(code, gate),
        link(gate, merge, 'true', 'input1'),
        link(gate, merge, 'false', 'input2'),
      ]),
    );
    expect(execution.status).toBe('success');
    const step = stepFor(execution, merge.id);
    expect(step.output.main?.map((item) => item.json)).toEqual([
      { side: 'a', id: 1, name: 'Ada' },
      { side: 'b', id: 2, name: 'Bo', plan: 'pro' },
      { side: 'b', id: 3, plan: 'free' },
    ]);
  });

  it('maps values with a lookup table and routes unknown keys to No match', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{status:"active"},{status:"ACTIVE"},{status:"paused"},{status:"unknown"}];',
    });
    const lookup = makeNode('logic.lookup', 'Lookup', {
      value: '{{ $json.status }}',
      table: '{"active":"Customer","paused":"Paused"}',
      ignoreCase: true,
      outputField: 'label',
    });
    const execution = await runWorkflow(
      makeWorkflow('Lookup', [trigger, code, lookup], [link(trigger, code), link(code, lookup)]),
    );
    expect(execution.status).toBe('success');
    const step = stepFor(execution, lookup.id);
    expect(step.output.matched?.map((item) => item.json)).toEqual([
      { status: 'active', label: 'Customer' },
      { status: 'ACTIVE', label: 'Customer' },
      { status: 'paused', label: 'Paused' },
    ]);
    expect(step.output.missing?.map((item) => item.json)).toEqual([{ status: 'unknown' }]);

    const exact = makeNode('logic.lookup', 'Lookup exact', {
      value: '{{ $json.status }}',
      table: '{"active":"Customer"}',
      ignoreCase: false,
    });
    const exactExecution = await runWorkflow(
      makeWorkflow('Lookup exact', [trigger, code, exact], [link(trigger, code), link(code, exact)]),
    );
    const exactStep = stepFor(exactExecution, exact.id);
    expect(exactStep.output.matched?.length).toBe(1);
    expect(exactStep.output.missing?.length).toBe(3);

    const badTable = makeNode('logic.lookup', 'Bad table', { table: '["a"]' });
    const badExecution = await runWorkflow(makeWorkflow('Bad lookup', [trigger, badTable], [link(trigger, badTable)]));
    expect(badExecution.status).toBe('error');
    expect(badExecution.error).toMatch(/needs a JSON object/);
  });

  it('routes items by time of day, weekday, and timezone in Time Window', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{at:"2027-01-04T10:00:00Z",id:"mon"},{at:"2027-01-04T18:00:00Z",id:"late"},{at:"2027-01-02T10:00:00Z",id:"sat"}];',
    });
    const window = makeNode('logic.timeWindow', 'Hours', {
      time: '{{ $json.at }}',
      start: '09:00',
      end: '17:00',
      weekdays: 'Mon,Tue,Wed,Thu,Fri',
      timezone: 'UTC',
    });
    const execution = await runWorkflow(
      makeWorkflow('Window', [trigger, code, window], [link(trigger, code), link(code, window)]),
    );
    expect(execution.status).toBe('success');
    const step = stepFor(execution, window.id);
    expect(step.output.inside?.map((item) => item.json.id)).toEqual(['mon']);
    expect(step.output.outside?.map((item) => item.json.id)).toEqual(['late', 'sat']);

    const nightTrigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const nightCode = makeNode('core.code', 'Make items', {
      code: 'return [{at:"2027-01-04T23:30:00Z",id:"night"},{at:"2027-01-04T12:00:00Z",id:"day"},{at:"2027-01-03T23:30:00Z",id:"sun"}];',
    });
    const night = makeNode('logic.timeWindow', 'Night shift', {
      time: '{{ $json.at }}',
      start: '22:00',
      end: '06:00',
      weekdays: 'weekdays',
      timezone: 'UTC',
    });
    const nightExecution = await runWorkflow(
      makeWorkflow('Night', [nightTrigger, nightCode, night], [link(nightTrigger, nightCode), link(nightCode, night)]),
    );
    const nightStep = stepFor(nightExecution, night.id);
    expect(nightStep.output.inside?.map((item) => item.json.id)).toEqual(['night']);
    expect(nightStep.output.outside?.map((item) => item.json.id)).toEqual(['day', 'sun']);

    const badZone = makeNode('logic.timeWindow', 'Bad zone', { time: '{{ $json.at }}', timezone: 'Mars/Olympus' });
    const badExecution = await runWorkflow(
      makeWorkflow('Bad zone', [trigger, code, badZone], [link(trigger, code), link(code, badZone)]),
    );
    expect(badExecution.status).toBe('error');
    expect(badExecution.error).toMatch(/timezone "Mars\/Olympus" is not valid/);

    const badTime = makeNode('logic.timeWindow', 'Bad time', { time: 'soon', timezone: 'UTC' });
    const badTimeExecution = await runWorkflow(
      makeWorkflow('Bad time', [trigger, badTime], [link(trigger, badTime)]),
    );
    expect(badTimeExecution.status).toBe('error');
    expect(badTimeExecution.error).toMatch(/could not read "soon" as a time/);
  });

  it('keeps the top items per group in original order', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{customer:"a",total:5,id:1},{customer:"a",total:9,id:2},{customer:"a",total:7,id:3},{customer:"b",total:4,id:4},{customer:"b",total:8,id:5},{customer:"b",total:1,id:6}];',
    });
    const top = makeNode('logic.topPerGroup', 'Top', {
      groupBy: '{{ $json.customer }}',
      sortBy: '{{ $json.total }}',
      order: 'desc',
      max: 2,
    });
    const execution = await runWorkflow(
      makeWorkflow('Top groups', [trigger, code, top], [link(trigger, code), link(code, top)]),
    );
    expect(execution.status).toBe('success');
    expect(stepFor(execution, top.id).output.main?.map((item) => item.json.id)).toEqual([2, 3, 4, 5]);

    const lowest = makeNode('logic.topPerGroup', 'Lowest', {
      groupBy: '{{ $json.customer }}',
      sortBy: '{{ $json.total }}',
      order: 'asc',
      max: 2,
    });
    const lowExecution = await runWorkflow(
      makeWorkflow('Lowest groups', [trigger, code, lowest], [link(trigger, code), link(code, lowest)]),
    );
    expect(stepFor(lowExecution, lowest.id).output.main?.map((item) => item.json.id)).toEqual([1, 3, 4, 6]);

    const oneGroup = makeNode('logic.topPerGroup', 'Overall', {
      groupBy: '',
      sortBy: '{{ $json.total }}',
      max: 2,
    });
    const overallExecution = await runWorkflow(
      makeWorkflow('One group', [trigger, code, oneGroup], [link(trigger, code), link(code, oneGroup)]),
    );
    expect(stepFor(overallExecution, oneGroup.id).output.main?.map((item) => item.json.id)).toEqual([2, 5]);

    const none = makeNode('logic.topPerGroup', 'None', { max: 0 });
    const noneExecution = await runWorkflow(
      makeWorkflow('No items', [trigger, code, none], [link(trigger, code), link(code, none)]),
    );
    expect(stepFor(noneExecution, none.id).output.main ?? []).toEqual([]);
  });

  it('keeps input order for ties in both Top per Group directions', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Tie items', {
      code: 'return [{g:"a",v:5,id:1},{g:"a",v:5,id:2},{g:"a",v:4,id:3}];',
    });
    const highest = makeNode('logic.topPerGroup', 'Highest tie', {
      groupBy: '{{ $json.g }}',
      sortBy: '{{ $json.v }}',
      order: 'desc',
      max: 1,
    });
    const highExecution = await runWorkflow(
      makeWorkflow('Tie highest', [trigger, code, highest], [link(trigger, code), link(code, highest)]),
    );
    expect(stepFor(highExecution, highest.id).output.main?.map((item) => item.json.id)).toEqual([1]);

    const lowest = makeNode('logic.topPerGroup', 'Lowest tie', {
      groupBy: '{{ $json.g }}',
      sortBy: '{{ $json.v }}',
      order: 'asc',
      max: 2,
    });
    const lowExecution = await runWorkflow(
      makeWorkflow('Tie lowest', [trigger, code, lowest], [link(trigger, code), link(code, lowest)]),
    );
    expect(stepFor(lowExecution, lowest.id).output.main?.map((item) => item.json.id)).toEqual([1, 3]);
  });

  it('picks the first non-empty value and keeps 0 and false as real values', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const code = makeNode('core.code', 'Make items', {
      code: 'return [{id:1,email:"",backupEmail:"a@example.com",contactEmail:"c@example.com"},{id:2,email:"b@example.com"},{id:3,email:"   ",backupEmail:"",contactEmail:"third@example.com"},{id:4,email:"",backupEmail:""},{id:5,email:0,backupEmail:5},{id:6,email:false,backupEmail:true}];',
    });
    const first = makeNode('logic.firstValue', 'First', {
      first: '{{ $json.email }}',
      second: '{{ $json.backupEmail }}',
      third: '{{ $json.contactEmail }}',
      outputField: 'chosen',
    });
    const execution = await runWorkflow(
      makeWorkflow('First value', [trigger, code, first], [link(trigger, code), link(code, first)]),
    );
    expect(execution.status).toBe('success');
    const rows = stepFor(execution, first.id).output.main?.map((item) => item.json) ?? [];
    expect(rows.map((row) => row.chosen)).toEqual([
      'a@example.com',
      'b@example.com',
      'third@example.com',
      null,
      0,
      false,
    ]);
    expect(rows[0].id).toBe(1);

    const literal = makeNode('logic.firstValue', 'Literal', {
      first: '',
      second: 'Plain text',
      third: '',
      outputField: 'picked',
    });
    const literalExecution = await runWorkflow(
      makeWorkflow('First literal', [trigger, literal], [link(trigger, literal)]),
    );
    expect(stepFor(literalExecution, literal.id).output.main?.[0].json.picked).toBe('Plain text');
  });
});
