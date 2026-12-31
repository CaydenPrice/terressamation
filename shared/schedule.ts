/** Schedule helpers shared by the engine, the scheduler, and tests. */

export type ScheduleFrequency = 'minutes' | 'hours' | 'daily';

export interface ScheduleConfig {
  frequency?: ScheduleFrequency;
  interval?: number | string;
  atTime?: string;
}

/**
 * Return the next run time strictly after `from` for a schedule config.
 * Interval schedules add N minutes/hours. Daily schedules use the server's local timezone.
 */
export function getNextScheduleRun(config: ScheduleConfig, from: Date = new Date()): Date {
  const frequency = config.frequency ?? 'minutes';
  if (frequency === 'daily') {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(config.atTime ?? '09:00').trim());
    const hours = Math.min(23, Math.max(0, Number(match?.[1] ?? 9)));
    const minutes = Math.min(59, Math.max(0, Number(match?.[2] ?? 0)));
    const next = new Date(from.getTime());
    next.setHours(hours, minutes, 0, 0);
    if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
    return next;
  }
  const raw = Number(config.interval ?? 15);
  const interval = Number.isFinite(raw) && raw > 0 ? raw : 15;
  const stepMs = (frequency === 'hours' ? 3_600_000 : 60_000) * interval;
  return new Date(from.getTime() + stepMs);
}

/** Compact human label for a schedule, used on node cards and lists. */
export function describeSchedule(config: ScheduleConfig): string {
  const frequency = config.frequency ?? 'minutes';
  const interval = Math.max(1, Number(config.interval ?? 15) || 15);
  if (frequency === 'daily') return `Daily at ${String(config.atTime ?? '09:00')}`;
  if (frequency === 'hours') return `Every ${interval} hour${interval === 1 ? '' : 's'}`;
  return `Every ${interval} minute${interval === 1 ? '' : 's'}`;
}
