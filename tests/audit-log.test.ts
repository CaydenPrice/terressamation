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
import {
  AUDIT_EVENTS,
  AUDIT_LOG_LIMIT,
  auditActorLabel,
  auditEventLabel,
  filterAuditLog,
  newAuditLogId,
  normalizeAuditLog,
  normalizeAuditLogEntry,
  parseAuditLogFilters,
  sanitizeAuditText,
  type AuditLogEntry,
} from '../shared/audit-log';

const STUDIO_KEY = 'studio-test-key-audit-log-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };

function makeEntry(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id: `aud_${Math.random().toString(36).slice(2, 12)}`,
    at: new Date().toISOString(),
    event: 'workflow.created',
    outcome: 'success',
    actor: 'studio',
    ...overrides,
  };
}

describe('audit log helpers', () => {
  it('masks secret-looking text, strips control characters, and clamps labels', () => {
    expect(sanitizeAuditText('Bearer SUPER_SECRET', 120)).toBe('Bearer [redacted]');
    expect(sanitizeAuditText('key trm_abcdef123456 used', 120)).toBe('key [redacted] used');
    expect(sanitizeAuditText('model sk-abcdef123456', 120)).toBe('model [redacted]');
    expect(sanitizeAuditText('line one\nline two\tend', 120)).toBe('line one line two end');
    expect(sanitizeAuditText('x'.repeat(300), 40)).toHaveLength(40);
    expect(sanitizeAuditText('   ', 40)).toBeUndefined();
    expect(sanitizeAuditText(42, 40)).toBeUndefined();
  });

  it('normalizes valid entries and rejects corrupt core fields', () => {
    const normalized = normalizeAuditLogEntry({
      id: 'aud_1',
      at: '2026-01-02T03:04:05.000Z',
      event: 'workflow.created',
      outcome: 'success',
      actor: 'studio',
      targetType: 'workflow',
      targetId: 'wf_1',
      targetName: 'Lead flow\nwith newline',
      detail: 'Created with Bearer LEAK123',
      requestId: 'req-12345678',
      extra: 'ignored',
    });
    expect(normalized).toEqual({
      id: 'aud_1',
      at: '2026-01-02T03:04:05.000Z',
      event: 'workflow.created',
      outcome: 'success',
      actor: 'studio',
      targetType: 'workflow',
      targetId: 'wf_1',
      targetName: 'Lead flow with newline',
      detail: 'Created with Bearer [redacted]',
      requestId: 'req-12345678',
    });

    expect(normalizeAuditLogEntry({ ...normalized, event: 'made.up' })).toBeNull();
    expect(normalizeAuditLogEntry({ ...normalized, outcome: 'maybe' })).toBeNull();
    expect(normalizeAuditLogEntry({ ...normalized, actor: 'root' })).toBeNull();
    expect(normalizeAuditLogEntry({ ...normalized, id: '' })).toBeNull();

    const badRequestId = normalizeAuditLogEntry({ ...normalized, requestId: 'bad id with spaces' });
    expect(badRequestId?.requestId).toBeUndefined();
    const badDate = normalizeAuditLogEntry({ ...normalized, at: 'not-a-date' });
    expect(badDate && Number.isFinite(Date.parse(badDate.at))).toBe(true);
  });

  it('deduplicates, caps, filters, and validates queries', () => {
    const entries = Array.from({ length: AUDIT_LOG_LIMIT + 5 }, (_, index) =>
      makeEntry({ id: `aud_${index}`, event: index % 2 === 0 ? 'workflow.created' : 'auth.failed', outcome: index % 2 === 0 ? 'success' : 'failure' }),
    );
    const normalized = normalizeAuditLog(entries);
    expect(normalized).toHaveLength(AUDIT_LOG_LIMIT);
    expect(normalized[0].id).toBe('aud_0');
    expect(normalizeAuditLog([entries[0], entries[0], entries[1]])).toHaveLength(2);

    expect(filterAuditLog(entries, { event: 'auth.failed' }).every((entry) => entry.event === 'auth.failed')).toBe(true);
    expect(filterAuditLog(entries, { outcome: 'failure', limit: 3 })).toHaveLength(3);
    expect(filterAuditLog(entries, { limit: 99999 })).toHaveLength(AUDIT_LOG_LIMIT);
    expect(filterAuditLog(entries, { limit: 0 })).toHaveLength(1);

    expect(parseAuditLogFilters({})).toEqual({ filters: { limit: 100 } });
    expect(parseAuditLogFilters({ event: 'workflow.created', outcome: 'success', limit: '5' })).toEqual({
      filters: { event: 'workflow.created', outcome: 'success', limit: 5 },
    });
    expect(parseAuditLogFilters({ event: 'nope' })).toEqual({ error: 'Unknown audit event.' });
    expect(parseAuditLogFilters({ outcome: 'nope' })).toEqual({ error: 'Unknown audit outcome.' });
    expect(parseAuditLogFilters({ limit: '99999' })).toEqual({ filters: { limit: AUDIT_LOG_LIMIT } });

    expect(AUDIT_EVENTS).toContain('auth.failed');
    expect(auditEventLabel('workflow.created')).toBe('Workflow created');
    expect(auditEventLabel('unknown.event')).toBe('unknown.event');
    expect(auditActorLabel('studio')).toBe('Studio');
    expect(auditActorLabel('api_key')).toBe('API key');
    expect(newAuditLogId()).toMatch(/^aud_/);
  });
});

describe('server audit log', () => {
  let dir: string;
  let store: Store;
  let app: Express;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-audit-log-'));
    store = new Store(dir);
    app = createApp(store, { accessKey: STUDIO_KEY });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function auditEntries(query = '?limit=1000'): Promise<AuditLogEntry[]> {
    const res = await request(app).get(`/api/audit-log${query}`).set(AUTH);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.entries as AuditLogEntry[];
  }

  it('records workflow, key, connection, variable, settings, and auth events without secrets', async () => {
    // Studio auth is required to read the log and no missing-key request creates noise.
    const unauth = await request(app).get('/api/audit-log');
    expect(unauth.status).toBe(401);
    expect((await request(app).get('/api/audit-log')).body.code).toBe('access_key_required');

    const wrongKey = 'wrong-studio-key-secret-999';
    const rejected = await request(app)
      .get('/api/workflows')
      .set('Authorization', `Bearer ${wrongKey}`);
    expect(rejected.status).toBe(401);
    const rejectedId = String(rejected.headers['x-request-id']);

    const createdWorkflow = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({
        name: 'Audit target',
        workflow: {
          nodes: [
            {
              id: 'manual',
              type: 'trigger.manual',
              name: 'Manual',
              position: { x: 0, y: 0 },
              config: {},
            },
          ],
          edges: [],
        },
      });
    expect(createdWorkflow.status, JSON.stringify(createdWorkflow.body)).toBe(201);
    const workflowId = createdWorkflow.body.workflow.id as string;

    const renamed = await request(app)
      .put(`/api/workflows/${workflowId}`)
      .set(AUTH)
      .send({ name: 'Audit renamed' });
    expect(renamed.status).toBe(200);
    const published = await request(app).put(`/api/workflows/${workflowId}`).set(AUTH).send({ active: true });
    expect(published.status).toBe(200);
    const duplicated = await request(app).post(`/api/workflows/${workflowId}/duplicate`).set(AUTH).send({});
    expect(duplicated.status).toBe(201);
    const duplicateId = duplicated.body.workflow.id as string;

    const versions = await request(app).get(`/api/workflows/${workflowId}/versions`).set(AUTH);
    expect(versions.status).toBe(200);
    expect(versions.body.versions.length).toBeGreaterThan(0);
    const versionId = versions.body.versions[0].id as string;
    const restored = await request(app)
      .post(`/api/workflows/${workflowId}/versions/${versionId}/restore`)
      .set(AUTH)
      .send({});
    expect(restored.status).toBe(200);

    const deletedWorkflow = await request(app).delete(`/api/workflows/${duplicateId}`).set(AUTH);
    expect(deletedWorkflow.status).toBe(200);

    const createdKey = await request(app)
      .post('/api/api-keys')
      .set(AUTH)
      .send({ name: 'Audit key', scopes: ['read', 'write'], expiresInDays: 30 });
    expect(createdKey.status).toBe(201);
    const rawKey = createdKey.body.key as string;
    const keyId = createdKey.body.meta.id as string;
    const revokedKey = await request(app).delete(`/api/api-keys/${keyId}`).set(AUTH);
    expect(revokedKey.status).toBe(200);

    const createdConnection = await request(app)
      .post('/api/credentials')
      .set(AUTH)
      .send({
        name: 'Audit connection',
        type: 'http',
        data: { headers: { Authorization: 'Bearer CONNECTION_SECRET_VALUE' } },
      });
    expect(createdConnection.status).toBe(201);
    const connectionId = createdConnection.body.credential.id as string;
    const deletedConnection = await request(app).delete(`/api/credentials/${connectionId}`).set(AUTH);
    expect(deletedConnection.status).toBe(200);

    const createdVariable = await request(app)
      .post('/api/variables')
      .set(AUTH)
      .send({ name: 'AUDIT_SECRET', value: 'VARIABLE_SECRET_VALUE' });
    expect(createdVariable.status).toBe(201);
    const variableId = createdVariable.body.variable.id as string;
    const updatedVariable = await request(app)
      .put(`/api/variables/${variableId}`)
      .set(AUTH)
      .send({ name: 'AUDIT_RENAMED', value: 'VARIABLE_SECRET_VALUE_2' });
    expect(updatedVariable.status).toBe(200);
    const deletedVariable = await request(app).delete(`/api/variables/${variableId}`).set(AUTH);
    expect(deletedVariable.status).toBe(200);

    const retention = await request(app).put('/api/retention').set(AUTH).send({ maxRuns: 25 });
    expect(retention.status).toBe(200);

    const entries = await auditEntries();
    const events = entries.map((entry) => entry.event);
    for (const expected of [
      'auth.failed',
      'workflow.created',
      'workflow.updated',
      'workflow.published',
      'workflow.duplicated',
      'workflow.restored',
      'workflow.deleted',
      'apikey.created',
      'apikey.revoked',
      'connection.created',
      'connection.deleted',
      'variable.created',
      'variable.updated',
      'variable.deleted',
      'settings.updated',
    ]) {
      expect(events, `missing event ${expected}`).toContain(expected);
    }

    const authEntry = entries.find((entry) => entry.event === 'auth.failed')!;
    expect(authEntry).toMatchObject({
      outcome: 'failure',
      actor: 'studio',
      targetType: 'request',
      detail: 'Rejected studio access key.',
      requestId: rejectedId,
    });
    expect(entries.find((entry) => entry.event === 'workflow.updated')).toMatchObject({
      actor: 'studio',
      targetType: 'workflow',
      targetName: 'Audit renamed',
      detail: 'Updated workflow (name).',
    });
    expect(entries.find((entry) => entry.event === 'workflow.published')).toMatchObject({
      targetId: workflowId,
      detail: 'Published workflow.',
    });
    expect(entries.find((entry) => entry.event === 'apikey.created')).toMatchObject({
      targetType: 'apikey',
      targetName: 'Audit key',
      detail: expect.stringContaining('read, write'),
    });
    expect(entries.find((entry) => entry.event === 'variable.updated')).toMatchObject({
      targetName: 'AUDIT_RENAMED',
      detail: 'Renamed variable from "AUDIT_SECRET".',
    });
    expect(entries.find((entry) => entry.event === 'settings.updated')).toMatchObject({
      targetType: 'settings',
      targetName: 'Retention',
    });
    expect(entries.find((entry) => entry.event === 'workflow.deleted')).toMatchObject({
      targetId: duplicateId,
      targetName: 'Audit renamed copy',
    });

    const serialized = JSON.stringify(entries);
    for (const secret of [STUDIO_KEY, wrongKey, rawKey, 'CONNECTION_SECRET_VALUE', 'VARIABLE_SECRET_VALUE']) {
      expect(serialized).not.toContain(secret);
    }
    const persisted = fs.readFileSync(path.join(dir, 'audit-log.json'), 'utf8');
    for (const secret of [STUDIO_KEY, wrongKey, rawKey, 'CONNECTION_SECRET_VALUE', 'VARIABLE_SECRET_VALUE']) {
      expect(persisted).not.toContain(secret);
    }
    expect(fs.statSync(path.join(dir, 'audit-log.json')).mode & 0o777).toBe(0o600);
  });

  it('records API key actors and failures for the v1 API with matching scopes', async () => {
    const writeKey = await request(app)
      .post('/api/api-keys')
      .set(AUTH)
      .send({ name: 'Writer', scopes: ['read', 'run', 'write'] });
    expect(writeKey.status).toBe(201);
    const writeRaw = writeKey.body.key as string;
    const writeAuth = { Authorization: `Bearer ${writeRaw}` };

    const created = await request(app)
      .post('/api/v1/workflows')
      .set(writeAuth)
      .send({ name: 'API workflow' });
    expect(created.status).toBe(201);
    const workflowId = created.body.workflow.id as string;
    const put = await request(app)
      .put(`/api/v1/workflows/${workflowId}`)
      .set(writeAuth)
      .send({ name: 'API renamed' });
    expect(put.status).toBe(200);
    const activated = await request(app).post(`/api/v1/workflows/${workflowId}/activate`).set(writeAuth).send({});
    expect(activated.status).toBe(200);
    const deactivated = await request(app).post(`/api/v1/workflows/${workflowId}/deactivate`).set(writeAuth).send({});
    expect(deactivated.status).toBe(200);
    const deleted = await request(app).delete(`/api/v1/workflows/${workflowId}`).set(writeAuth);
    expect(deleted.status).toBe(200);

    const readKey = await request(app)
      .post('/api/api-keys')
      .set(AUTH)
      .send({ name: 'Reader', scopes: ['read'] });
    const readRaw = readKey.body.key as string;
    const forbidden = await request(app)
      .put('/api/v1/workflows/missing')
      .set('Authorization', `Bearer ${readRaw}`)
      .send({ name: 'Nope' });
    expect(forbidden.status).toBe(403);
    const invalid = await request(app)
      .get('/api/v1/workflows')
      .set('Authorization', 'Bearer trm_invalid_secret_key_value');
    expect(invalid.status).toBe(401);

    const entries = await auditEntries();
    expect(entries.find((entry) => entry.event === 'workflow.created' && entry.actor === 'api_key')).toMatchObject({
      targetName: 'API workflow',
      detail: 'Created workflow via API.',
    });
    expect(entries.find((entry) => entry.event === 'workflow.updated' && entry.actor === 'api_key')).toMatchObject({
      targetName: 'API renamed',
    });
    expect(entries.find((entry) => entry.event === 'workflow.published' && entry.actor === 'api_key')).toBeTruthy();
    expect(entries.find((entry) => entry.event === 'workflow.unpublished' && entry.actor === 'api_key')).toBeTruthy();
    expect(entries.find((entry) => entry.event === 'workflow.deleted' && entry.actor === 'api_key')).toBeTruthy();

    const failures = entries.filter((entry) => entry.event === 'auth.failed');
    expect(failures.some((entry) => entry.actor === 'api_key' && entry.detail === 'Missing or invalid API key.')).toBe(true);
    expect(failures.some((entry) => entry.actor === 'api_key' && (entry.detail ?? '').includes('"write" scope'))).toBe(true);
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain(writeRaw);
    expect(serialized).not.toContain(readRaw);
    expect(serialized).not.toContain('trm_invalid_secret_key_value');
  });

  it('filters, persists across reloads, caps loaded history, and has no clear endpoint', async () => {
    await request(app).post('/api/workflows').set(AUTH).send({ name: 'Filter flow' });
    await request(app).get('/api/workflows').set('Authorization', 'Bearer wrong-key');
    await request(app).get('/api/workflows');

    const created = await auditEntries('?event=workflow.created');
    expect(created).toHaveLength(1);
    expect(created[0].event).toBe('workflow.created');
    const failures = await auditEntries('?outcome=failure');
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.every((entry) => entry.outcome === 'failure')).toBe(true);
    const limited = await auditEntries('?limit=1');
    expect(limited).toHaveLength(1);
    expect(limited[0].event).toBe('auth.failed');
    expect(created.every((entry) => entry.event === 'workflow.created')).toBe(true);

    const badEvent = await request(app).get('/api/audit-log?event=nope').set(AUTH);
    expect(badEvent.status).toBe(400);
    expect(badEvent.body).toEqual({ error: 'Unknown audit event.' });
    const badOutcome = await request(app).get('/api/audit-log?outcome=nope').set(AUTH);
    expect(badOutcome.status).toBe(400);
    expect(badOutcome.body).toEqual({ error: 'Unknown audit outcome.' });

    // Append-only: no delete/clear endpoint is exposed.
    expect((await request(app).delete('/api/audit-log').set(AUTH)).status).toBe(404);

    const beforeReload = await auditEntries();
    const reloaded = new Store(dir);
    const reloadedApp = createApp(reloaded, { accessKey: STUDIO_KEY });
    const after = await request(reloadedApp).get('/api/audit-log?limit=1000').set(AUTH);
    expect(after.status).toBe(200);
    expect(after.body.entries).toEqual(beforeReload);

    // Loading a large seeded history keeps the newest 1,000 rows in order.
    const capDir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-audit-cap-'));
    try {
      const seeded = Array.from({ length: AUDIT_LOG_LIMIT + 7 }, (_, index) =>
        makeEntry({ id: `aud_seed_${index}`, targetName: `Target ${index}` }),
      );
      fs.writeFileSync(path.join(capDir, 'audit-log.json'), JSON.stringify({ entries: seeded }), { mode: 0o600 });
      const capStore = new Store(capDir);
      const capped = capStore.listAuditLog({ limit: AUDIT_LOG_LIMIT });
      expect(capped).toHaveLength(AUDIT_LOG_LIMIT);
      expect(capped[0].id).toBe('aud_seed_0');
      expect(capped.some((entry) => entry.id === `aud_seed_${AUDIT_LOG_LIMIT}`)).toBe(false);
      expect(fs.statSync(path.join(capDir, 'audit-log.json')).mode & 0o777).toBe(0o600);
    } finally {
      fs.rmSync(capDir, { recursive: true, force: true });
    }
  });

  it('throttles repeated failed-auth audit writes', async () => {
    for (let i = 0; i < 25; i += 1) {
      const res = await request(app).get('/api/v1/workflows').set('Authorization', `Bearer invalid-key-${i}`);
      expect(res.status).toBe(401);
    }
    const entries = await auditEntries('?event=auth.failed');
    const apiFails = entries.filter(
      (entry) => entry.actor === 'api_key' && entry.detail === 'Missing or invalid API key.',
    );
    expect(apiFails.length).toBeGreaterThan(0);
    expect(apiFails.length).toBeLessThanOrEqual(20);
  });
});

describe('browser audit log parity', () => {
  it('records local events, v1 key events, persists locally, and never stores values', async () => {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    expect(((await backend.request('GET', '/api/audit-log')) as { entries: AuditLogEntry[] }).entries).toEqual([]);

    const createdWorkflow = (await backend.request('POST', '/api/workflows', { name: 'Local audit flow' })) as {
      workflow: { id: string; name: string };
    };
    const workflowId = createdWorkflow.workflow.id;
    await backend.request('PUT', `/api/workflows/${workflowId}`, { name: 'Local audit renamed' });
    await backend.request('PUT', `/api/workflows/${workflowId}`, { active: true });
    const duplicate = (await backend.request('POST', `/api/workflows/${workflowId}/duplicate`, {})) as {
      workflow: { id: string };
    };
    const versions = (await backend.request('GET', `/api/workflows/${workflowId}/versions`)) as {
      versions: { id: string }[];
    };
    if (versions.versions.length > 0) {
      await backend.request(
        'POST',
        `/api/workflows/${workflowId}/versions/${versions.versions[0].id}/restore`,
        {},
      );
    }
    await backend.request('DELETE', `/api/workflows/${duplicate.workflow.id}`);

    const createdKey = (await backend.request('POST', '/api/api-keys', {
      name: 'Local key',
      scopes: ['read', 'write'],
    })) as { key: string; meta: { id: string } };
    const localKey = createdKey.key;
    await backend.request('DELETE', `/api/api-keys/${createdKey.meta.id}`);

    const connection = (await backend.request('POST', '/api/credentials', {
      name: 'Local connection',
      type: 'http',
      data: { headers: { Authorization: 'Bearer LOCAL_CONNECTION_SECRET' } },
    })) as { credential: { id: string } };
    await backend.request('DELETE', `/api/credentials/${connection.credential.id}`);

    const variable = (await backend.request('POST', '/api/variables', {
      name: 'LOCAL_SECRET',
      value: 'LOCAL_VARIABLE_SECRET',
    })) as { variable: { id: string } };
    await backend.request('PUT', `/api/variables/${variable.variable.id}`, {
      name: 'LOCAL_RENAMED',
      value: 'LOCAL_VARIABLE_SECRET_2',
    });
    await backend.request('DELETE', `/api/variables/${variable.variable.id}`);

    await backend.request('PUT', '/api/retention', { maxRuns: 20 });

    // v1 API actions using a fresh key are attributed to api_key.
    const v1Key = (await backend.request('POST', '/api/api-keys', {
      name: 'Local writer',
      scopes: ['read', 'run', 'write'],
    })) as { key: string; meta: { id: string } };
    const v1Raw = v1Key.key;
    const v1Workflow = (await backend.request(
      'POST',
      '/api/v1/workflows',
      { name: 'Local API flow' },
      { headers: { Authorization: `Bearer ${v1Raw}` } },
    )) as { workflow: { id: string } };
    await backend.request(
      'PUT',
      `/api/v1/workflows/${v1Workflow.workflow.id}`,
      { name: 'Local API renamed' },
      { headers: { Authorization: `Bearer ${v1Raw}` } },
    );
    await backend.request(
      'POST',
      `/api/v1/workflows/${v1Workflow.workflow.id}/activate`,
      {},
      { headers: { Authorization: `Bearer ${v1Raw}` } },
    );
    await backend.request(
      'DELETE',
      `/api/v1/workflows/${v1Workflow.workflow.id}`,
      undefined,
      { headers: { Authorization: `Bearer ${v1Raw}` } },
    );
    await expect(
      backend.request('GET', '/api/v1/workflows', undefined, { headers: { Authorization: 'Bearer trm_bad_local_key' } }),
    ).rejects.toMatchObject({ status: 401 });

    const { entries } = (await backend.request('GET', '/api/audit-log?limit=1000')) as { entries: AuditLogEntry[] };
    const events = entries.map((entry) => entry.event);
    for (const expected of [
      'workflow.created',
      'workflow.updated',
      'workflow.published',
      'workflow.duplicated',
      'workflow.deleted',
      'workflow.restored',
      'apikey.created',
      'apikey.revoked',
      'connection.created',
      'connection.deleted',
      'variable.created',
      'variable.updated',
      'variable.deleted',
      'settings.updated',
      'auth.failed',
    ]) {
      expect(events, `missing event ${expected}`).toContain(expected);
    }
    const localCreated = entries.find((entry) => entry.event === 'workflow.created' && entry.actor === 'local');
    expect(localCreated?.targetName).toBe('Local audit flow');
    const keyEntries = entries.filter((entry) => entry.event === 'apikey.created');
    expect(keyEntries.some((entry) => entry.targetName === 'Local key' && entry.actor === 'local')).toBe(true);
    expect(keyEntries.some((entry) => entry.targetName === 'Local writer' && entry.actor === 'local')).toBe(true);
    expect(entries.find((entry) => entry.event === 'workflow.created' && entry.actor === 'api_key')).toMatchObject({
      targetName: 'Local API flow',
      detail: 'Created workflow via API.',
    });
    expect(entries.find((entry) => entry.event === 'auth.failed')).toMatchObject({
      outcome: 'failure',
      actor: 'api_key',
      detail: 'Missing or invalid API key.',
    });
    expect(entries.find((entry) => entry.event === 'variable.updated')).toMatchObject({
      targetName: 'LOCAL_RENAMED',
      detail: 'Renamed variable from "LOCAL_SECRET".',
    });

    const serialized = JSON.stringify(entries);
    const stored = storage.getItem('terressamation.browser.v1') ?? '';
    for (const secret of [localKey, v1Raw, 'LOCAL_CONNECTION_SECRET', 'LOCAL_VARIABLE_SECRET', 'trm_bad_local_key']) {
      expect(serialized).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }

    const filtered = (await backend.request('GET', '/api/audit-log?event=apikey.created&outcome=success')) as {
      entries: AuditLogEntry[];
    };
    expect(filtered.entries.length).toBeGreaterThan(0);
    expect(filtered.entries.every((entry) => entry.event === 'apikey.created' && entry.outcome === 'success')).toBe(true);
    await expect(backend.request('GET', '/api/audit-log?event=nope')).rejects.toMatchObject({ status: 400 });
    await expect(backend.request('DELETE', '/api/audit-log')).rejects.toMatchObject({ status: 404 });

    // Reloading the same storage keeps the local audit history.
    const reloaded = new BrowserBackend(storage);
    const after = (await reloaded.request('GET', '/api/audit-log?limit=1000')) as { entries: AuditLogEntry[] };
    expect(after.entries).toEqual(entries);

    // Legacy browser state without auditLog loads with an empty log.
    const legacyStorage = memoryStorage();
    legacyStorage.setItem(
      'terressamation.browser.v1',
      JSON.stringify({ version: 1, seeded: true, workflows: [], executions: [] }),
    );
    const legacy = new BrowserBackend(legacyStorage);
    expect(((await legacy.request('GET', '/api/audit-log')) as { entries: AuditLogEntry[] }).entries).toEqual([]);

    // Seeded browser state keeps only the newest 1,000 entries.
    const capStorage = memoryStorage();
    const seeded = Array.from({ length: AUDIT_LOG_LIMIT + 5 }, (_, index) =>
      makeEntry({ id: `aud_browser_seed_${index}`, targetName: `Local ${index}` }),
    );
    capStorage.setItem(
      'terressamation.browser.v1',
      JSON.stringify({ version: 1, seeded: true, workflows: [], executions: [], auditLog: seeded }),
    );
    const capStore = new BrowserStore(capStorage);
    const capped = capStore.listAuditLog({ limit: AUDIT_LOG_LIMIT });
    expect(capped).toHaveLength(AUDIT_LOG_LIMIT);
    expect(capped[0].id).toBe('aud_browser_seed_0');
    expect(capped.some((entry) => entry.id === `aud_browser_seed_${AUDIT_LOG_LIMIT}`)).toBe(false);
  });
});

describe('audit log page and routing wiring', () => {
  it('adds a route, sidebar link, title, filters, and accessible states', () => {
    const page = fs.readFileSync(path.resolve('src/pages/AuditLog.tsx'), 'utf8');
    expect(page).toContain('<AppShell active="audit-log">');
    expect(page).toContain('api.listAuditLog');
    expect(page).toContain('AUDIT_EVENT_DEFINITIONS');
    expect(page).toContain('AUDIT_LOG_LIMIT');
    expect(page).toContain('aria-busy="true"');
    expect(page).toContain('aria-expanded={expanded}');
    expect(page).toContain('aria-controls={`audit-entry-${entry.id}`}');
    expect(page).toContain('role="alert"');
    expect(page).toContain('role="note"');
    expect(page).toContain('role="list"');
    expect(page).toContain('Local to this browser.');
    expect(page).toContain('Local to this server.');
    expect(page).toContain('audit-log.json');
    expect(page).toContain('Audit <em className="hl">log.</em>');
    expect(page).not.toContain('dangerouslySetInnerHTML');
    expect(page).not.toContain('api.clearAuditLog');

    const app = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(app).toContain("import { AuditLog } from './pages/AuditLog';");
    expect(app).toContain('<Route path="/audit-log" element={<AuditLog />} />');

    const shell = fs.readFileSync(path.resolve('src/components/AppShell.tsx'), 'utf8');
    expect(shell).toContain("| 'audit-log'");
    expect(shell).toContain("'/audit-log': 'Audit log'");

    const sidebar = fs.readFileSync(path.resolve('src/components/Sidebar.tsx'), 'utf8');
    expect(sidebar).toContain("| 'audit-log'");
    expect(sidebar).toContain("{ id: 'audit-log', label: 'Audit log', to: '/audit-log', icon: ShieldCheck }");

    const api = fs.readFileSync(path.resolve('src/lib/api.ts'), 'utf8');
    expect(api).toContain('async listAuditLog');
    expect(api).toContain('/api/audit-log');

    const css = fs.readFileSync(path.resolve('src/styles/audit-log.css'), 'utf8');
    expect(css).toContain('.audit-page');
    expect(css).toContain("html[data-theme='dark'] .audit-page");
    expect(css).toContain(':focus-visible');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('@media (forced-colors: active)');
    expect(css).not.toContain('filter: invert');

    const docs = fs.readFileSync(path.resolve('docs/FEATURES.md'), 'utf8');
    expect(docs).toContain('| Audit log | S |');
    expect(docs).toContain('| Audit events | S |');
  });
});
