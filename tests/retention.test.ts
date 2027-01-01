import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { BrowserStore, memoryStorage } from '../src/lib/browser/store';
import { DEFAULT_RETENTION, type Execution, type RetentionSettings } from '../shared/types';

const STUDIO_KEY = 'studio-test-key-retention-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };
const DAY_MS = 86_400_000;

let dir: string;
let store: Store;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-retention-'));
  store = new Store(dir);
  app = createApp(store, { accessKey: STUDIO_KEY });
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function run(id: string, startedAt: string, overrides: Partial<Execution> = {}): Execution {
  return {
    id,
    workflowId: 'wf_test',
    workflowName: 'Retention flow',
    mode: 'manual',
    status: 'success',
    startedAt,
    finishedAt: new Date(Date.parse(startedAt) + 120).toISOString(),
    durationMs: 120,
    steps: [],
    output: [],
    ...overrides,
  };
}

function atDaysAgo(days: number, offsetMinutes = 0): string {
  return new Date(Date.now() - days * DAY_MS - offsetMinutes * 60_000).toISOString();
}

describe('server retention API', () => {
  it('returns defaults and requires the studio access key', async () => {
    const locked = await request(app).get('/api/retention');
    expect(locked.status).toBe(401);
    expect(locked.body.error).toMatch(/locked/i);

    const res = await request(app).get('/api/retention').set(AUTH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ retention: DEFAULT_RETENTION });
    expect(res.body.retention).toEqual({ maxRuns: 500, maxAgeDays: null });
  });

  it('validates maxRuns, maxAgeDays, and unknown fields', async () => {
    const cases: Array<{ body: unknown; message: RegExp }> = [
      { body: { maxRuns: 9 }, message: /maxRuns must be a whole number between 10 and 5,000/ },
      { body: { maxRuns: 5001 }, message: /maxRuns must be a whole number between 10 and 5,000/ },
      { body: { maxRuns: 10.5 }, message: /maxRuns must be a whole number between 10 and 5,000/ },
      { body: { maxRuns: '100' }, message: /maxRuns must be a whole number between 10 and 5,000/ },
      { body: { maxAgeDays: 0 }, message: /maxAgeDays must be null or a whole number between 1 and 3,650/ },
      { body: { maxAgeDays: 3651 }, message: /maxAgeDays must be null or a whole number between 1 and 3,650/ },
      { body: { maxAgeDays: 1.5 }, message: /maxAgeDays must be null or a whole number between 1 and 3,650/ },
      { body: { maxAgeDays: '30' }, message: /maxAgeDays must be null or a whole number between 1 and 3,650/ },
      { body: { unknown: true }, message: /Unknown retention setting/ },
    ];
    for (const entry of cases) {
      const res = await request(app).put('/api/retention').set(AUTH).send(entry.body as object);
      expect(res.status, JSON.stringify(entry.body)).toBe(400);
      expect(res.body.error).toMatch(entry.message);
    }
    const unchanged = await request(app).get('/api/retention').set(AUTH);
    expect(unchanged.body.retention).toEqual(DEFAULT_RETENTION);
  });

  it('prunes oldest runs by count and keeps new runs under the saved limit', async () => {
    for (let index = 0; index < 12; index += 1) {
      store.addExecution(run(`run_${String(index).padStart(2, '0')}`, atDaysAgo(0, 12 - index)));
    }
    const saved = await request(app).put('/api/retention').set(AUTH).send({ maxRuns: 10 });
    expect(saved.status).toBe(200);
    expect(saved.body.retention).toEqual({ maxRuns: 10, maxAgeDays: null });
    expect(saved.body.removed).toBe(2);

    const { executions } = (await request(app).get('/api/executions').set(AUTH)).body as {
      executions: Array<{ id: string }>;
    };
    expect(executions).toHaveLength(10);
    expect(executions.map((item) => item.id)).not.toContain('run_00');
    expect(executions.map((item) => item.id)).not.toContain('run_01');
    expect(executions.map((item) => item.id)).toContain('run_11');
    expect((await request(app).get('/api/executions/run_00').set(AUTH)).status).toBe(404);

    store.addExecution(run('run_new', new Date().toISOString()));
    const after = (await request(app).get('/api/executions').set(AUTH)).body.executions as Array<{ id: string }>;
    expect(after).toHaveLength(10);
    expect(after[0].id).toBe('run_new');
    expect(after.map((item) => item.id)).not.toContain('run_02');
  });

  it('deletes runs older than maxAgeDays and supports partial updates plus forever', async () => {
    store.addExecution(run('old_40', atDaysAgo(40)));
    store.addExecution(run('old_31', atDaysAgo(31)));
    store.addExecution(run('recent_2', atDaysAgo(2)));
    store.addExecution(run('recent_now', atDaysAgo(0)));

    const saved = await request(app).put('/api/retention').set(AUTH).send({ maxAgeDays: 30 });
    expect(saved.status).toBe(200);
    expect(saved.body.retention).toEqual({ maxRuns: 500, maxAgeDays: 30 });
    expect(saved.body.removed).toBe(2);
    expect(store.getExecution('old_40')).toBeUndefined();
    expect(store.getExecution('old_31')).toBeUndefined();
    expect(store.getExecution('recent_2')).toBeDefined();
    expect(store.getExecution('recent_now')).toBeDefined();

    const partial = await request(app).put('/api/retention').set(AUTH).send({ maxRuns: 50 });
    expect(partial.body.retention).toEqual({ maxRuns: 50, maxAgeDays: 30 });
    expect(partial.body.removed).toBe(0);

    const forever = await request(app).put('/api/retention').set(AUTH).send({ maxAgeDays: null });
    expect(forever.body.retention).toEqual({ maxRuns: 50, maxAgeDays: null });
  });

  it('persists retention and pruned runs across restarts', async () => {
    await request(app).put('/api/retention').set(AUTH).send({ maxRuns: 10, maxAgeDays: 90 });
    store.addExecution(run('persisted', new Date().toISOString()));

    const reloaded = new Store(dir);
    expect(reloaded.getRetention()).toEqual({ maxRuns: 10, maxAgeDays: 90 });
    expect(reloaded.getExecution('persisted')).toBeDefined();
    expect(fs.existsSync(path.join(dir, 'retention.json'))).toBe(true);

    // Timestamps that are too old for the saved policy are trimmed when the store loads.
    const stale = run('stale', atDaysAgo(120));
    fs.writeFileSync(
      path.join(dir, 'executions.json'),
      JSON.stringify({ executions: [stale, run('fresh', new Date().toISOString())] }),
      'utf8',
    );
    const trimmed = new Store(dir);
    expect(trimmed.getRetention().maxAgeDays).toBe(90);
    expect(trimmed.getExecution('stale')).toBeUndefined();
    expect(trimmed.getExecution('fresh')).toBeDefined();
  });

  it('tolerates a missing or broken retention file and defaults safely', () => {
    fs.writeFileSync(path.join(dir, 'retention.json'), '{not json', 'utf8');
    const broken = new Store(dir);
    expect(broken.getRetention()).toEqual(DEFAULT_RETENTION);

    fs.writeFileSync(path.join(dir, 'retention.json'), JSON.stringify({ retention: { maxRuns: -5, maxAgeDays: 'x' } }), 'utf8');
    const invalid = new Store(dir);
    expect(invalid.getRetention()).toEqual(DEFAULT_RETENTION);
  });
});

describe('browser retention store and API', () => {
  function makeBackend() {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    backend.getStore().markSeeded();
    return { storage, backend };
  }

  it('loads legacy browser state with default retention', () => {
    const storage = memoryStorage();
    storage.setItem(
      'terressamation.browser.v1',
      JSON.stringify({
        version: 1,
        seeded: true,
        workflows: [],
        executions: [],
        versions: [],
        variables: [],
        folders: [],
        customNodes: [],
        credentials: [],
        apiKeys: [],
        scheduleRuns: {},
      }),
    );
    const legacy = new BrowserStore(storage);
    expect(legacy.getRetention()).toEqual(DEFAULT_RETENTION);
  });

  it('prunes by count and age in the browser store and persists settings', () => {
    const storage = memoryStorage();
    const browserStore = new BrowserStore(storage);
    for (let index = 0; index < 12; index += 1) {
      browserStore.addExecution(run(`b_run_${String(index).padStart(2, '0')}`, atDaysAgo(0, 12 - index)));
    }
    const saved = browserStore.saveRetention({ maxRuns: 10 });
    expect(saved.retention).toEqual({ maxRuns: 10, maxAgeDays: null });
    expect(saved.removed).toBe(2);
    expect(browserStore.listExecutions({ limit: 200 })).toHaveLength(10);
    expect(browserStore.getExecution('b_run_00')).toBeUndefined();
    expect(browserStore.getExecution('b_run_11')).toBeDefined();

    browserStore.addExecution(run('b_new', new Date().toISOString()));
    expect(browserStore.listExecutions({ limit: 200 })).toHaveLength(10);
    expect(browserStore.getExecution('b_new')).toBeDefined();

    browserStore.saveRetention({ maxRuns: 50 });
    browserStore.addExecution(run('b_old', atDaysAgo(40)));
    const aged = browserStore.saveRetention({ maxAgeDays: 30 });
    expect(aged.retention).toEqual({ maxRuns: 50, maxAgeDays: 30 });
    expect(aged.removed).toBe(1);
    expect(browserStore.getExecution('b_old')).toBeUndefined();

    const reloaded = new BrowserStore(storage);
    expect(reloaded.getRetention()).toEqual({ maxRuns: 50, maxAgeDays: 30 });
    expect(reloaded.getExecution('b_new')).toBeDefined();
    expect(reloaded.listExecutions({ limit: 200 })).toHaveLength(10);
  });

  it('validates and serves GET/PUT /api/retention in the browser backend', async () => {
    const { storage, backend } = makeBackend();

    const initial = (await backend.request('GET', '/api/retention')) as { retention: RetentionSettings };
    expect(initial.retention).toEqual(DEFAULT_RETENTION);

    const bad = [
      [{ maxRuns: 9 }, 'maxRuns must be a whole number between 10 and 5,000.'],
      [{ maxRuns: 5001 }, 'maxRuns must be a whole number between 10 and 5,000.'],
      [{ maxAgeDays: 0 }, 'maxAgeDays must be null or a whole number between 1 and 3,650.'],
      [{ maxAgeDays: '30' }, 'maxAgeDays must be null or a whole number between 1 and 3,650.'],
      [{ maxAgeDays: 5000 }, 'maxAgeDays must be null or a whole number between 1 and 3,650.'],
      [{ bogus: 1 }, 'Unknown retention setting: "bogus".'],
    ] as Array<[Record<string, unknown>, string]>;
    for (const [body, message] of bad) {
      await expect(backend.request('PUT', '/api/retention', body)).rejects.toMatchObject({ status: 400, message });
    }
    await expect(backend.request('GET', '/api/retention/extra')).rejects.toMatchObject({ status: 404 });

    const browserStore = backend.getStore();
    for (let index = 0; index < 12; index += 1) {
      browserStore.addExecution(run(`api_run_${index}`, atDaysAgo(0, 12 - index)));
    }
    const saved = (await backend.request('PUT', '/api/retention', { maxRuns: 10, maxAgeDays: 90 })) as {
      retention: RetentionSettings;
      removed: number;
    };
    expect(saved.retention).toEqual({ maxRuns: 10, maxAgeDays: 90 });
    expect(saved.removed).toBe(2);

    const list = (await backend.request('GET', '/api/executions?limit=200')) as { executions: unknown[] };
    expect(list.executions).toHaveLength(10);
    await expect(backend.request('GET', '/api/executions/api_run_0')).rejects.toMatchObject({ status: 404 });

    const reopened = new BrowserBackend(storage);
    const restored = (await reopened.request('GET', '/api/retention')) as { retention: RetentionSettings };
    expect(restored.retention).toEqual({ maxRuns: 10, maxAgeDays: 90 });
  });
});

describe('Executions retention controls', () => {
  const source = fs.readFileSync(path.resolve('src/pages/Executions.tsx'), 'utf8');

  it('has an accessible retention modal wired to the API', () => {
    expect(source).toMatch(/api\s*\.\s*getRetention/);
    expect(source).toMatch(/api\s*\.\s*updateRetention/);
    expect(source).toContain('title="Run retention"');
    expect(source).toContain('eyebrow="Automatic cleanup"');
    expect(source).toContain('htmlFor="retention-max-runs"');
    expect(source).toContain('htmlFor="retention-max-age"');
    expect(source).toContain('Keep last');
    expect(source).toContain('Delete runs older than');
    expect(source).toContain('Between 10 and 5,000 runs.');
    expect(source).toContain('role="alert"');
    expect(source).toContain('Retention saved. Removed');
    expect(source).toContain('Keeping the last {retention.maxRuns}');
  });

  it('explains local versus server storage and keeps shared run links', () => {
    expect(source).toContain('Saved in this browser on this device. Old runs are removed from local storage.');
    expect(source).toContain('Saved on this server. Old runs are removed from the data folder.');
    expect(source).toContain('History stays in this browser on this device.');
    expect(source).toContain('copyDetailLink');
    expect(source).toContain('Copy link');
    expect(source).toContain('Run link copied');
  });
});
