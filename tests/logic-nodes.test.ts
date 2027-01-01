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
    for (const type of ['logic.noop', 'logic.chance', 'logic.errorCheck', 'logic.compare', 'logic.waitUntil']) {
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
});
