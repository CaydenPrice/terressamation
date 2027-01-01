import { getNextScheduleRun, type ScheduleConfig } from '../../../shared/schedule';
import { getBrowserBackend, type BrowserBackend } from './backend';

export interface BrowserSchedulerOptions {
  /** Poll interval in milliseconds. Defaults to 15 seconds. */
  intervalMs?: number;
  /** Clock injection for tests. */
  now?: () => Date;
  /** Backend injection for tests. */
  backend?: BrowserBackend;
  /** Do not start the interval; only expose tick(). */
  manual?: boolean;
  onError?: (error: unknown) => void;
}

export interface BrowserSchedulerHandle {
  stop: () => void;
  tick: () => Promise<void>;
}

/**
 * Run active schedule triggers locally while the browser edition is open.
 * The first time a trigger is seen its clock starts at "now", so a reload
 * does not fire every schedule at once. State stays in this browser's storage.
 */
export function startBrowserScheduler(options: BrowserSchedulerOptions = {}): BrowserSchedulerHandle {
  const intervalMs = Math.max(50, options.intervalMs ?? 15_000);
  const now = options.now ?? (() => new Date());
  const backend = options.backend ?? getBrowserBackend();
  let ticking = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const tick = async (): Promise<void> => {
    if (ticking) return;
    ticking = true;
    try {
      const store = backend.getStore();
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
            await backend.runScheduled(workflow.id, node.id);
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
  }

  return {
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
    tick,
  };
}
