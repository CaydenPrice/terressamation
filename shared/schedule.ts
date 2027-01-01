/** Schedule helpers shared by the engine, the scheduler, and tests. */

export type ScheduleFrequency = 'minutes' | 'hours' | 'daily' | 'cron';

export interface ScheduleConfig {
  frequency?: ScheduleFrequency;
  interval?: number | string;
  atTime?: string;
  /** Cron expression: 5 fields (minute hour day month weekday) or 6 fields with leading seconds. */
  cronExpression?: string;
}

/** Parsed cron expression with the concrete values each field matches. */
export interface CronFields {
  seconds: number[];
  minutes: number[];
  hours: number[];
  daysOfMonth: number[];
  months: number[];
  daysOfWeek: number[];
  /** True when the day-of-month field is not a bare `*`. */
  domRestricted: boolean;
  /** True when the day-of-week field is not a bare `*`. */
  dowRestricted: boolean;
}

const DAY_MS = 86_400_000;
const MAX_CRON_LENGTH = 200;
const MAX_SEARCH_DAYS = 366 * 8 + 4;
/** Invalid or unmatchable cron expressions never fire in practice. */
const INVALID_FALLBACK_MS = 10 * 365 * DAY_MS;

const MONTH_NAMES: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};

const WEEKDAY_NAMES: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

function parseCronValue(token: string, names?: Record<string, number>): number | null {
  if (/^\d+$/.test(token)) return Number(token);
  if (names) {
    const named = names[token.toUpperCase()];
    if (named !== undefined) return named;
  }
  return null;
}

/** Parse one cron field into sorted unique numbers, or null when invalid. */
function parseCronField(
  raw: string,
  min: number,
  max: number,
  options: { names?: Record<string, number>; normalizeSunday?: boolean } = {},
): number[] | null {
  if (!raw) return null;
  const out = new Set<number>();
  const normalize = (value: number) => (options.normalizeSunday ? value % 7 : value);

  for (const part of raw.split(',')) {
    if (!part) return null;
    const slashParts = part.split('/');
    if (slashParts.length > 2) return null;
    const base = slashParts[0];
    const stepPart = slashParts[1];
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) return null;
      step = Number(stepPart);
      if (!Number.isSafeInteger(step) || step < 1 || step > 1000) return null;
    }
    if (!base) return null;

    let start: number;
    let end: number;
    if (base === '*') {
      start = min;
      end = max;
    } else if (base.includes('-')) {
      const range = base.split('-');
      if (range.length !== 2 || !range[0] || !range[1]) return null;
      const first = parseCronValue(range[0], options.names);
      const last = parseCronValue(range[1], options.names);
      if (first === null || last === null) return null;
      if (first < min || last > max || first > last) return null;
      start = first;
      end = last;
    } else {
      const single = parseCronValue(base, options.names);
      if (single === null || single < min || single > max) return null;
      start = single;
      end = stepPart !== undefined ? max : single;
    }

    for (let value = start; value <= end; value += step) {
      out.add(normalize(value));
    }
  }

  return out.size > 0 ? [...out].sort((a, b) => a - b) : null;
}

/**
 * Parse a cron expression. Five fields are `minute hour day-of-month month day-of-week`.
 * Six fields add a leading seconds field. Returns null for an invalid expression.
 */
export function parseCronExpression(expression: unknown): CronFields | null {
  if (typeof expression !== 'string') return null;
  const trimmed = expression.trim();
  if (!trimmed || trimmed.length > MAX_CRON_LENGTH) return null;
  const parts = trimmed.split(/\s+/);
  let secondsRaw = '0';
  let fields: string[];
  if (parts.length === 5) {
    fields = parts;
  } else if (parts.length === 6) {
    secondsRaw = parts[0];
    fields = parts.slice(1);
  } else {
    return null;
  }
  const [minutesRaw, hoursRaw, domRaw, monthsRaw, dowRaw] = fields;

  const seconds = parseCronField(secondsRaw, 0, 59);
  const minutes = parseCronField(minutesRaw, 0, 59);
  const hours = parseCronField(hoursRaw, 0, 23);
  const daysOfMonth = parseCronField(domRaw, 1, 31);
  const months = parseCronField(monthsRaw, 1, 12, { names: MONTH_NAMES });
  const daysOfWeek = parseCronField(dowRaw, 0, 7, { names: WEEKDAY_NAMES, normalizeSunday: true });

  if (!seconds || !minutes || !hours || !daysOfMonth || !months || !daysOfWeek) return null;

  return {
    seconds,
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    domRestricted: domRaw !== '*',
    dowRestricted: dowRaw !== '*',
  };
}

/** True when a cron expression can be parsed. */
export function isValidCronExpression(expression: unknown): boolean {
  return parseCronExpression(expression) !== null;
}

/** True when a value is an IANA timezone name supported by Intl. */
export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== 'string') return false;
  const trimmed = timeZone.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** Wall-clock parts of an instant in a timezone. */
function wallPartsAt(ms: number, timeZone: string): WallParts {
  const parts = formatterFor(timeZone).formatToParts(new Date(ms));
  const values: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour === 24 ? 0 : values.hour,
    minute: values.minute,
    second: values.second,
  };
}

function wallMs(parts: WallParts): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/** Offset of the timezone from UTC, in milliseconds, at a given instant. */
function zoneOffsetMs(ms: number, timeZone: string): number {
  const wholeSecond = Math.floor(ms / 1000) * 1000;
  return wallMs(wallPartsAt(wholeSecond, timeZone)) - wholeSecond;
}

/** Use a valid requested IANA timezone, then the runtime local timezone, then UTC. */
function resolveTimeZone(timeZone?: string): string {
  if (typeof timeZone === 'string' && timeZone.trim() && isValidTimeZone(timeZone)) {
    return timeZone.trim();
  }
  try {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (local && isValidTimeZone(local)) return local;
  } catch {
    // Fall through to UTC when Intl is unavailable.
  }
  return 'UTC';
}

/**
 * Possible UTC offsets used during a local calendar day. Most days have one;
 * daylight-saving transition days have two.
 */
function dayOffsets(year: number, month: number, day: number, timeZone: string): number[] {
  const noon = Date.UTC(year, month - 1, day, 12, 0, 0);
  const offsets = new Set<number>();
  for (const delta of [-2 * DAY_MS, -DAY_MS, 0, DAY_MS, 2 * DAY_MS]) {
    offsets.add(zoneOffsetMs(noon + delta, timeZone));
  }
  return [...offsets].sort((a, b) => b - a);
}

function matchesWall(ms: number, target: WallParts, timeZone: string): boolean {
  const parts = wallPartsAt(ms, timeZone);
  return (
    parts.year === target.year &&
    parts.month === target.month &&
    parts.day === target.day &&
    parts.hour === target.hour &&
    parts.minute === target.minute &&
    parts.second === target.second
  );
}

function nextCronInstant(fields: CronFields, fromMs: number, timeZone: string): Date | null {
  if (!Number.isFinite(fromMs)) return null;
  const start = wallPartsAt(fromMs, timeZone);
  const firstDay = Date.UTC(start.year, start.month - 1, start.day);

  for (let dayIndex = 0; dayIndex < MAX_SEARCH_DAYS; dayIndex += 1) {
    const calendar = new Date(firstDay + dayIndex * DAY_MS);
    const year = calendar.getUTCFullYear();
    const month = calendar.getUTCMonth() + 1;
    const day = calendar.getUTCDate();
    if (!fields.months.includes(month)) continue;

    const domOk = fields.daysOfMonth.includes(day);
    const dowOk = fields.daysOfWeek.includes(calendar.getUTCDay());
    const dayMatches =
      fields.domRestricted && fields.dowRestricted ? domOk || dowOk : domOk && dowOk;
    if (!dayMatches) continue;

    const offsets = dayOffsets(year, month, day, timeZone);
    const transitionDay = offsets.length > 1;
    let best: number | null = null;

    for (const hour of fields.hours) {
      for (const minute of fields.minutes) {
        for (const second of fields.seconds) {
          const target: WallParts = { year, month, day, hour, minute, second };
          const wall = wallMs(target);
          for (const offset of offsets) {
            const candidate = wall - offset;
            if (candidate <= fromMs) continue;
            if (best !== null && candidate >= best) continue;
            if (!matchesWall(candidate, target, timeZone)) continue;
            if (transitionDay) {
              best = candidate;
            } else {
              return new Date(candidate);
            }
          }
        }
      }
    }
    if (best !== null) return new Date(best);
  }
  return null;
}

function nextDailyInstant(atTime: string | undefined, fromMs: number, timeZone: string): Date | null {
  if (!Number.isFinite(fromMs)) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(atTime ?? '09:00').trim());
  const hours = Math.min(23, Math.max(0, Number(match?.[1] ?? 9)));
  const minutes = Math.min(59, Math.max(0, Number(match?.[2] ?? 0)));
  const start = wallPartsAt(fromMs, timeZone);
  const firstDay = Date.UTC(start.year, start.month - 1, start.day);

  // Eight days covers daylight-saving gaps and skipped calendar days.
  for (let dayIndex = 0; dayIndex <= 8; dayIndex += 1) {
    const calendar = new Date(firstDay + dayIndex * DAY_MS);
    const year = calendar.getUTCFullYear();
    const month = calendar.getUTCMonth() + 1;
    const day = calendar.getUTCDate();
    const offsets = dayOffsets(year, month, day, timeZone);
    const target: WallParts = { year, month, day, hour: hours, minute: minutes, second: 0 };
    const wall = wallMs(target);
    const candidates = offsets
      .map((offset) => wall - offset)
      .filter((candidate) => candidate > fromMs)
      .sort((a, b) => a - b);
    for (const candidate of candidates) {
      if (matchesWall(candidate, target, timeZone)) return new Date(candidate);
    }
  }
  return null;
}

/**
 * Next run strictly after `from` for a cron expression, evaluated in `timeZone`
 * (local time when omitted or invalid). Returns null for invalid or unmatchable
 * expressions.
 */
export function getNextCronRun(
  expression: unknown,
  from: Date = new Date(),
  timeZone?: string,
): Date | null {
  const fields = parseCronExpression(expression);
  if (!fields) return null;
  const next = nextCronInstant(fields, from.getTime(), resolveTimeZone(timeZone));
  return next;
}

/**
 * Return the next run time strictly after `from` for a schedule config.
 * Interval schedules add N minutes/hours. Daily and cron schedules use the
 * workflow IANA timezone when given, or local time otherwise. Invalid cron
 * expressions return a far-future date so a broken schedule never runs every
 * minute; use isValidCronExpression() to flag them in the UI.
 */
export function getNextScheduleRun(
  config: ScheduleConfig,
  from: Date = new Date(),
  timeZone?: string,
): Date {
  const frequency = config.frequency ?? 'minutes';

  if (frequency === 'cron') {
    const next = getNextCronRun(config.cronExpression, from, timeZone);
    return next ?? new Date(from.getTime() + INVALID_FALLBACK_MS);
  }

  if (frequency === 'daily') {
    const next = nextDailyInstant(config.atTime, from.getTime(), resolveTimeZone(timeZone));
    return next ?? new Date(from.getTime() + DAY_MS);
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
  if (frequency === 'cron') return `Cron: ${String(config.cronExpression ?? '').trim() || '(not set)'}`;
  if (frequency === 'daily') return `Daily at ${String(config.atTime ?? '09:00')}`;
  if (frequency === 'hours') return `Every ${interval} hour${interval === 1 ? '' : 's'}`;
  return `Every ${interval} minute${interval === 1 ? '' : 's'}`;
}
