import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import type { StorageLike } from '../src/lib/browser/store';
import {
  apiKeyIsExpired,
  formatApiKeyDate,
  formatApiKeySummary,
  keyScopeLabels,
  normalizeKeyScopes,
  sortApiKeys,
} from '../src/pages/Connections';
import type { ApiKeyMeta } from '../shared/types';

function meta(overrides: Partial<ApiKeyMeta> = {}): ApiKeyMeta {
  return {
    id: 'key_1',
    name: 'Test key',
    prefix: 'trm_abcdefgh',
    createdAt: '2027-01-10T12:00:00.000Z',
    scopes: ['read', 'run', 'write'],
    expiresAt: null,
    ...overrides,
  };
}

function recordingStorage(): { storage: StorageLike; dump: () => string } {
  const map = new Map<string, string>();
  return {
    storage: {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    },
    dump: () => Array.from(map.values()).join('\n'),
  };
}

describe('API key metadata helpers', () => {
  it('normalizes scopes and treats legacy or empty scopes as full access', () => {
    expect(normalizeKeyScopes(['write', 'read', 'write'])).toEqual(['read', 'write']);
    expect(normalizeKeyScopes(undefined)).toEqual(['read', 'run', 'write']);
    expect(normalizeKeyScopes([])).toEqual(['read', 'run', 'write']);
    expect(normalizeKeyScopes(['unknown', 'read'])).toEqual(['read']);
    expect(normalizeKeyScopes(['bogus'])).toEqual(['read', 'run', 'write']);
    expect(keyScopeLabels(['run'])).toEqual(['Run']);
    expect(keyScopeLabels(undefined)).toEqual(['Read', 'Run', 'Write']);
  });

  it('detects expired keys and handles missing or invalid dates safely', () => {
    const now = Date.parse('2027-01-15T12:00:00.000Z');
    expect(apiKeyIsExpired(meta({ expiresAt: null }), now)).toBe(false);
    expect(apiKeyIsExpired(meta({ expiresAt: 'not-a-date' }), now)).toBe(false);
    expect(apiKeyIsExpired(meta({ expiresAt: '2027-01-14T12:00:00.000Z' }), now)).toBe(true);
    expect(apiKeyIsExpired(meta({ expiresAt: '2027-01-15T12:00:00.000Z' }), now)).toBe(true);
    expect(apiKeyIsExpired(meta({ expiresAt: '2027-01-16T12:00:00.000Z' }), now)).toBe(false);
  });

  it('formats dates and the active/expired summary', () => {
    expect(formatApiKeyDate(null)).toBe('Unknown');
    expect(formatApiKeyDate('not-a-date')).toBe('not-a-date');
    expect(formatApiKeyDate('2027-03-04T10:00:00.000Z')).toMatch(/2027/);
    expect(formatApiKeyDate('2027-03-04T10:00:00.000Z')).toMatch(/Mar/);

    const now = Date.parse('2027-01-15T12:00:00.000Z');
    expect(formatApiKeySummary([meta()], now)).toBe('1 active key');
    expect(
      formatApiKeySummary(
        [meta({ id: 'a' }), meta({ id: 'b' }), meta({ id: 'c', expiresAt: '2027-01-01T00:00:00.000Z' })],
        now,
      ),
    ).toBe('2 active keys · 1 expired');
    expect(formatApiKeySummary([meta({ expiresAt: '2027-01-01T00:00:00.000Z' })], now)).toBe(
      '0 active keys · 1 expired',
    );
  });

  it('sorts keys newest first and keeps invalid created dates last', () => {
    const sorted = sortApiKeys([
      meta({ id: 'old', name: 'Old', createdAt: '2026-12-01T00:00:00.000Z' }),
      meta({ id: 'bad', name: 'Bad', createdAt: 'not-a-date' }),
      meta({ id: 'new', name: 'New', createdAt: '2027-01-12T00:00:00.000Z' }),
      meta({ id: 'mid-a', name: 'Alpha', createdAt: '2027-01-05T00:00:00.000Z' }),
      meta({ id: 'mid-b', name: 'Beta', createdAt: '2027-01-05T00:00:00.000Z' }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['new', 'mid-a', 'mid-b', 'old', 'bad']);
  });
});

describe('Connections page API key list wiring', () => {
  const source = fs.readFileSync(path.resolve('src/pages/Connections.tsx'), 'utf8');
  const css = fs.readFileSync(path.resolve('src/styles/connections-keys.css'), 'utf8');

  it('loads and displays key metadata without secrets, with loading, error, and empty states', () => {
    expect(source).toContain('<ApiKeyList />');
    expect(source).toContain('await api.listApiKeys()');
    expect(source).toContain("import '../styles/connections-keys.css'");
    expect(source).toContain('Loading API keys…');
    expect(source).toContain('Could not load API keys.');
    expect(source).toContain('No API keys yet');
    expect(source).toContain('Refresh API keys');
    expect(source).toContain('aria-busy={loading}');
    expect(source).toContain('aria-label="API keys on this page"');
    expect(source).toContain('item.name');
    expect(source).toContain('item.prefix');
    expect(source).toContain('item.lastUsedAt');
    expect(source).toContain('item.expiresAt');
    expect(source).toContain('Never expires');
    expect(source).toContain("expired ? 'Expired' : 'Active'");
    expect(source).toContain('<time dateTime={item.createdAt}>');
    expect(source).toContain('formatApiKeySummary(keys)');
    expect(source).toContain('Only key metadata is listed. A full API key is shown once, when you create it.');
    expect(source).toContain('Manage keys in Developers');
    expect(source).toContain('<Link to="/developers"');
    expect(source).toContain('Only someone with studio access to this server can list or manage them.');
    expect(source).toContain('Other browsers and devices cannot see them.');
    expect(source).toContain('Other browsers and devices cannot see or use them.');
    expect(source).toContain('role="alert"');
    expect(source).not.toContain('createApiKey(');
    expect(source).not.toContain('deleteApiKey(');
    expect(source).not.toMatch(/item\.key\b/);
    expect(source).not.toContain('{item.key}');
  });

  it('uses token-based styles with responsive, focus, reduced-motion, and forced-colors rules', () => {
    expect(css).toContain('.ck-section');
    expect(css).toContain('.ck-list');
    expect(css).toContain('.ck-item');
    expect(css).toContain('.ck-status.is-active');
    expect(css).toContain('.ck-status.is-expired');
    expect(css).toContain('var(--surface)');
    expect(css).toContain('var(--surface-dim)');
    expect(css).toContain('var(--ink)');
    expect(css).toContain('var(--muted)');
    expect(css).toContain('var(--teal-ink)');
    expect(css).toContain('var(--coral-ink)');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).toContain('@media (max-width: 620px)');
    expect(css).toContain('@media (forced-colors: active)');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain(':focus-visible');
  });
});

describe('API key list data on the server', () => {
  const STUDIO_KEY = 'studio-test-key-connections-keys-123';
  const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };
  let dir: string;
  let store: Store;
  let app: Express;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-connections-keys-'));
    store = new Store(dir);
    app = createApp(store, { accessKey: STUDIO_KEY });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('returns metadata only and requires studio access', async () => {
    const first = await request(app)
      .post('/api/api-keys')
      .set(AUTH)
      .send({ name: 'Read only', scopes: ['read'], expiresInDays: 7 });
    expect(first.status).toBe(201);
    const firstKey = first.body as { key: string; meta: ApiKeyMeta };
    expect(firstKey.key).toMatch(/^trm_/);
    expect(firstKey.meta.scopes).toEqual(['read']);
    expect(firstKey.meta.expiresAt).toBeTruthy();

    const second = await request(app)
      .post('/api/api-keys')
      .set(AUTH)
      .send({ name: 'Full access' });
    expect(second.status).toBe(201);
    const secondKey = second.body as { key: string; meta: ApiKeyMeta };
    expect(secondKey.meta.scopes).toEqual(['read', 'run', 'write']);
    expect(secondKey.meta.expiresAt).toBeNull();

    const unauth = await request(app).get('/api/api-keys');
    expect(unauth.status).toBe(401);

    const listed = await request(app).get('/api/api-keys').set(AUTH);
    expect(listed.status).toBe(200);
    const body = listed.body as { keys: ApiKeyMeta[] };
    expect(body.keys).toHaveLength(2);
    for (const item of body.keys) {
      expect(Object.keys(item).sort()).toEqual(
        expect.arrayContaining(['id', 'name', 'prefix', 'createdAt', 'scopes', 'expiresAt']),
      );
      expect(item).not.toHaveProperty('key');
      expect(item).not.toHaveProperty('hash');
      expect(item.name).toBeTruthy();
      expect(item.prefix).toMatch(/^trm_/);
      expect(Array.isArray(item.scopes)).toBe(true);
    }
    expect(JSON.stringify(listed.body)).not.toContain(firstKey.key);
    expect(JSON.stringify(listed.body)).not.toContain(secondKey.key);

    const sorted = sortApiKeys(body.keys);
    expect(sorted.map((item) => item.name)).toEqual(['Full access', 'Read only']);
    expect(formatApiKeySummary(body.keys)).toMatch(/^2 active keys$/);
  });
});

describe('API key list data in the browser edition', () => {
  it('keeps key metadata local to this browser and never returns the secret key in lists', async () => {
    const { storage, dump } = recordingStorage();
    const backend = new BrowserBackend(storage);
    const created = (await backend.request('POST', '/api/api-keys', {
      name: 'Local automation',
      scopes: ['read', 'run'],
      expiresInDays: 30,
    })) as { key: string; meta: ApiKeyMeta };
    expect(created.key).toMatch(/^trm_/);
    expect(created.meta.name).toBe('Local automation');
    expect(created.meta.scopes).toEqual(['read', 'run']);
    expect(created.meta.expiresAt).toBeTruthy();

    const listed = (await backend.request('GET', '/api/api-keys')) as { keys: ApiKeyMeta[] };
    expect(listed.keys).toHaveLength(1);
    expect(listed.keys[0]).toMatchObject({
      id: created.meta.id,
      name: 'Local automation',
      prefix: created.meta.prefix,
      scopes: ['read', 'run'],
    });
    expect(listed.keys[0].expiresAt).toBe(created.meta.expiresAt);
    expect(listed.keys[0]).not.toHaveProperty('key');
    expect(listed.keys[0]).not.toHaveProperty('hash');
    expect(JSON.stringify(listed)).not.toContain(created.key);
    expect(dump()).not.toContain(created.key);

    // A second browser profile (separate storage) cannot see this browser's keys.
    const other = new BrowserBackend(recordingStorage().storage);
    const otherList = (await other.request('GET', '/api/api-keys')) as { keys: ApiKeyMeta[] };
    expect(otherList.keys).toEqual([]);

    // Reloading the same browser profile keeps the metadata, still without the secret.
    const reloaded = new BrowserBackend(storage);
    const afterReload = (await reloaded.request('GET', '/api/api-keys')) as { keys: ApiKeyMeta[] };
    expect(afterReload.keys).toHaveLength(1);
    expect(afterReload.keys[0].name).toBe('Local automation');
    expect(JSON.stringify(afterReload)).not.toContain(created.key);
    expect(dump()).not.toContain(created.key);
  });
});
