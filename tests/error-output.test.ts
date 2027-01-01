import { describe, expect, it } from 'vitest';
import type { Execution, Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeOutputs, getNodeType } from '../shared/catalog';
import { splitRunError } from '../shared/error-help';
import { lintWorkflow } from '../shared/lint';
import { runWorkflow } from '../server/engine';
import { normalizeWorkflow } from '../server/store';
import { normalizeBrowserWorkflow } from '../src/lib/browser/store';
import { exportN8nJson, importWorkflowJson } from '../src/lib/n8n';

let sequence = 0;

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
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

function link(source: WorkflowNode, target: WorkflowNode, sourceHandle = 'main'): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle, targetHandle: 'main' };
}

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[] = [],
  settings: WorkflowSettings = {},
): Workflow {
  return {
    id: 'wf_error_output',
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

function stepFor(execution: Execution, nodeName: string) {
  const step = execution.steps.find((entry) => entry.nodeName === nodeName);
  if (!step) throw new Error(`Missing step ${nodeName}`);
  return step;
}

describe('separate error output branch', () => {
  it('routes failed items to the Error port, skips the normal path, and keeps the run going', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: '{"name":"Ada","orderId":42}',
    });
    const broken = makeNode(
      'core.code',
      'Broken',
      { code: "throw new Error('boom 42');" },
      { settings: { onError: 'errorOutput', retryOnFail: true, maxTries: 2, retryWaitMs: 0 } },
    );
    const normal = makeNode('core.set', 'Normal next step', {
      fields: [{ name: 'path', value: 'normal' }],
    });
    const handler = makeNode('core.set', 'Handle error', {
      fields: [
        { name: 'handled', value: '{{ $json.error }}' },
        { name: 'orderId', value: '{{ $json.orderId }}' },
      ],
    });
    const flow = makeWorkflow(
      'Error branch',
      [trigger, broken, normal, handler],
      [link(trigger, broken), link(broken, normal), link(broken, handler, 'error')],
      // The step's own error output setting must win over the workflow continue mode.
      { errorMode: 'continue' },
    );

    const execution = await runWorkflow(flow);
    expect(execution.status).toBe('success');
    expect(execution.error).toBeUndefined();

    const brokenStep = stepFor(execution, 'Broken');
    expect(brokenStep.status).toBe('error');
    expect(brokenStep.error).toMatch(/boom 42/);
    expect(brokenStep.routedToError).toBe(true);
    expect(brokenStep.attempts).toBe(2);
    expect(brokenStep.output.main).toBeUndefined();
    expect(brokenStep.output.error).toHaveLength(1);
    expect(brokenStep.output.error?.[0].json).toMatchObject({
      name: 'Ada',
      orderId: 42,
      error: expect.stringMatching(/boom 42/),
    });

    const normalStep = stepFor(execution, 'Normal next step');
    expect(normalStep.status).toBe('skipped');
    expect(normalStep.input).toEqual([]);

    const handlerStep = stepFor(execution, 'Handle error');
    expect(handlerStep.status).toBe('success');
    expect(handlerStep.input).toHaveLength(1);
    expect(handlerStep.output.main?.[0].json).toMatchObject({
      handled: expect.stringMatching(/boom 42/),
      orderId: 42,
    });

    // The handler is the only terminal step that produced items.
    expect(execution.output).toHaveLength(1);
    expect(execution.output[0].json.orderId).toBe(42);
    expect(String(execution.output[0].json.handled)).toMatch(/boom 42/);

    const info = splitRunError(execution);
    expect(info.failedSteps).toEqual([]);
    expect(info.routedSteps).toHaveLength(1);
    expect(info.partial).toBe(false);
  });

  it('uses the normal output on success and skips the error branch', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
    const step = makeNode(
      'core.set',
      'May fail',
      { fields: [{ name: 'ok', value: 'yes' }] },
      { settings: { onError: 'errorOutput' } },
    );
    const normal = makeNode('core.set', 'Normal next step', {
      fields: [{ name: 'path', value: 'normal' }],
    });
    const handler = makeNode('core.set', 'Handle error', {
      fields: [{ name: 'handled', value: '{{ $json.error }}' }],
    });
    const execution = await runWorkflow(
      makeWorkflow(
        'Success path',
        [trigger, step, normal, handler],
        [link(trigger, step), link(step, normal), link(step, handler, 'error')],
      ),
    );
    expect(execution.status).toBe('success');
    expect(stepFor(execution, 'May fail').status).toBe('success');
    expect(stepFor(execution, 'May fail').routedToError).toBeUndefined();
    expect(stepFor(execution, 'Normal next step').status).toBe('success');
    expect(stepFor(execution, 'Handle error').status).toBe('skipped');
    expect(stepFor(execution, 'Handle error').input).toEqual([]);
    expect(execution.output.map((item) => item.json.path)).toEqual(['normal']);
  });

  it('keeps going without a handler when the Error port has no link', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
    const broken = makeNode(
      'core.code',
      'Broken',
      { code: "throw new Error('no handler');" },
      { settings: { onError: 'errorOutput' } },
    );
    const normal = makeNode('core.set', 'Normal next step', {
      fields: [{ name: 'path', value: 'normal' }],
    });
    const execution = await runWorkflow(
      makeWorkflow('No handler', [trigger, broken, normal], [link(trigger, broken), link(broken, normal)]),
    );
    expect(execution.status).toBe('success');
    expect(stepFor(execution, 'Broken').routedToError).toBe(true);
    expect(stepFor(execution, 'Normal next step').status).toBe('skipped');
    expect(execution.output).toEqual([]);
  });

  it('still stops the whole run on a workflow timeout', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const slow = makeNode(
      'core.code',
      'Slow step',
      { code: 'await new Promise((resolve) => setTimeout(resolve, 400)); return $input.all();' },
      { settings: { onError: 'errorOutput' } },
    );
    const handler = makeNode('core.set', 'Handle error', {
      fields: [{ name: 'handled', value: '{{ $json.error }}' }],
    });
    const execution = await runWorkflow(
      makeWorkflow(
        'Timeout',
        [trigger, slow, handler],
        [link(trigger, slow), link(slow, handler, 'error')],
        { timeoutMs: 30 },
      ),
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/timed out/i);
    expect(stepFor(execution, 'Slow step').status).toBe('error');
    expect(stepFor(execution, 'Slow step').routedToError).toBeUndefined();
    expect(execution.steps.some((step) => step.nodeName === 'Handle error')).toBe(false);
  });
});

describe('error output ports, checks, stores, and n8n', () => {
  it('adds an Error port only to non-trigger steps that chose Send to error output', () => {
    const plain = makeNode('core.set', 'Plain');
    const withError = makeNode('core.set', 'With error', {}, { settings: { onError: 'errorOutput' } });
    const trigger = makeNode('trigger.manual', 'Start', {}, { settings: { onError: 'errorOutput' } });
    expect(getNodeOutputs(plain).map((port) => port.id)).toEqual(['main']);
    expect(getNodeOutputs(plain, getNodeType('core.set')).map((port) => port.id)).toEqual(['main']);
    expect(getNodeOutputs(withError).map((port) => port.id)).toEqual(['main', 'error']);
    expect(getNodeOutputs(withError).at(-1)).toEqual({ id: 'error', label: 'Error' });
    expect(getNodeOutputs(trigger).map((port) => port.id)).toEqual(['main']);
  });

  it('warns when the Error port is not connected and when a trigger tries to use one', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const step = makeNode('core.set', 'May fail', {}, { settings: { onError: 'errorOutput' } });
    const handler = makeNode('core.set', 'Handle error');
    const unconnected = lintWorkflow(makeWorkflow('Unconnected', [trigger, step], [link(trigger, step)]));
    expect(unconnected.find((issue) => issue.code === 'error-output-unconnected')).toMatchObject({
      severity: 'warning',
      nodeName: 'May fail',
    });
    const connected = lintWorkflow(
      makeWorkflow('Connected', [trigger, step, handler], [link(trigger, step), link(step, handler, 'error')]),
    );
    expect(connected.some((issue) => issue.code === 'error-output-unconnected')).toBe(false);
    expect(connected.some((issue) => issue.code === 'orphan-node')).toBe(false);

    const badTrigger = makeNode('trigger.manual', 'Start', {}, { settings: { onError: 'errorOutput' } });
    const triggerIssues = lintWorkflow(makeWorkflow('Trigger', [badTrigger]));
    expect(triggerIssues.find((issue) => issue.code === 'trigger-error-output')).toMatchObject({
      severity: 'warning',
      nodeName: 'Start',
    });
  });

  it('keeps error edges only while the step sends failures to the error output', () => {
    for (const normalize of [normalizeWorkflow, normalizeBrowserWorkflow]) {
      const base = {
        name: 'Store error edge',
        nodes: [
          { id: 'start', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} },
          {
            id: 'step',
            type: 'core.set',
            name: 'May fail',
            position: { x: 200, y: 0 },
            config: {},
            settings: { onError: 'errorOutput' },
          },
          { id: 'handler', type: 'core.set', name: 'Handle', position: { x: 400, y: 80 }, config: {} },
        ],
        edges: [
          { id: 'e1', source: 'start', sourceHandle: 'main', target: 'step', targetHandle: 'main' },
          { id: 'e2', source: 'step', sourceHandle: 'error', target: 'handler', targetHandle: 'main' },
        ],
      };
      const saved = normalize(base as Partial<Workflow>);
      expect(saved.edges.find((edge) => edge.source === 'step')?.sourceHandle).toBe('error');

      const withoutSetting = structuredClone(base);
      withoutSetting.nodes[1].settings = { onError: 'stop' };
      const dropped = normalize(withoutSetting as Partial<Workflow>);
      expect(dropped.edges.some((edge) => edge.source === 'step')).toBe(false);
    }
  });

  it('exports and imports the error branch and reliability settings in n8n JSON', () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const broken = makeNode(
      'core.code',
      'Broken',
      { code: "throw new Error('boom');" },
      { settings: { onError: 'errorOutput', retryOnFail: true, maxTries: 3, retryWaitMs: 250 } },
    );
    const normal = makeNode('core.set', 'Normal next step');
    const handler = makeNode('core.set', 'Handle error');
    const flow = makeWorkflow(
      'n8n error branch',
      [trigger, broken, normal, handler],
      [link(trigger, broken), link(broken, normal), link(broken, handler, 'error')],
    );

    const text = exportN8nJson(flow);
    const parsed = JSON.parse(text) as {
      nodes: { name: string; onError?: string; retryOnFail?: boolean; maxTries?: number; waitBetweenTries?: number }[];
      connections: Record<string, { main?: Array<Array<{ node: string; index: number }>> }>;
    };
    const exportedBroken = parsed.nodes.find((node) => node.name === 'Broken');
    expect(exportedBroken).toMatchObject({
      onError: 'continueErrorOutput',
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 250,
    });
    expect(parsed.connections.Broken.main).toHaveLength(2);
    expect(parsed.connections.Broken.main?.[1]).toEqual([{ node: 'Handle error', type: 'main', index: 0 }]);

    for (const candidate of [text, JSON.stringify({ ...parsed, meta: undefined })]) {
      const imported = importWorkflowJson(candidate);
      const importedFlow = imported.workflow as Workflow;
      const importedBroken = importedFlow.nodes.find((node) => node.name === 'Broken');
      expect(importedBroken?.settings).toEqual({
        onError: 'errorOutput',
        retryOnFail: true,
        maxTries: 3,
        retryWaitMs: 250,
      });
      const errorEdge = importedFlow.edges.find(
        (edge) => edge.source === importedBroken?.id && edge.target === importedFlow.nodes.find((node) => node.name === 'Handle error')?.id,
      );
      expect(errorEdge?.sourceHandle).toBe('error');
    }
  });
});
