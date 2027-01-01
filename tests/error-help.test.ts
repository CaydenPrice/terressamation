import { describe, expect, it } from 'vitest';
import { explainError, preferredStepTab, splitRunError, stripStepPrefix } from '../shared/error-help';
import type { Execution, StepRun } from '../shared/types';

function step(patch: Partial<StepRun>): StepRun {
  return {
    nodeId: 'n1',
    nodeName: 'Step',
    nodeType: 'core.code',
    status: 'success',
    input: [],
    output: {},
    durationMs: 1,
    startedAt: '2027-01-01T00:00:00.000Z',
    finishedAt: '2027-01-01T00:00:00.001Z',
    ...patch,
  };
}

function run(patch: Partial<Execution>): Execution {
  return {
    id: 'run1',
    workflowId: 'wf1',
    workflowName: 'Test',
    mode: 'manual',
    status: 'success',
    startedAt: '2027-01-01T00:00:00.000Z',
    finishedAt: '2027-01-01T00:00:00.010Z',
    durationMs: 10,
    steps: [],
    output: [],
    ...patch,
  };
}

describe('error help', () => {
  it('strips only a matching step prefix', () => {
    expect(stripStepPrefix('HTTP: HTTP 401 Unauthorized', 'HTTP')).toBe('HTTP 401 Unauthorized');
    expect(stripStepPrefix('other message', 'HTTP')).toBe('other message');
    expect(stripStepPrefix('anything', null)).toBe('anything');
  });

  it('explains common failures in plain words', () => {
    expect(explainError('HTTP 401 Unauthorized')).toEqual([
      expect.stringMatching(/connection or key/i),
    ]);
    expect(explainError('Request timed out after 30000ms')).toEqual([
      expect.stringMatching(/took too long/i),
    ]);
    const rate = explainError('HTTP 429 Too Many Requests');
    expect(rate.join(' ')).toMatch(/rate limiting/i);
    fire: {
      expect(explainError('')).toEqual([]);
      expect(explainError(undefined)).toEqual([]);
      expect(explainError('Something totally unusual')).toEqual([]);
    }
  });

  it('splits full, partial, and clean runs', () => {
    const failed = step({ nodeId: 'bad', nodeName: 'Send', status: 'error', error: 'Send: HTTP 401' });
    const ok = step({ nodeId: 'ok', nodeName: 'Start' });

    const full = splitRunError(run({ status: 'error', error: 'Send: HTTP 401', steps: [ok, failed] }));
    expect(full.stoppedAt?.nodeId).toBe('bad');
    expect(full.failedSteps).toHaveLength(1);
    expect(full.partial).toBe(false);

    const partial = splitRunError(run({ status: 'success', steps: [ok, failed] }));
    expect(partial.partial).toBe(true);
    expect(partial.stoppedAt).toBeNull();
    expect(partial.failedSteps).toHaveLength(1);

    const clean = splitRunError(run({ steps: [ok] }));
    expect(clean.partial).toBe(false);
    expect(clean.failedSteps).toEqual([]);
    expect(splitRunError(null).failedSteps).toEqual([]);
  });

  it('opens failed steps on a tab that has data', () => {
    const input = [{ json: { a: 1 } }];
    expect(preferredStepTab(step({ status: 'error', input, logs: ['boom'] }))).toBe('logs');
    expect(preferredStepTab(step({ status: 'error', input }))).toBe('input');
    expect(preferredStepTab(step({ status: 'error', input: [] }))).toBe('output');
    expect(preferredStepTab(step({ status: 'success', input, logs: ['x'] }))).toBe('output');
    expect(preferredStepTab(null)).toBe('output');
  });
});
