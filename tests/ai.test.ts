import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeChat, parseJsonLoose } from '../server/ai';

interface CapturedCall {
  url: string;
  init?: RequestInit;
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function captureFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('completeChat', () => {
  it('calls an OpenAI-compatible endpoint with the saved key and model', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ model: 'test-model', choices: [{ message: { content: 'Hello from the model' } }] }),
    );
    const result = await completeChat({
      provider: 'openai',
      credential: { apiKey: 'sk-test-123', baseUrl: 'https://llm.example.test/v1/' },
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hi there' }],
      temperature: 0.2,
      fetchImpl,
    });
    expect(result).toEqual({ text: 'Hello from the model', model: 'test-model', provider: 'openai' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://llm.example.test/v1/chat/completions');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test-123');
    expect(headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.model).toBe('test-model');
    expect(body.temperature).toBe(0.2);
    expect(body.messages).toEqual([{ role: 'user', content: 'Hi there' }]);
  });

  it('handles content returned as an array of text parts', async () => {
    const { fetchImpl } = captureFetch(() =>
      jsonResponse({ choices: [{ message: { content: [{ text: 'Part one. ' }, { text: 'Part two.' }] } }] }),
    );
    const result = await completeChat({
      provider: 'openai',
      credential: { apiKey: 'sk-test' },
      messages: [{ role: 'user', content: 'Hi' }],
      fetchImpl,
    });
    expect(result.text).toBe('Part one. Part two.');
    expect(result.model).toBe('gpt-4o-mini');
  });

  it('requires an API key for the openai provider when no environment key exists', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const { fetchImpl } = captureFetch(() => jsonResponse({}));
    await expect(
      completeChat({
        provider: 'openai',
        credential: { baseUrl: 'https://llm.example.test/v1' },
        messages: [{ role: 'user', content: 'Hi' }],
        fetchImpl,
      }),
    ).rejects.toThrow(/needs an API key/);
  });

  it('falls back to OPENAI_API_KEY and OPENAI_BASE_URL from the environment', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-env-key');
    vi.stubEnv('OPENAI_BASE_URL', 'https://env.example.test/v1');
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ choices: [{ message: { content: 'env answer' } }] }),
    );
    const result = await completeChat({
      provider: 'openai',
      messages: [{ role: 'user', content: 'Hi' }],
      fetchImpl,
    });
    expect(result.text).toBe('env answer');
    expect(calls[0].url).toBe('https://env.example.test/v1/chat/completions');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-env-key');
  });

  it('gives clear errors for rejected keys, rate limits, and missing models', async () => {
    const cases: { status: number; body: string; pattern: RegExp }[] = [
      { status: 401, body: '{"error":"bad key"}', pattern: /rejected the API key/ },
      { status: 429, body: '{"error":"slow down"}', pattern: /rate limit/ },
      { status: 404, body: '{"error":"model not found"}', pattern: /was not found/ },
    ];
    for (const entry of cases) {
      const { fetchImpl } = captureFetch(() => jsonResponse(entry.body, entry.status, 'Error'));
      await expect(
        completeChat({
          provider: 'openai',
          credential: { apiKey: 'sk-test', baseUrl: 'https://llm.example.test/v1' },
          model: 'missing-model',
          messages: [{ role: 'user', content: 'Hi' }],
          fetchImpl,
        }),
      ).rejects.toThrow(entry.pattern);
    }
  });

  it('calls Ollama with the native chat endpoint and no key', async () => {
    vi.stubEnv('TERRESSAMATION_ALLOW_PRIVATE_NETWORK', '1');
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ model: 'gemma4:e2b', message: { role: 'assistant', content: 'Local answer' } }),
    );
    const result = await completeChat({
      provider: 'ollama',
      messages: [{ role: 'user', content: 'Hello local model' }],
      fetchImpl,
    });
    expect(result).toEqual({ text: 'Local answer', model: 'gemma4:e2b', provider: 'ollama' });
    expect(calls[0].url).toBe('http://127.0.0.1:11434/api/chat');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.stream).toBe(false);
    expect(body.model).toBe('gemma4:e2b');
    expect(body.options.temperature).toBe(0.4);
    expect(body.messages).toEqual([{ role: 'user', content: 'Hello local model' }]);
  });

  it('uses an Ollama connection base URL and model override', async () => {
    vi.stubEnv('TERRESSAMATION_ALLOW_PRIVATE_NETWORK', '1');
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ message: { content: 'Custom answer' } }),
    );
    const result = await completeChat({
      provider: 'ollama',
      credential: { baseUrl: 'http://10.0.0.5:11434/' },
      model: 'qwen3:8b',
      messages: [{ role: 'user', content: 'Hi' }],
      fetchImpl,
    });
    expect(result.text).toBe('Custom answer');
    expect(calls[0].url).toBe('http://10.0.0.5:11434/api/chat');
    expect(JSON.parse(String(calls[0].init?.body)).model).toBe('qwen3:8b');
  });

  it('explains how to fix an unreachable Ollama or missing model', async () => {
    vi.stubEnv('TERRESSAMATION_ALLOW_PRIVATE_NETWORK', '1');
    const offline = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(
      completeChat({
        provider: 'ollama',
        credential: { baseUrl: 'http://127.0.0.1:59999' },
        messages: [{ role: 'user', content: 'Hi' }],
        fetchImpl: offline,
      }),
    ).rejects.toThrow(/Cannot reach Ollama at http:\/\/127\.0\.0\.1:59999.*ollama pull/s);

    const { fetchImpl } = captureFetch(() =>
      jsonResponse({ error: 'model "gemma4:e2b" not found' }, 404, 'Not Found'),
    );
    await expect(
      completeChat({
        provider: 'ollama',
        messages: [{ role: 'user', content: 'Hi' }],
        fetchImpl,
      }),
    ).rejects.toThrow(/is not installed.*ollama pull gemma4:e2b/s);
  });

  it('discovers a free AI Horde model automatically and sends no auth header', async () => {
    vi.stubEnv('HORDE_API_KEY', '');
    vi.stubEnv('HORDE_BASE_URL', '');
    const { calls, fetchImpl } = captureFetch((url) => {
      if (url.endsWith('/models')) return jsonResponse({ data: [{ id: 'free-model-x' }, { id: 'other' }] });
      return jsonResponse({ choices: [{ message: { content: 'Horde answer' } }] });
    });
    const result = await completeChat({
      provider: 'horde',
      model: 'auto',
      messages: [{ role: 'user', content: 'Hello Horde' }],
      fetchImpl,
    });
    expect(result).toEqual({ text: 'Horde answer', model: 'free-model-x', provider: 'horde' });
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://oai.aihorde.net/v1/models');
    expect(calls[0].init?.method).toBeUndefined();
    expect(calls[1].url).toBe('https://oai.aihorde.net/v1/chat/completions');
    const headers = calls[1].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(JSON.parse(String(calls[1].init?.body)).model).toBe('free-model-x');
  });

  it('skips model discovery when AI Horde is given a model name', async () => {
    vi.stubEnv('HORDE_API_KEY', '');
    vi.stubEnv('HORDE_BASE_URL', '');
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ choices: [{ message: { content: 'Direct answer' } }] }),
    );
    const result = await completeChat({
      provider: 'horde',
      model: 'known-model',
      messages: [{ role: 'user', content: 'Hello' }],
      fetchImpl,
    });
    expect(result.text).toBe('Direct answer');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://oai.aihorde.net/v1/chat/completions');
  });

  it('keeps Demo AI offline and deterministic', async () => {
    const fetchImpl = (async () => {
      throw new Error('Demo AI must not call the network');
    }) as unknown as typeof fetch;
    const first = await completeChat({
      provider: 'demo',
      messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
      fetchImpl,
    });
    const second = await completeChat({
      provider: 'demo',
      messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
      fetchImpl,
    });
    expect(first).toEqual({ text: 'ready', model: 'terressamation-demo', provider: 'demo' });
    expect(second).toEqual(first);
  });

  it('rejects unknown providers', async () => {
    await expect(
      completeChat({
        provider: 'mystery' as never,
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    ).rejects.toThrow(/Unknown AI provider/);
  });
});

describe('parseJsonLoose', () => {
  it('parses fenced JSON and JSON inside prose', () => {
    expect(parseJsonLoose('```json\n{"category":"urgent","confidence":0.9}\n```')).toEqual({
      category: 'urgent',
      confidence: 0.9,
    });
    expect(parseJsonLoose('Sure! Here is the result: {"a": 1, "b": [2, 3]} Thanks.')).toEqual({
      a: 1,
      b: [2, 3],
    });
    expect(parseJsonLoose('[1, 2, 3]')).toEqual([1, 2, 3]);
  });

  it('throws a clear error on non-JSON output', () => {
    expect(() => parseJsonLoose('I cannot help with that.')).toThrow(/not valid JSON/);
    expect(() => parseJsonLoose('   ')).toThrow(/empty response/);
  });
});
