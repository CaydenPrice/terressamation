import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  describeSchedule,
  getNextCronRun,
  getNextScheduleRun,
  isValidCronExpression,
  isValidTimeZone,
  parseCronExpression,
  type ScheduleConfig,
} from '../shared/schedule';
import { getNodeType } from '../shared/catalog';
import { Store } from '../server/store';
import { startScheduler } from '../server/scheduler';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { startBrowserScheduler } from '../src/lib/browser/scheduler';

const utc = (iso: string) => new Date(iso);

describe('cron expression parsing and validation', () => {
  it('accepts five-field and six-field expressions with lists, ranges, steps, and names', () => {
    for (const expression of [
      '* * * * *',
      '*/15 * * * *',
      '0 9 * * 1-5',
      '0 0 1 JAN *',
      '0 9 * jan mon-fri',
      '30 5 14 * * *',
      '*/10 0-30/5 8-18 * * 1,3,5',
      '0 0 * * 7',
      '0 0 * * SUN',
      '0 0 * * 0-7',
      '0 23 31 12 *',
      '15,45 * * * *',
      '0 0 */2 * *',
    ]) {
      expect(isValidCronExpression(expression), expression).toBe(true);
      expect(parseCronExpression(expression), expression).not.toBeNull();
    }
  });

  it('rejects malformed expressions and out-of-range values', () => {
    for (const expression of [
      '',
      '   ',
      '* * *',
      '* * * * * * *',
      '60 * * * *',
      '* 24 * * *',
      '* * 32 * *',
      '* * 0 * *',
      '* * * 13 *',
      '* * * 0 *',
      '* * * * 8',
      '*/0 * * * *',
      '*/x * * * *',
      '5-1 * * * *',
      '1,,2 * * * *',
      'a * * * *',
      '0 9 * FOO *',
      '0 9 * * MON-',
      '0 0 1 1 * extra',
      null,
      undefined,
      42,
      'x'.repeat(201),
    ]) {
      expect(isValidCronExpression(expression), String(expression)).toBe(false);
      expect(parseCronExpression(expression), String(expression)).toBeNull();
    }
  });

  it('normalizes Sunday as both 0 and 7', () => {
    const zero = parseCronExpression('0 0 * * 0')!;
    const seven = parseCronExpression('0 0 * * 7')!;
    expect(zero.daysOfWeek).toEqual([0]);
    expect(seven.daysOfWeek).toEqual([0]);
    expect(parseCronExpression('0 0 * * 0-7')!.daysOfWeek).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('marks day fields as restricted only when they are not a bare star', () => {
    const both = parseCronExpression('0 0 13 * 5')!;
    expect(both.domRestricted).toBe(true);
    expect(both.dowRestricted).toBe(true);
    const domOnly = parseCronExpression('0 0 13 * *')!;
    expect(domOnly.domRestricted).toBe(true);
    expect(domOnly.dowRestricted).toBe(false);
    const dowOnly = parseCronExpression('0 0 * * 5')!;
    expect(dowOnly.domRestricted).toBe(false);
    expect(dowOnly.dowRestricted).toBe(true);
  });
});

describe('schedule trigger catalog fields', () => {
  it('offers Custom (cron) with a cron expression field and defaults', () => {
    const def = getNodeType('trigger.schedule');
    expect(def).toBeTruthy();
    const frequency = def!.fields.find((field) => field.key === 'frequency');
    expect(frequency?.options?.map((option) => option.value)).toContain('cron');
    const cron = def!.fields.find((field) => field.key === 'cronExpression');
    expect(cron).toBeTruthy();
    expect(cron?.type).toBe('text');
    expect(cron?.showIf).toEqual({ key: 'frequency', equals: ['cron'] });
    expect(def!.defaults?.cronExpression).toBeTruthy();
  });
});

describe('cron next-run calculation', () => {
  it('finds the next matching minute strictly after the given time', () => {
    const fields: ScheduleConfig = { frequency: 'cron', cronExpression: '*/15 * * * *' };
    expect(getNextScheduleRun(fields, utc('2026-01-05T08:07:00.000Z'), 'UTC').toISOString()).toBe(
      '2026-01-05T08:15:00.000Z',
    );
    expect(getNextScheduleRun(fields, utc('2026-01-05T08:15:00.000Z'), 'UTC').toISOString()).toBe(
      '2026-01-05T08:30:00.000Z',
    );
    expect(getNextScheduleRun(fields, utc('2026-01-05T08:15:00.500Z'), 'UTC').toISOString()).toBe(
      '2026-01-05T08:30:00.000Z',
    );
    expect(getNextScheduleRun(fields, utc('2026-01-05T23:50:00.000Z'), 'UTC').toISOString()).toBe(
      '2026-01-06T00:00:00.000Z',
    );
  });

  it('supports a leading seconds field', () => {
    expect(
      getNextCronRun('*/10 * * * * *', utc('2026-01-05T08:00:03.000Z'), 'UTC')?.toISOString(),
    ).toBe('2026-01-05T08:00:10.000Z');
    expect(
      getNextCronRun('30 5 14 * * *', utc('2026-01-05T14:05:29.000Z'), 'UTC')?.toISOString(),
    ).toBe('2026-01-05T14:05:30.000Z');
    expect(
      getNextCronRun('30 5 14 * * *', utc('2026-01-05T14:05:30.000Z'), 'UTC')?.toISOString(),
    ).toBe('2026-01-06T14:05:30.000Z');
  });

  it('handles weekdays, names, and month boundaries', () => {
    const weekdays = '0 9 * * 1-5';
    // Monday 2026-01-05 10:00 UTC -> Tuesday 09:00 UTC.
    expect(getNextCronRun(weekdays, utc('2026-01-05T10:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-01-06T09:00:00.000Z',
    );
    // Friday 2026-01-09 10:00 UTC -> Monday 2026-01-12 09:00 UTC.
    expect(getNextCronRun(weekdays, utc('2026-01-09T10:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-01-12T09:00:00.000Z',
    );
    expect(getNextCronRun('0 9 * JAN MON', utc('2026-01-05T10:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-01-12T09:00:00.000Z',
    );
    expect(getNextCronRun('0 0 1 JAN *', utc('2026-01-01T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2027-01-01T00:00:00.000Z',
    );
    expect(getNextCronRun('0 0 * * SUN', utc('2026-01-05T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-01-11T00:00:00.000Z',
    );
  });

  it('uses OR when both day-of-month and day-of-week are restricted', () => {
    // April 2026: Friday the 3rd, Friday the 10th, Monday the 13th, Friday the 17th.
    const both = '0 0 13 * 5';
    expect(getNextCronRun(both, utc('2026-04-01T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-04-03T00:00:00.000Z',
    );
    expect(getNextCronRun(both, utc('2026-04-04T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-04-10T00:00:00.000Z',
    );
    expect(getNextCronRun(both, utc('2026-04-11T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-04-13T00:00:00.000Z',
    );
    // A bare star on one day field means only the other field applies.
    expect(getNextCronRun('0 0 * * 5', utc('2026-04-01T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-04-03T00:00:00.000Z',
    );
    expect(getNextCronRun('0 0 13 * *', utc('2026-04-01T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2026-04-13T00:00:00.000Z',
    );
  });

  it('handles leap days within the search window', () => {
    expect(getNextCronRun('0 0 29 2 *', utc('2026-03-01T00:00:00.000Z'), 'UTC')?.toISOString()).toBe(
      '2028-02-29T00:00:00.000Z',
    );
  });

  it('returns null for invalid or unmatchable cron expressions', () => {
    expect(getNextCronRun('not a cron', utc('2026-01-01T00:00:00.000Z'), 'UTC')).toBeNull();
    expect(getNextCronRun('0 0 31 2 *', utc('2026-01-01T00:00:00.000Z'), 'UTC')).toBeNull();
    expect(getNextCronRun('', utc('2026-01-01T00:00:00.000Z'), 'UTC')).toBeNull();
  });

  it('falls back to a far-future date for an invalid cron schedule so it does not spam runs', () => {
    const from = utc('2026-01-01T00:00:00.000Z');
    const next = getNextScheduleRun({ frequency: 'cron', cronExpression: 'nope' }, from, 'UTC');
    expect(next.getTime()).toBeGreaterThan(from.getTime() + 365 * 86_400_000);
    expect(next.getTime()).toBe(getNextScheduleRun({ frequency: 'cron', cronExpression: '' }, from, 'UTC').getTime());
  });
});

describe('timezone-aware schedules', () => {
  it('validates IANA timezone names', () => {
    for (const zone of ['UTC', 'America/New_York', 'Europe/Berlin', 'Asia/Kolkata', 'Australia/Sydney']) {
      expect(isValidTimeZone(zone), zone).toBe(true);
    }
    for (const zone of ['', 'Mars/Olympus', 'America/New York', 'x'.repeat(80), null, undefined, 5]) {
      expect(isValidTimeZone(zone), String(zone)).toBe(false);
    }
  });

  it('computes daily runs in the workflow timezone', () => {
    const config: ScheduleConfig = { frequency: 'daily', atTime: '09:30' };
    // 13:00 UTC is 08:00 in New York (EST, UTC-5).
    expect(getNextScheduleRun(config, utc('2026-01-05T13:00:00.000Z'), 'America/New_York').toISOString()).toBe(
      '2026-01-05T14:30:00.000Z',
    );
    // 15:00 UTC is 10:00 in New York, so the next run is the next morning.
    expect(getNextScheduleRun(config, utc('2026-01-05T15:00:00.000Z'), 'America/New_York').toISOString()).toBe(
      '2026-01-06T14:30:00.000Z',
    );
    // Berlin is UTC+1 in winter and UTC+2 in summer.
    expect(getNextScheduleRun(config, utc('2026-01-05T07:00:00.000Z'), 'Europe/Berlin').toISOString()).toBe(
      '2026-01-05T08:30:00.000Z',
    );
    expect(getNextScheduleRun(config, utc('2026-07-06T07:00:00.000Z'), 'Europe/Berlin').toISOString()).toBe(
      '2026-07-06T07:30:00.000Z',
    );
    expect(getNextScheduleRun(config, utc('2026-01-05T08:00:00.000Z'), 'UTC').toISOString()).toBe(
      '2026-01-05T09:30:00.000Z',
    );
  });

  it('converts cron runs using the workflow timezone and daylight-saving offset', () => {
    const weekdays: ScheduleConfig = { frequency: 'cron', cronExpression: '0 9 * * 1-5' };
    // Monday 2026-01-05 12:00 UTC = 07:00 EST. Next 09:00 local = 14:00 UTC.
    expect(getNextScheduleRun(weekdays, utc('2026-01-05T12:00:00.000Z'), 'America/New_York').toISOString()).toBe(
      '2026-01-05T14:00:00.000Z',
    );
    // Monday 2026-07-06 12:00 UTC = 08:00 EDT. Next 09:00 local = 13:00 UTC.
    expect(getNextScheduleRun(weekdays, utc('2026-07-06T12:00:00.000Z'), 'America/New_York').toISOString()).toBe(
      '2026-07-06T13:00:00.000Z',
    );
    expect(
      getNextScheduleRun(
        { frequency: 'cron', cronExpression: '30 9 * * *' },
        utc('2026-01-05T07:00:00.000Z'),
        'Europe/Berlin',
      ).toISOString(),
    ).toBe('2026-01-05T08:30:00.000Z');
  });

  it('skips nonexistent spring-forward times instead of hanging', () => {
    // New York springs forward on 2026-03-08: 02:00 EST becomes 03:00 EDT.
    const config: ScheduleConfig = { frequency: 'daily', atTime: '02:30' };
    const next = getNextScheduleRun(config, utc('2026-03-07T12:00:00.000Z'), 'America/New_York');
    expect(next.toISOString()).toBe('2026-03-09T06:30:00.000Z');
    const cron: ScheduleConfig = { frequency: 'cron', cronExpression: '30 2 * * *' };
    const nextCron = getNextScheduleRun(cron, utc('2026-03-07T12:00:00.000Z'), 'America/New_York');
    expect(nextCron.toISOString()).toBe('2026-03-09T06:30:00.000Z');
  });

  it('handles repeated fall-back times in order', () => {
    // New York falls back on 2026-11-01: 01:30 happens at 05:30Z (EDT) and 06:30Z (EST).
    const daily: ScheduleConfig = { frequency: 'daily', atTime: '01:30' };
    expect(getNextScheduleRun(daily, utc('2026-10-31T12:00:00.000Z'), 'America/New_York').toISOString()).toBe(
      '2026-11-01T05:30:00.000Z',
    );
    expect(getNextScheduleRun(daily, utc('2026-11-01T05:45:00.000Z'), 'America/New_York').toISOString()).toBe(
      '2026-11-01T06:30:00.000Z',
    );
    const cron: ScheduleConfig = { frequency: 'cron', cronExpression: '30 1 * * *' };
    expect(getNextScheduleRun(cron, utc('2026-11-01T05:45:00.000Z'), 'America/New_York').toISOString()).toBe(
      '2026-11-01T06:30:00.000Z',
    );
  });

  it('falls back to local time for an unknown timezone without throwing', () => {
    const daily: ScheduleConfig = { frequency: 'daily', atTime: '09:30' };
    const local = getNextScheduleRun(daily, utc('2026-01-05T13:00:00.000Z'));
    expect(getNextScheduleRun(daily, utc('2026-01-05T13:00:00.000Z'), 'Mars/Olympus').getTime()).toBe(local.getTime());
    const cron: ScheduleConfig = { frequency: 'cron', cronExpression: '*/15 * * * *' };
    const localCron = getNextScheduleRun(cron, utc('2026-01-05T08:07:00.000Z'));
    expect(getNextScheduleRun(cron, utc('2026-01-05T08:07:00.000Z'), 'Mars/Olympus').getTime()).toBe(
      localCron.getTime(),
    );
  });
});

describe('schedule descriptions and scheduler timezone integration', () => {
  it('describes cron schedules and keeps existing labels', () => {
    expect(describeSchedule({ frequency: 'cron', cronExpression: '0 9 * * 1-5' })).toBe('Cron: 0 9 * * 1-5');
    expect(describeSchedule({ frequency: 'cron' })).toBe('Cron: (not set)');
    expect(describeSchedule({ frequency: 'daily', atTime: '08:00' })).toBe('Daily at 08:00');
    expect(describeSchedule({ frequency: 'hours', interval: 4 })).toBe('Every 4 hours');
  });

  let dir: string;
  let store: Store;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-cron-'));
    store = new Store(dir);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('server scheduler passes the workflow timezone to daily and cron triggers', async () => {
    const workflow = store.createWorkflow({
      id: 'wf_tz',
      name: 'Timezone daily flow',
      active: true,
      settings: { timezone: 'America/New_York' },
      nodes: [
        {
          id: 'tick',
          type: 'trigger.schedule',
          name: 'Morning in New York',
          position: { x: 0, y: 0 },
          config: { frequency: 'daily', atTime: '09:30' },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Stamp',
          position: { x: 260, y: 0 },
          config: { fields: [{ name: 'done', value: 'yes' }] },
        },
      ],
      edges: [{ id: 'e1', source: 'tick', target: 'set', sourceHandle: 'main', targetHandle: 'main' }],
    });
    let current = utc('2026-01-05T13:00:00.000Z'); // 08:00 EST
    const scheduler = startScheduler(store, { manual: true, now: () => current });
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(0);

    current = utc('2026-01-05T14:29:00.000Z'); // 09:29 EST
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(0);

    current = utc('2026-01-05T14:30:01.000Z'); // 09:30 EST
    await scheduler.tick();
    expect(store.listExecutions({ workflowId: workflow.id })).toHaveLength(1);
    scheduler.stop();

    const cronWorkflow = store.createWorkflow({
      id: 'wf_cron',
      name: 'Cron flow',
      active: true,
      settings: { timezone: 'America/New_York' },
      nodes: [
        {
          id: 'tick',
          type: 'trigger.schedule',
          name: 'Weekday mornings',
          position: { x: 0, y: 0 },
          config: { frequency: 'cron', cronExpression: '0 9 * * 1-5' },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Stamp',
          position: { x: 260, y: 0 },
          config: { fields: [{ name: 'done', value: 'yes' }] },
        },
      ],
      edges: [{ id: 'e2', source: 'tick', target: 'set', sourceHandle: 'main', targetHandle: 'main' }],
    });
    let cronNow = utc('2026-01-05T12:00:00.000Z'); // Monday 07:00 EST
    const cronScheduler = startScheduler(store, { manual: true, now: () => cronNow });
    await cronScheduler.tick();
    cronNow = utc('2026-01-05T14:01:00.000Z'); // 09:01 EST
    await cronScheduler.tick();
    expect(store.listExecutions({ workflowId: cronWorkflow.id })).toHaveLength(1);
    cronScheduler.stop();
  });

  it('browser scheduler passes the workflow timezone', async () => {
    const backend = new BrowserBackend(memoryStorage());
    const created = (await backend.request('POST', '/api/workflows', {
      name: 'Browser timezone flow',
      workflow: {
        settings: { timezone: 'America/New_York' },
        nodes: [
          {
            id: 'tick',
            type: 'trigger.schedule',
            name: 'Cron weekdays',
            position: { x: 0, y: 0 },
            config: { frequency: 'cron', cronExpression: '0 9 * * 1-5' },
          },
          {
            id: 'set',
            type: 'core.set',
            name: 'Stamp',
            position: { x: 260, y: 0 },
            config: { fields: [{ name: 'done', value: 'yes' }] },
          },
        ],
        edges: [{ id: 'e1', source: 'tick', target: 'set', sourceHandle: 'main', targetHandle: 'main' }],
      },
    })) as { workflow: { id: string } };
    await backend.request('PUT', `/api/workflows/${created.workflow.id}`, { active: true });

    let current = utc('2026-01-05T12:00:00.000Z'); // Monday 07:00 EST
    const scheduler = startBrowserScheduler({ manual: true, backend, now: () => current });
    await scheduler.tick();
    current = utc('2026-01-05T13:59:00.000Z'); // 08:59 EST
    await scheduler.tick();
    expect(backend.getStore().listExecutions({ workflowId: created.workflow.id })).toHaveLength(0);
    current = utc('2026-01-05T14:00:05.000Z'); // 09:00 EST
    await scheduler.tick();
    expect(backend.getStore().listExecutions({ workflowId: created.workflow.id })).toHaveLength(1);
    scheduler.stop();
  });
});
