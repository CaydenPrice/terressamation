import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import {
  DEFAULT_DISCOVERY_BASE,
  MAX_MODELS,
  MAX_MODEL_NAME_LENGTH,
  buildModelsUrl,
  discoveryProviderLabel,
  normalizeAiBaseUrl,
  normalizeAiModelsRequest,
  parseModelList,
  supportsModelDiscovery,
} from '../shared/ai-models';

const STUDIO_KEY = 'studio-test-key-model-discovery-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };
const SECRET_KEY = 'sk-discovery-secret-123456';

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function captureFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return handler(String(input), init);
  });
  return { calls, fetchMock };
}

function headerValue(init: RequestInit | undefined, name: string): string | undefined {
  const headers = init?.headers as Record<string, string> | Headers | undefined;
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name) ?? undefined;
  }
  const record = headers as Record<string, string>;
  const key = Object.keys(record).find((entry) => entry.toLowerCase() === name.toLowerCase());
  return key ? record[key] : undefined;
}

describe('model discovery helpers', () => {
  it('normalizes discovery requests and rejects unsupported providers', () => {
    expect(normalizeAiModelsRequest({ provider: 'ollama' })).toEqual({ provider: 'ollama' });
    expect(normalizeAiModelsRequest({ provider: ' OpenAI ', credentialId: ' cred-1 ' })).toEqual({
      provider: 'openai',
      credentialId: 'cred-1',
    });
    expect(normalizeAiModelsRequest({ provider: 'horde', credentialId: 'cred-1' })).toEqual({
      provider: 'horde',
    });
    expect(() => normalizeAiModelsRequest({})).toThrow(/Choose a model provider/);
    expect(() => normalizeAiModelsRequest({ provider: 'demo' })).toThrow(/not available for this provider/);
    expect(() => normalizeAiModelsRequest({ provider: 'mystery' })).toThrow(/not available for this provider/);
    expect(() => normalizeAiModelsRequest(null)).toThrow(/JSON object/);
    expect(supportsModelDiscovery('ollama')).toBe(true);
    expect(supportsModelDiscovery('openai')).toBe(true);
    expect(supportsModelDiscovery('horde')).toBe(true);
    expect(supportsModelDiscovery('demo')).toBe(false);
    expect(supportsModelDiscovery('unknown')).toBe(false);
    expect(discoveryProviderLabel('ollama')).toBe('Ollama');
    expect(discoveryProviderLabel('openai')).toBe('OpenAI-compatible API');
  });

  it('normalizes base URLs, strips endpoint paths, and builds model list URLs', () => {
    expect(normalizeAiBaseUrl('ollama')).toBe(DEFAULT_DISCOVERY_BASE.ollama);
    expect(buildModelsUrl('ollama')).toBe('http://127.0.0.1:11434/api/tags');
    expect(buildModelsUrl('ollama', 'http://127.0.0.1:11434/')).toBe('http://127.0.0.1:11434/api/tags');
    expect(buildModelsUrl('ollama', 'http://127.0.0.1:11434/api/chat')).toBe(
      'http://127.0.0.1:11434/api/tags',
    );
    expect(buildModelsUrl('ollama', 'http://127.0.0.1:11434/api/tags')).toBe(
      'http://127.0.0.1:11434/api/tags',
    );
    expect(buildModelsUrl('ollama', 'http://127.0.0.1:11434/v1/')).toBe(
      'http://127.0.0.1:11434/api/tags',
    );
    expect(buildModelsUrl('ollama', 'https://box.example.test/ollama')).toBe(
      'https://box.example.test/ollama/api/tags',
    );
    expect(buildModelsUrl('openai')).toBe('https://api.openai.com/v1/models');
    expect(buildModelsUrl('openai', 'https://llm.example.test/v1/')).toBe(
      'https://llm.example.test/v1/models',
    );
    expect(buildModelsUrl('openai', 'https://llm.example.test/v1/chat/completions')).toBe(
      'https://llm.example.test/v1/models',
    );
    expect(buildModelsUrl('openai', 'https://llm.example.test/v1/models')).toBe(
      'https://llm.example.test/v1/models',
    );
    expect(buildModelsUrl('horde')).toBe('https://oai.aihorde.net/v1/models');

    expect(() => buildModelsUrl('openai', 'not a url')).toThrow(/valid base URL/);
    expect(() => buildModelsUrl('openai', 'ftp://llm.example.test/v1')).toThrow(/http:\/\/ or https:\/\//);
    expect(() => buildModelsUrl('openai', 'https://user:pass@llm.example.test/v1')).toThrow(
      /user name and password/,
    );
    expect(() => buildModelsUrl('openai', 'https://llm.example.test/v1?key=bad')).toThrow(
      /query string or fragment/,
    );
    expect(() => buildModelsUrl('openai', `https://llm.example.test/${'a'.repeat(500)}`)).toThrow(
      /too long/,
    );
  });

  it('parses, cleans, dedupes, and caps model lists', () => {
    expect(
      parseModelList('ollama', {
        models: [
          { name: 'gemma4:e2b' },
          { model: 'qwen3:8b' },
          { name: 'gemma4:e2b' },
          { name: '  spaced   name  ' },
          { name: '' },
          { name: 42 },
          null,
          'string-model',
        ],
      }),
    ).toEqual(['gemma4:e2b', 'qwen3:8b', 'spaced name', 'string-model']);
    expect(
      parseModelList('openai', {
        data: [{ id: 'gpt-4o-mini' }, { name: 'named-model' }, { id: 'gpt-4o-mini' }, { model: 'x' }],
      }),
    ).toEqual(['gpt-4o-mini', 'named-model', 'x']);
    expect(parseModelList('horde', { data: [{ id: 'free-model' }] })).toEqual(['free-model']);
    expect(parseModelList('openai', ['a', 'b', 'a'])).toEqual(['a', 'b']);
    expect(parseModelList('openai', { data: 'nope' })).toEqual([]);
    expect(parseModelList('ollama', null)).toEqual([]);
    expect(parseModelList('openai', { data: [{ id: 'bad\u0000 name\u001f' }] })).toEqual(['bad name']);

    const many = Array.from({ length: 260 }, (_, index) => ({ id: `model-${index}` }));
    const capped = parseModelList('openai', { data: many });
    expect(capped).toHaveLength(MAX_MODELS);
    expect(capped[0]).toBe('model-0');
    expect(capped[MAX_MODELS - 1]).toBe(`model-${MAX_MODELS - 1}`);

    const longName = 'm'.repeat(300);
    expect(parseModelList('openai', { data: [{ id: longName }] })[0]).toHaveLength(MAX_MODEL_NAME_LENGTH);
  });
});

describe('server model discovery endpoint', () => {
  let dir: string;
  let store: Store;
  let app: Express;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-models-'));
    store = new Store(dir);
    app = createApp(store, { accessKey: STUDIO_KEY });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function addConnection(type: 'ai-openai' | 'ai-ollama', data: Record<string, unknown>) {
    const res = await request(app)
      .post('/api/credentials')
      .set(AUTH)
      .send({ name: 'Test connection', type, data });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.credential.id as string;
  }

  it('requires studio auth for the model list endpoint', async () => {
    const res = await request(app).post('/api/ai/models').send({ provider: 'ollama' });
    expect(res.status).toBe(401);
  });

  it('rejects invalid and unsupported providers', async () => {
    const missing = await request(app).post('/api/ai/models').set(AUTH).send({});
    expect(missing.status).toBe(400);
    expect(missing.body.error).toMatch(/Choose a model provider/);
    const demo = await request(app).post('/api/ai/models').set(AUTH).send({ provider: 'demo' });
    expect(demo.status).toBe(400);
    expect(demo.body.error).toMatch(/not available for this provider/);
  });

  it('lists Ollama models without an API key from the default local URL', async () => {
    vi.stubEnv('OLLAMA_URL', '');
    vi.stubEnv('TERRESSAMATION_ALLOW_PRIVATE_NETWORK', '1');
    const { calls, fetchMock } = captureFetch(() =>
      jsonResponse({ models: [{ name: 'gemma4:e2b' }, { name: 'qwen3:8b' }, { name: 'gemma4:e2b' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await request(app).post('/api/ai/models').set(AUTH).send({ provider: 'ollama' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      models: ['gemma4:e2b', 'qwen3:8b'],
      provider: 'ollama',
      source: 'ollama',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://127.0.0.1:11434/api/tags');
    expect(calls[0].init?.method).toBe('GET');
    expect(headerValue(calls[0].init, 'authorization')).toBeUndefined();
    expect(headerValue(calls[0].init, 'accept')).toBe('application/json');
  });

  it('uses a saved Ollama connection base URL and validates the connection kind', async () => {
    const ollamaId = await addConnection('ai-ollama', { baseUrl: 'https://ollama.example.test/' });
    const { calls, fetchMock } = captureFetch(() => jsonResponse({ models: [{ name: 'local-model' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'ollama', credentialId: ollamaId });
    expect(res.status).toBe(200);
    expect(res.body.models).toEqual(['local-model']);
    expect(calls[0].url).toBe('https://ollama.example.test/api/tags');
    expect(headerValue(calls[0].init, 'authorization')).toBeUndefined();

    const openaiId = await addConnection('ai-openai', { apiKey: SECRET_KEY });
    const mismatch = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'ollama', credentialId: openaiId });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error).toMatch(/not an Ollama connection/);

    const missing = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'ollama', credentialId: 'cred-missing' });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toMatch(/Connection not found/);
  });

  it('lists OpenAI-compatible models with the saved key and never returns the key', async () => {
    const credentialId = await addConnection('ai-openai', {
      apiKey: SECRET_KEY,
      baseUrl: 'https://llm.example.test/v1/',
    });
    const { calls, fetchMock } = captureFetch(() =>
      jsonResponse({ data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4.1-mini' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'openai', credentialId });
    expect(res.status).toBe(200);
    expect(res.body.models).toEqual(['gpt-4o-mini', 'gpt-4.1-mini']);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://llm.example.test/v1/models');
    expect(headerValue(calls[0].init, 'authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(JSON.stringify(res.body)).not.toContain(SECRET_KEY);
  });

  it('uses OPENAI_API_KEY and OPENAI_BASE_URL environment fallbacks and requires a key', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('OPENAI_BASE_URL', '');
    const missingKey = await request(app).post('/api/ai/models').set(AUTH).send({ provider: 'openai' });
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.error).toMatch(/needs an API key/);

    vi.stubEnv('OPENAI_API_KEY', 'sk-env-secret-999');
    vi.stubEnv('OPENAI_BASE_URL', 'https://env.example.test/v1');
    const { calls, fetchMock } = captureFetch(() => jsonResponse({ data: [{ id: 'env-model' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await request(app).post('/api/ai/models').set(AUTH).send({ provider: 'openai' });
    expect(res.status).toBe(200);
    expect(res.body.models).toEqual(['env-model']);
    expect(calls[0].url).toBe('https://env.example.test/v1/models');
    expect(headerValue(calls[0].init, 'authorization')).toBe('Bearer sk-env-secret-999');
  });

  it('lists AI Horde models from the public endpoint without an auth header', async () => {
    vi.stubEnv('HORDE_BASE_URL', '');
    vi.stubEnv('HORDE_API_KEY', '');
    const { calls, fetchMock } = captureFetch(() => jsonResponse({ data: [{ id: 'free-model' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'horde', credentialId: 'ignored' });
    expect(res.status).toBe(200);
    expect(res.body.models).toEqual(['free-model']);
    expect(calls[0].url).toBe('https://oai.aihorde.net/v1/models');
    expect(headerValue(calls[0].init, 'authorization')).toBeUndefined();
  });

  it('blocks metadata targets and hosts on the outbound deny list before fetch runs', async () => {
    const metadataId = await addConnection('ai-openai', {
      apiKey: SECRET_KEY,
      baseUrl: 'http://169.254.169.254/latest',
    });
    const { fetchMock } = captureFetch(() => jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const blocked = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'openai', credentialId: metadataId });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error).toMatch(/Blocked outbound request/);
    expect(blocked.body.error).not.toContain(SECRET_KEY);
    expect(fetchMock).not.toHaveBeenCalled();

    const normalId = await addConnection('ai-openai', {
      apiKey: SECRET_KEY,
      baseUrl: 'https://llm.example.test/v1',
    });
    vi.stubEnv('TERRESSAMATION_OUTBOUND_DENY', 'llm.example.test');
    const denied = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'openai', credentialId: normalId });
    expect(denied.status).toBe(400);
    expect(denied.body.error).toMatch(/Blocked outbound request/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps provider failures to safe messages without leaking keys or upstream text', async () => {
    const credentialId = await addConnection('ai-openai', {
      apiKey: SECRET_KEY,
      baseUrl: 'https://llm.example.test/v1',
    });
    const cases: { status: number; body: unknown; pattern: RegExp }[] = [
      { status: 401, body: { error: `bad key ${SECRET_KEY}` }, pattern: /rejected the API key/ },
      { status: 403, body: 'forbidden', pattern: /rejected the API key/ },
      { status: 404, body: { error: 'nope' }, pattern: /No model list was found/ },
      { status: 429, body: { error: 'slow down' }, pattern: /rate-limiting/ },
      { status: 500, body: { error: 'boom' }, pattern: /HTTP 500/ },
      { status: 200, body: 'not-json', pattern: /unexpected response/ },
    ];
    for (const entry of cases) {
      const { fetchMock } = captureFetch(() => jsonResponse(entry.body, entry.status, 'Error'));
      vi.stubGlobal('fetch', fetchMock);
      const res = await request(app)
        .post('/api/ai/models')
        .set(AUTH)
        .send({ provider: 'openai', credentialId });
      expect(res.status, JSON.stringify(res.body)).toBe(502);
      expect(res.body.error).toMatch(entry.pattern);
      expect(JSON.stringify(res.body)).not.toContain(SECRET_KEY);
      expect(JSON.stringify(res.body)).not.toContain('bad key');
    }

    const offline = captureFetch(() => {
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', offline.fetchMock);
    const down = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'openai', credentialId });
    expect(down.status).toBe(502);
    expect(down.body.error).toMatch(/Cannot reach OpenAI-compatible API/);
    expect(JSON.stringify(down.body)).not.toContain(SECRET_KEY);
  });

  it('caps model lists to 200 entries', async () => {
    const credentialId = await addConnection('ai-openai', {
      apiKey: SECRET_KEY,
      baseUrl: 'https://llm.example.test/v1',
    });
    const payload = { data: Array.from({ length: 260 }, (_, index) => ({ id: `m-${index}` })) };
    vi.stubGlobal('fetch', captureFetch(() => jsonResponse(payload)).fetchMock);
    const res = await request(app)
      .post('/api/ai/models')
      .set(AUTH)
      .send({ provider: 'openai', credentialId });
    expect(res.status).toBe(200);
    expect(res.body.models).toHaveLength(MAX_MODELS);
  });
});

describe('browser model discovery parity', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function browserWithOpenAi(): Promise<{ backend: BrowserBackend; credentialId: string }> {
    const backend = new BrowserBackend(memoryStorage());
    const created = (await backend.request('POST', '/api/credentials', {
      name: 'Browser LLM',
      type: 'ai-openai',
      data: { apiKey: SECRET_KEY, baseUrl: 'https://llm.example.test/v1' },
    })) as { credential: { id: string } };
    return { backend, credentialId: created.credential.id };
  }

  it('lists models locally with the saved browser connection and no key in the response', async () => {
    const { backend, credentialId } = await browserWithOpenAi();
    const { calls, fetchMock } = captureFetch(() =>
      jsonResponse({ data: [{ id: 'browser-model-a' }, { id: 'browser-model-b' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = (await backend.request('POST', '/api/ai/models', {
      provider: 'openai',
      credentialId,
    })) as { models: string[]; provider: string; source: string };
    expect(res).toEqual({
      models: ['browser-model-a', 'browser-model-b'],
      provider: 'openai',
      source: 'openai',
    });
    const call = calls.find((entry) => entry.url.includes('/models'));
    expect(call?.url).toBe('https://llm.example.test/v1/models');
    expect(headerValue(call?.init, 'authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(JSON.stringify(res)).not.toContain(SECRET_KEY);
  });

  it('lists default Ollama models when local network access is allowed', async () => {
    const backend = new BrowserBackend(memoryStorage());
    vi.stubEnv('TERRESSAMATION_ALLOW_PRIVATE_NETWORK', '1');
    const { calls, fetchMock } = captureFetch(() => jsonResponse({ models: [{ name: 'gemma4:e2b' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = (await backend.request('POST', '/api/ai/models', { provider: 'ollama' })) as {
      models: string[];
    };
    expect(res.models).toEqual(['gemma4:e2b']);
    const call = calls.find((entry) => entry.url.includes('/api/tags'));
    expect(call?.url).toBe('http://127.0.0.1:11434/api/tags');
    expect(headerValue(call?.init, 'authorization')).toBeUndefined();
  });

  it('uses browser errors for bad input, missing keys, blocked URLs, and provider failures', async () => {
    const backend = new BrowserBackend(memoryStorage());
    await expect(backend.request('POST', '/api/ai/models', { provider: 'demo' })).rejects.toMatchObject({
      status: 400,
      message: expect.stringMatching(/not available for this provider/),
    });
    await expect(backend.request('POST', '/api/ai/models', { provider: 'openai' })).rejects.toMatchObject({
      status: 400,
      message: expect.stringMatching(/needs an API key/),
    });
    const metadata = (await backend.request('POST', '/api/credentials', {
      name: 'Bad target',
      type: 'ai-openai',
      data: { apiKey: SECRET_KEY, baseUrl: 'http://169.254.169.254/latest' },
    })) as { credential: { id: string } };
    const { fetchMock } = captureFetch(() => jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      backend.request('POST', '/api/ai/models', {
        provider: 'openai',
        credentialId: metadata.credential.id,
      }),
    ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/Blocked outbound request/) });
    expect(fetchMock).not.toHaveBeenCalled();

    const { backend: good, credentialId } = await browserWithOpenAi();
    vi.stubGlobal(
      'fetch',
      captureFetch(() => jsonResponse({ error: `bad key ${SECRET_KEY}` }, 401, 'Unauthorized')).fetchMock,
    );
    await expect(
      good.request('POST', '/api/ai/models', { provider: 'openai', credentialId }),
    ).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/rejected the API key/) });

    vi.stubGlobal(
      'fetch',
      captureFetch(() => {
        throw new TypeError('fetch failed');
      }).fetchMock,
    );
    await expect(
      good.request('POST', '/api/ai/models', { provider: 'openai', credentialId }),
    ).rejects.toMatchObject({
      status: 502,
      message: expect.stringMatching(/from this browser.*CORS/s),
    });

    vi.stubGlobal('fetch', captureFetch(() => jsonResponse('nope', 200)).fetchMock);
    await expect(
      good.request('POST', '/api/ai/models', { provider: 'openai', credentialId }),
    ).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/unexpected response/) });
  });

  it('lists AI Horde models without credentials', async () => {
    const backend = new BrowserBackend(memoryStorage());
    const { calls, fetchMock } = captureFetch(() => jsonResponse({ data: [{ id: 'horde-free' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = (await backend.request('POST', '/api/ai/models', { provider: 'horde' })) as {
      models: string[];
    };
    expect(res.models).toEqual(['horde-free']);
    expect(calls.some((call) => call.url === 'https://oai.aihorde.net/v1/models')).toBe(true);
  });
});

describe('Inspector model picker wiring', () => {
  it('adds the picker only for discoverable AI providers and keeps manual entry', () => {
    const inspector = fs.readFileSync(path.resolve('src/builder/Inspector.tsx'), 'utf8');
    const picker = fs.readFileSync(path.resolve('src/builder/inspector/ModelPicker.tsx'), 'utf8');
    const api = fs.readFileSync(path.resolve('src/lib/api.ts'), 'utf8');

    expect(inspector).toContain("import { ModelPicker } from './inspector/ModelPicker';");
    expect(inspector).toContain("import { supportsModelDiscovery } from '../../shared/ai-models';");
    expect(inspector).toContain("fields.some((field) => field.key === 'provider')");
    expect(inspector).toContain("field.key === 'model' && supportsModelDiscovery(config.provider)");
    expect(inspector).toContain('{basicFields.map(renderField)}');
    expect(inspector).toContain('{advancedFields.map(renderField)}');
    expect(inspector).toContain("onSelect={(model) => updateConfig('model', model)}");
    expect(inspector).toContain('<FieldControl');
    expect(inspector).toContain('AI provider & model');

    expect(picker).toContain('Find models');
    expect(picker).toContain('Finding models…');
    expect(picker).toContain('Find ${providerName} models');
    expect(picker).toContain('Available models');
    expect(picker).toContain('Choose a model…');
    expect(picker).toContain('Manual entry above always works');
    expect(picker).toContain('api.listAiModels');
    expect(picker).toContain('onSelect(value)');
    expect(picker).toContain('role="alert"');
    expect(picker).toContain('role="status"');
    expect(picker).toContain('aria-busy={loading}');
    expect(picker).toContain('disabled={loading}');
    expect(picker).not.toContain('dangerouslySetInnerHTML');
    expect(picker).not.toContain('apiKey');

    expect(api).toContain('listAiModels');
    expect(api).toContain("'/api/ai/models'");
    expect(api).toContain('jsonBody(payload)');
  });
});
