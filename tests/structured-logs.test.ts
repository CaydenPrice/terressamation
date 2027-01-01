import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  configureLogging,
  createLogger,
  envLogConfig,
  getLogConfig,
  logError,
  logInfo,
  parseLogFormat,
  parseLogLevel,
  requestLoggingEnabled,
  resetLogging,
  sanitizeLogFields,
  type LogStream,
} from '../server/log';
import { createApp } from '../server/app';
import { Store } from '../server/store';

const FIXED_TIME = new Date('2027-01-01T12:00:00.000Z');

function capture(): { lines: string[]; stream: LogStream; records: () => Record<string, unknown>[] } {
  const lines: string[] = [];
  return {
    lines,
    stream: {
      write(chunk: string) {
        lines.push(...chunk.split('\n').filter((line) => line.length > 0));
        return true;
      },
    },
    records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

let dir: string;
let store: Store;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-logs-'));
  store = new Store(dir);
  resetLogging();
});

afterEach(() => {
  resetLogging();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('logger configuration and formatting', () => {
  it('parses formats and levels with safe defaults', () => {
    expect(parseLogFormat('json')).toBe('json');
    expect(parseLogFormat(' JSON ')).toBe('json');
    expect(parseLogFormat('pretty')).toBe('pretty');
    expect(parseLogFormat('xml')).toBe('pretty');
    expect(parseLogFormat(undefined)).toBe('pretty');
    expect(parseLogLevel('DEBUG')).toBe('debug');
    expect(parseLogLevel('warn')).toBe('warn');
    expect(parseLogLevel('error')).toBe('error');
    expect(parseLogLevel('verbose')).toBe('info');
    expect(parseLogLevel(null)).toBe('info');
  });

  it('reads environment defaults and enables request logs in JSON mode or by opt-in', () => {
    expect(envLogConfig({})).toEqual({ format: 'pretty', level: 'info', requestLogs: false });
    expect(
      envLogConfig({
        TERRESSAMATION_LOG_FORMAT: 'json',
        TERRESSAMATION_LOG_LEVEL: 'warn',
        TERRESSAMATION_LOG_REQUESTS: '0',
      }),
    ).toEqual({ format: 'json', level: 'warn', requestLogs: true });
    expect(envLogConfig({ TERRESSAMATION_LOG_FORMAT: 'bogus', TERRESSAMATION_LOG_LEVEL: 'loud' })).toEqual({
      format: 'pretty',
      level: 'info',
      requestLogs: false,
    });
    expect(envLogConfig({ TERRESSAMATION_LOG_REQUESTS: '1' }).requestLogs).toBe(true);
    expect(envLogConfig({ TERRESSAMATION_LOG_REQUESTS: 'yes' }).requestLogs).toBe(true);
    expect(envLogConfig({ TERRESSAMATION_LOG_REQUESTS: 'false' }).requestLogs).toBe(false);
  });

  it('writes one JSON object per line with time, level, msg, and fields', () => {
    const cap = capture();
    const logger = createLogger({ format: 'json', level: 'debug', stream: cap.stream, now: () => FIXED_TIME });
    logger.debug('debug event', { step: 1 });
    logger.info('hello', { workflowId: 'wf_1', count: 2, ok: true });
    logger.warn('careful');
    logger.error('failed', { error: 'boom' });

    expect(cap.lines).toHaveLength(4);
    const records = cap.records();
    for (const record of records) {
      expect(record.time).toBe(FIXED_TIME.toISOString());
      expect(typeof record.level).toBe('string');
      expect(typeof record.msg).toBe('string');
    }
    expect(records[0]).toMatchObject({ level: 'debug', msg: 'debug event', step: 1 });
    expect(records[1]).toMatchObject({ level: 'info', msg: 'hello', workflowId: 'wf_1', count: 2, ok: true });
    expect(records[2]).toEqual({ time: FIXED_TIME.toISOString(), level: 'warn', msg: 'careful' });
    expect(records[3]).toMatchObject({ level: 'error', msg: 'failed', error: 'boom' });
  });

  it('filters below the configured level and supports child fields and reserved keys', () => {
    const cap = capture();
    const logger = createLogger({ format: 'json', level: 'warn', stream: cap.stream, now: () => FIXED_TIME });
    expect(logger.isLevelEnabled('debug')).toBe(false);
    expect(logger.isLevelEnabled('info')).toBe(false);
    expect(logger.isLevelEnabled('warn')).toBe(true);
    expect(logger.isLevelEnabled('error')).toBe(true);
    logger.debug('skip debug');
    logger.info('skip info');
    const child = logger.child({ component: 'webhook', requestId: 'parent-id' });
    child.warn('kept', { requestId: 'child-id', ok: true });
    child.error('also kept');
    expect(cap.records()).toHaveLength(2);
    expect(cap.records()[0]).toMatchObject({
      level: 'warn',
      msg: 'kept',
      component: 'webhook',
      requestId: 'child-id',
      ok: true,
    });
    expect(cap.records()[1]).toMatchObject({ level: 'error', msg: 'also kept', component: 'webhook', requestId: 'parent-id' });

    const cap2 = capture();
    const second = createLogger({ format: 'json', stream: cap2.stream, now: () => FIXED_TIME });
    second.info('original', { time: 'fake', level: 'debug', msg: 'overridden', ok: 1 });
    expect(cap2.records()[0]).toEqual({
      time: FIXED_TIME.toISOString(),
      level: 'info',
      msg: 'original',
      ok: 1,
    });
  });

  it('keeps a readable pretty default that is not JSON', () => {
    const cap = capture();
    const logger = createLogger({ format: 'pretty', stream: cap.stream });
    logger.info('hello world', { requestId: 'req-12345678', count: 2 });
    expect(cap.lines[0]).toBe('[terressamation] hello world requestId=req-12345678 count=2');
    expect(() => JSON.parse(cap.lines[0])).toThrow();
    const defaultLogger = createLogger({ format: 'not-a-format', stream: cap.stream });
    expect(defaultLogger.format).toBe('pretty');
    defaultLogger.info('fallback');
    expect(cap.lines[1]).toBe('[terressamation] fallback');
  });

  it('redacts sensitive keys, nested values, and secret-looking text', () => {
    const fields = sanitizeLogFields({
      apiKey: 'sk-live-secret-123456',
      password: 'hunter2',
      token: 'tok-abc',
      secret: 's3',
      accessKey: 'access-secret',
      authorization: 'Bearer abcdefgh',
      headers: { Authorization: 'Bearer abcdefgh', Cookie: 'sid=1', 'x-safe': 'yes' },
      nested: { query: { token: 'q-secret', safe: 'ok' }, signature: 'sig', credential: 'cred' },
      note: 'failed with Bearer supersecrettoken123 and trm_abcdefgh12345 and api_key=querysecret',
      safe: 'visible',
    });
    const serialized = JSON.stringify(fields);
    expect(fields.apiKey).toBe('[redacted]');
    expect(fields.password).toBe('[redacted]');
    expect(fields.token).toBe('[redacted]');
    expect(fields.secret).toBe('[redacted]');
    expect(fields.accessKey).toBe('[redacted]');
    expect(fields.authorization).toBe('[redacted]');
    expect(fields.headers).toEqual({ Authorization: '[redacted]', Cookie: '[redacted]', 'x-safe': 'yes' });
    expect(fields.nested).toEqual({ query: { token: '[redacted]', safe: 'ok' }, signature: '[redacted]', credential: '[redacted]' });
    expect(fields.note).toContain('Bearer [redacted]');
    expect(fields.note).toContain('api_key=[redacted]');
    expect(fields.safe).toBe('visible');
    for (const secret of [
      'sk-live-secret-123456',
      'hunter2',
      'tok-abc',
      's3',
      'access-secret',
      'abcdefgh',
      'sid=1',
      'q-secret',
      'supersecrettoken123',
      'trm_abcdefgh12345',
      'querysecret',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('caps strings, arrays, depth, and safely handles cycles and Error objects', () => {
    const cap = capture();
    const logger = createLogger({ format: 'json', stream: cap.stream, now: () => FIXED_TIME });
    const cyclic: Record<string, unknown> = { safe: 'value' };
    cyclic.self = cyclic;
    const deep = { a: { b: { c: { d: { e: 'too deep' } } } } };
    const error = new Error('failed with Bearer abcdefgh1234');
    error.stack = 'Error: stack with secret stack-value-123';
    logger.info('limits', {
      big: 'x'.repeat(700),
      cyclic,
      deep,
      items: Array.from({ length: 55 }, (_, index) => index),
      error,
    });
    const record = cap.records()[0] as {
      big: string;
      cyclic: { safe: string; self: string };
      deep: unknown;
      items: unknown[];
      error: { name: string; message: string; stack?: string };
    };
    expect(record.big.length).toBeLessThanOrEqual(500);
    expect(record.big.endsWith('…')).toBe(true);
    expect(record.cyclic).toEqual({ safe: 'value', self: '[circular]' });
    expect(JSON.stringify(record.deep)).toContain('[truncated]');
    expect(record.items).toHaveLength(51);
    expect(record.items[50]).toBe('[truncated]');
    expect(record.error).toEqual({ name: 'Error', message: 'failed with Bearer [redacted]' });
    expect(record.error.stack).toBeUndefined();
    expect(cap.lines[0]).not.toContain('stack-value-123');
    expect(cap.lines[0]).not.toContain('too deep');
  });

  it('configureLogging switches the module logger and resetLogging restores defaults', () => {
    const cap = capture();
    configureLogging({ format: 'json', level: 'debug', stream: cap.stream, now: () => FIXED_TIME, requestLogs: true });
    expect(getLogConfig()).toEqual({ format: 'json', level: 'debug', requestLogs: true });
    expect(requestLoggingEnabled()).toBe(true);
    logInfo('configured', { ok: true });
    logError('wrong', { code: 7 });
    expect(cap.records()).toHaveLength(2);
    expect(cap.records()[0]).toMatchObject({ time: FIXED_TIME.toISOString(), level: 'info', msg: 'configured', ok: true });
    resetLogging();
    expect(getLogConfig()).toEqual({ format: 'pretty', level: 'info', requestLogs: false });
  });

  it('never throws when the output stream fails', () => {
    const broken: LogStream = {
      write() {
        throw new Error('stream is down');
      },
    };
    const logger = createLogger({ format: 'json', stream: broken });
    expect(() => logger.info('hello')).not.toThrow();
    configureLogging({ format: 'json', stream: broken });
    expect(() => logInfo('also safe')).not.toThrow();
    expect(() => logError('error safe')).not.toThrow();
  });
});

describe('request IDs and structured request logs', () => {
  it('adds x-request-id and logs completed API requests without query values', async () => {
    const cap = capture();
    configureLogging({ format: 'json', stream: cap.stream, now: () => FIXED_TIME });
    const app = createApp(store);
    const res = await request(app)
      .get('/api/health?token=querysecretvalue&api_key=anothersecret')
      .set('x-request-id', 'client-req-12345')
      .set('Authorization', 'Bearer header-secret-token')
      .set('x-terressamation-key', 'studio-header-secret');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('client-req-12345');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toMatchObject({ ok: true, service: 'terressamation' });

    const records = cap.records();
    const completed = records.find((record) => record.msg === 'request completed');
    expect(completed).toMatchObject({
      time: FIXED_TIME.toISOString(),
      level: 'info',
      msg: 'request completed',
      requestId: 'client-req-12345',
      method: 'GET',
      path: '/api/health',
      status: 200,
    });
    expect(typeof completed?.durationMs).toBe('number');
    expect(Number(completed?.durationMs)).toBeGreaterThanOrEqual(0);
    const serialized = cap.lines.join('\n');
    for (const secret of ['querysecretvalue', 'anothersecret', 'header-secret-token', 'studio-header-secret']) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('rejects unsafe incoming request IDs and generates a UUID instead', async () => {
    const cap = capture();
    configureLogging({ format: 'json', stream: cap.stream });
    const app = createApp(store);
    const res = await request(app).get('/api/health').set('x-request-id', 'bad id! with spaces');
    expect(res.status).toBe(200);
    const generated = String(res.headers['x-request-id']);
    expect(generated).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(generated).not.toContain(' ');
    expect(generated).not.toContain('!');
    const completed = cap.records().find((record) => record.msg === 'request completed');
    expect(completed?.requestId).toBe(generated);
  });

  it('logs 4xx responses at warn level without bodies, access keys, or headers', async () => {
    const cap = capture();
    configureLogging({ format: 'json', stream: cap.stream });
    const locked = createApp(store, { accessKey: 'studio-secret-key-123456' });
    const denied = await request(locked)
      .get('/api/workflows?token=querysecret')
      .set('Authorization', 'Bearer wrong-secret-token')
      .set('X-Terressamation-Key', 'wrong-studio-key');
    expect(denied.status).toBe(401);
    expect(denied.headers['x-request-id']).toBeTruthy();

    const malformed = await request(locked)
      .post('/api/workflows')
      .set('Authorization', 'Bearer studio-secret-key-123456')
      .set('Sec-Fetch-Site', 'same-origin')
      .set('Content-Type', 'application/json')
      .send('{"name": "oops", "secretBody": "body-secret-value"');
    expect(malformed.status).toBe(400);

    const unknown = await request(locked)
      .get('/api/not-real')
      .set('Authorization', 'Bearer studio-secret-key-123456');
    expect(unknown.status).toBe(404);

    const records = cap.records();
    const statuses = records.filter((record) => record.msg === 'request completed').map((record) => record.status);
    expect(statuses).toEqual(expect.arrayContaining([401, 400, 404]));
    for (const record of records) {
      if (record.msg === 'request completed' && [400, 401, 404].includes(Number(record.status))) {
        expect(record.level).toBe('warn');
      }
      expect(record.method).toBeTruthy();
      expect(record.path).toBeTruthy();
    }
    const serialized = cap.lines.join('\n');
    for (const secret of [
      'studio-secret-key-123456',
      'wrong-secret-token',
      'wrong-studio-key',
      'querysecret',
      'body-secret-value',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('logs unexpected 500 errors at error level with safe error details and no stack', async () => {
    const cap = capture();
    configureLogging({ format: 'json', stream: cap.stream });
    const app = createApp(store);
    const original = store.listWorkflows;
    store.listWorkflows = () => {
      throw new Error('database exploded with Bearer abcdefgh1234');
    };
    try {
      const res = await request(app).get('/api/workflows').set('x-request-id', 'failure-req-12345');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Internal server error.' });
      expect(res.headers['x-request-id']).toBe('failure-req-12345');
    } finally {
      store.listWorkflows = original;
    }
    const records = cap.records();
    const failed = records.find((record) => record.msg === 'request failed');
    expect(failed).toMatchObject({
      level: 'error',
      msg: 'request failed',
      requestId: 'failure-req-12345',
      method: 'GET',
      path: '/api/workflows',
      status: 500,
    });
    expect(String(failed?.error)).toContain('database exploded');
    expect(String(failed?.error)).toContain('Bearer [redacted]');
    expect(failed?.stack).toBeUndefined();
    const completed = records.find((record) => record.msg === 'request completed');
    expect(completed).toMatchObject({ level: 'error', requestId: 'failure-req-12345', status: 500 });
    const serialized = cap.lines.join('\n');
    expect(serialized).not.toContain('abcdefgh1234');
    expect(serialized).not.toContain('at Store');
  });

  it('skips static asset GETs but logs non-API pages and still adds request IDs', async () => {
    const cap = capture();
    configureLogging({ format: 'json', stream: cap.stream });
    const app = createApp(store);
    const asset = await request(app).get('/assets/app.js');
    expect(asset.status).toBe(404);
    expect(asset.headers['x-request-id']).toBeTruthy();
    const page = await request(app).get('/some-page');
    expect(page.status).toBe(404);
    expect(page.headers['x-request-id']).toBeTruthy();
    await new Promise((resolve) => setImmediate(resolve));
    const paths = cap
      .records()
      .filter((record) => record.msg === 'request completed')
      .map((record) => record.path);
    expect(paths).not.toContain('/assets/app.js');
    expect(paths).toContain('/some-page');
    const favicon = await request(app).get('/favicon.ico');
    expect(favicon.status).toBe(404);
    await new Promise((resolve) => setImmediate(resolve));
    expect(
      cap
        .records()
        .filter((record) => record.msg === 'request completed')
        .map((record) => record.path),
    ).not.toContain('/favicon.ico');
  });

  it('keeps request logs off in pretty mode unless TERRESSAMATION_LOG_REQUESTS opts in', async () => {
    const cap = capture();
    configureLogging({ format: 'pretty', stream: cap.stream, now: () => FIXED_TIME });
    const app = createApp(store);
    const first = await request(app).get('/api/health');
    expect(first.status).toBe(200);
    await new Promise((resolve) => setImmediate(resolve));
    expect(cap.lines).toEqual([]);

    configureLogging({ format: 'pretty', requestLogs: true, stream: cap.stream, now: () => FIXED_TIME });
    const second = await request(app).get('/api/health').set('x-request-id', 'pretty-req-12345');
    expect(second.status).toBe(200);
    await new Promise((resolve) => setImmediate(resolve));
    expect(cap.lines).toHaveLength(1);
    expect(cap.lines[0]).toContain('[terressamation] request completed');
    expect(cap.lines[0]).toContain('requestId=pretty-req-12345');
    expect(cap.lines[0]).toContain('path=/api/health');
    expect(cap.lines[0]).toContain('status=200');
    expect(() => JSON.parse(cap.lines[0])).toThrow();
  });

  it('does not break responses when the log stream throws', async () => {
    configureLogging({
      format: 'json',
      stream: {
        write() {
          throw new Error('log sink offline');
        },
      },
    });
    const app = createApp(store);
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('keeps webhook routes, their logs, and normal behavior intact in JSON mode', async () => {
    const cap = capture();
    configureLogging({ format: 'json', stream: cap.stream, now: () => FIXED_TIME });
    const app = createApp(store);
    const created = await request(app).post('/api/workflows').send({
      name: 'Log webhook test',
      workflow: {
        active: true,
        nodes: [
          { id: 'hook', type: 'trigger.webhook', name: 'Hook', position: { x: 0, y: 0 }, config: { path: 'log-test', method: 'POST' } },
          { id: 'set', type: 'core.set', name: 'Set', position: { x: 300, y: 0 }, config: { fields: [{ name: 'ok', value: 'yes' }] } },
        ],
        edges: [{ id: 'e1', source: 'hook', target: 'set' }],
      },
    });
    expect(created.status).toBe(201);
    const workflowId = created.body.workflow.id as string;
    await request(app).put(`/api/workflows/${workflowId}`).send({ active: true }).expect(200);
    const sent = await request(app)
      .post(`/api/webhooks/log-test?token=webhookquerysecret`)
      .set('Authorization', 'Bearer webhook-header-secret')
      .send({ name: 'Ada', secret: 'body-value' });
    expect(sent.status).toBe(200);
    expect(sent.body.ok).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    const serialized = cap.lines.join('\n');
    expect(serialized).not.toContain('webhookquerysecret');
    expect(serialized).not.toContain('webhook-header-secret');
    expect(serialized).not.toContain('body-value');
    const webhookLine = cap
      .records()
      .find((record) => record.msg === 'request completed' && record.path === '/api/webhooks/log-test');
    expect(webhookLine).toMatchObject({ level: 'info', method: 'POST', status: 200 });
    expect(cap.lines.length).toBeGreaterThan(0);
  });
});
