import type { Store } from './store';
import { runWorkflowWithStore } from './runner';
import { getNextScheduleRun, type ScheduleConfig } from '../shared/schedule';

export interface SchedulerOptions {
  /** Poll interval in milliseconds. Defaults to 15 seconds. */
  intervalMs?: number;
  /** Clock injection for tests. */
  now?: () => Date;
  /** Do not start the interval; only expose tick(). */
  manual?: boolean;
  onError?: (error: unknown) => void;
}

export interface SchedulerHandle {
  stop: () => void;
  tick: () => Promise<void>;
}

/**
 * Poll active workflows with schedule triggers. The first time a trigger is seen,
 * its clock starts at "now" so a restart does not fire every schedule at once.
 */
export function startScheduler(store: Store, options: SchedulerOptions = {}): SchedulerHandle {
  const intervalMs = Math.max(50, options.intervalMs ?? 15_000);
  const now = options.now ?? (() => new Date());
  let ticking = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const tick = async (): Promise<void> => {
    if (ticking) return;
    ticking = true;
    try {
      const state = store.getScheduleState();
      const activeKeys = new Set<string>();
      let changed = false;

      for (const workflow of store.listWorkflows()) {
        if (!workflow.active) continue;
        for (const node of workflow.nodes) {
          if (node.type !== 'trigger.schedule' || node.disabled) continue;
          const key = `${workflow.id}:${node.id}`;
          activeKeys.add(key);
          const current = now();
          const lastIso = state[key];
          if (!lastIso) {
            state[key] = current.toISOString();
            changed = true;
            continue;
          }
          const last = new Date(lastIso);
          if (Number.isNaN(last.getTime())) {
            state[key] = current.toISOString();
            changed = true;
            continue;
          }
          const next = getNextScheduleRun(node.config as ScheduleConfig, last, workflow.settings?.timezone);
          if (next.getTime() > current.getTime()) continue;

          state[key] = current.toISOString();
          changed = true;
          try {
            await runWorkflowWithStore(store, workflow, {
              mode: 'schedule',
              startNodeId: node.id,
            });
          } catch (error) {
            options.onError?.(error);
          }
        }
      }

      for (const key of Object.keys(state)) {
        if (!activeKeys.has(key)) {
          delete state[key];
          changed = true;
        }
      }
      if (changed) store.setScheduleState(state);
    } finally {
      ticking = false;
    }
  };

  if (!options.manual) {
    timer = setInterval(() => {
      void tick();
    }, intervalMs);
    timer.unref?.();
  }

  return {
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
    tick,
  };
}
