import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Store } from '../server/store';
import { startScheduler } from '../server/scheduler';
import type { WorkflowInput } from '../shared/types';

let dir: string;
let store: Store;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-scheduler-'));
  store = new Store(dir);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function scheduleWorkflow(id: string, active: boolean): WorkflowInput {
  return {
    name: 'Scheduled flow',
    active,
    nodes: [
      {
        id: 'tick',
        type: 'trigger.schedule',
        name: 'Every 5 minutes',
        position: { x: 0, y: 100 },
        config: { frequency: 'minutes', interval: 5, atTime: '09:00' },
      },
      {
        id: 'set',
        type: 'core.set',
        name: 'Stamp it',
        position: { x: 300, y: 100 },
        config: { fields: [{ name: 'stamped', value: 'yes' }], includeOtherFields: true },
      },
    ],
    edges: [{ id: 'e1', source: 'tick', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
  };
}

describe('scheduler', () => {
  it('initializes the clock first, then runs when the interval has passed', async () => {
    const workflow = store.createWorkflow({ ...scheduleWorkflow('wf_sched', true), id: 'wf_sched' });
    let current = new Date('2026-12-31T10:00:00.000Z');
    const scheduler = startScheduler(store, { manual: true, now: () => current });

    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(0);
    expect(store.getScheduleState()[`${workflow.id}:tick`]).toBe('2026-12-31T10:00:00.000Z');

    current = new Date('2026-12-31T10:02:00.000Z');
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(0);

    current = new Date('2026-12-31T10:05:00.000Z');
    await scheduler.tick();
    const runs = store.listExecutions({ workflowId: workflow.id });
    expect(runs).toHaveLength(1);
    expect(runs[0].mode).toBe('schedule');
    expect(runs[0].status).toBe('success');
    const execution = store.getExecution(runs[0].id)!;
    expect(execution.output[0].json.stamped).toBe('yes');
    expect(typeof execution.output[0].json.executedAt).toBe('string');
    expect(Number.isNaN(Date.parse(execution.output[0].json.executedAt as string))).toBe(false);
    expect(store.getScheduleState()[`${workflow.id}:tick`]).toBe('2026-12-31T10:05:00.000Z');

    // Same instant again: no duplicate run.
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(1);

    // One more interval later: second run.
    current = new Date('2026-12-31T10:10:00.000Z');
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(2);
    scheduler.stop();
  });

  it('ignores inactive workflows and prunes their schedule state', async () => {
    const workflow = store.createWorkflow({ ...scheduleWorkflow('wf_paused', true), id: 'wf_paused' });
    let current = new Date('2026-12-31T10:00:00.000Z');
    const scheduler = startScheduler(store, { manual: true, now: () => current });

    await scheduler.tick();
    expect(store.getScheduleState()[`${workflow.id}:tick`]).toBeDefined();

    store.saveWorkflow(workflow.id, { active: false });
    await scheduler.tick();
    expect(store.getScheduleState()[`${workflow.id}:tick`]).toBeUndefined();

    current = new Date('2026-12-31T10:30:00.000Z');
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(0);

    store.saveWorkflow(workflow.id, { active: true });
    await scheduler.tick();
    // Reactivation starts the clock fresh: no immediate catch-up run.
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(0);
    expect(store.getScheduleState()[`${workflow.id}:tick`]).toBe('2026-12-31T10:30:00.000Z');
    scheduler.stop();
  });

  it('supports daily schedules at a fixed local time', async () => {
    const workflow = store.createWorkflow({
      id: 'wf_daily',
      name: 'Daily flow',
      active: true,
      nodes: [
        {
          id: 'tick',
          type: 'trigger.schedule',
          name: 'Every morning',
          position: { x: 0, y: 100 },
          config: { frequency: 'daily', interval: 15, atTime: '09:00' },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Stamp',
          position: { x: 300, y: 100 },
          config: { fields: [{ name: 'done', value: 'yes' }], includeOtherFields: true },
        },
      ],
      edges: [{ id: 'e1', source: 'tick', target: 'set', sourceHandle: 'main', targetHandle: 'main' }],
    });
    let current = new Date(2026, 11, 31, 8, 59, 0);
    const scheduler = startScheduler(store, { manual: true, now: () => current });
    await scheduler.tick();
    current = new Date(2026, 11, 31, 9, 0, 5);
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(1);
    current = new Date(2026, 11, 31, 9, 1, 0);
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(1);
    scheduler.stop();
  });
});
