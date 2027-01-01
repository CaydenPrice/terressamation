import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { AI_MEDIA_INTEGRATIONS } from '../shared/integrations/ai-media';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[], settings: WorkflowSettings = {}): Workflow {
  return {
    id: 'wf_ai_media',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function captureFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const raw = init.headers as Record<string, string>;
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = value;
    }
    const call: CapturedCall = {
      url: String(input),
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('AI media test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

async function runOp(
  id: string,
  operation: string,
  extraConfig: Record<string, unknown>,
  response: unknown,
) {
  const type = `app.${id}`;
  const def = getNodeType(type);
  if (!def) throw new Error(`Missing catalog node ${type}`);
  const config: Record<string, unknown> = {
    ...structuredClone(def.defaults),
    operation,
    token: 'test-key',
    ...extraConfig,
  };
  for (const field of def.fields) {
    if (field.required && (config[field.key] === '' || config[field.key] === undefined)) {
      config[field.key] = 'sample-value';
    }
  }
  const { calls, fetchImpl } = captureFetch(() => jsonResponse(response));
  const execution = await runIntegrationNode(type, config, fetchImpl);
  expect(execution.status, `${id}.${operation} failed: ${execution.error ?? ''}`).toBe('success');
  expect(calls).toHaveLength(1);
  return { execution, call: calls[0], output: stepOutput(execution, type).output.main ?? [] };
}

describe('AI media integration catalog', () => {
  it('defines all 8 services with valid operations and fields', () => {
    expect(AI_MEDIA_INTEGRATIONS.map((entry) => entry.id)).toEqual([
      'replicate',
      'huggingface',
      'elevenlabs',
      'deepgram',
      'deepl',
      'together',
      'fireworks',
      'deepinfra',
    ]);
    for (const integration of AI_MEDIA_INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(integration.description.length, integration.id).toBeGreaterThan(25);
      for (const op of integration.operations) {
        const fields = op.fields ?? [];
        for (const field of fields) expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        expect(
          def?.fields.find((field) => field.key === 'operation')?.options?.some((option) => option.value === op.id),
          `${integration.id}.${op.id}`,
        ).toBe(true);
      }
    }
  });
});

describe('Replicate', () => {
  it('creates a prediction with bearer auth and a JSON input object', async () => {
    const { call, output } = await runOp(
      'replicate',
      'createPrediction',
      { token: 'r8-test', input: '{"prompt":"A fox"}' },
      { id: 'pred_1', status: 'starting' },
    );
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.replicate.com/v1/predictions');
    expect(call.headers.authorization).toBe('Bearer r8-test');
    expect(call.headers['content-type']).toBe('application/json');
    expect(JSON.parse(call.body ?? '{}')).toEqual({
      version: 'black-forest-labs/flux-schnell',
      input: { prompt: 'A fox' },
    });
    expect(output[0].json.id).toBe('pred_1');
    expect(output[0].json._http).toEqual({ statusCode: 200 });
  });

  it('gets a prediction by path id', async () => {
    const { call, output } = await runOp(
      'replicate',
      'getPrediction',
      { predictionId: 'pred_9' },
      { id: 'pred_9', status: 'succeeded', output: ['https://img.test/a.png'] },
    );
    expect(call.method).toBe('GET');
    expect(call.url).toBe('https://api.replicate.com/v1/predictions/pred_9');
    expect(output[0].json.status).toBe('succeeded');
  });

  it('lists models and emits each result', async () => {
    const { call, output } = await runOp('replicate', 'listModels', {}, {
      results: [
        { owner: 'black-forest-labs', name: 'flux-schnell' },
        { owner: 'meta', name: 'llama' },
      ],
    });
    expect(call.url).toBe('https://api.replicate.com/v1/models');
    expect(output.map((item) => item.json.owner)).toEqual(['black-forest-labs', 'meta']);
  });
});

describe('Hugging Face Hub', () => {
  it('searches models with query and limit and slices the list', async () => {
    const { call, output } = await runOp(
      'huggingface',
      'searchModels',
      { query: 'llama', limit: 2 },
      [{ id: 'meta-llama/Llama-3.2-1B' }, { id: 'meta-llama/Llama-3.1-8B' }, { id: 'third/model' }],
    );
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe('https://huggingface.co/api/models');
    expect(url.searchParams.get('search')).toBe('llama');
    expect(url.searchParams.get('limit')).toBe('2');
    expect(call.headers.authorization).toBeUndefined();
    expect(output.map((item) => item.json.id)).toEqual(['meta-llama/Llama-3.2-1B', 'meta-llama/Llama-3.1-8B']);
  });

  it('searches datasets', async () => {
    const { call, output } = await runOp(
      'huggingface',
      'searchDatasets',
      { query: 'sentiment', limit: 1 },
      [{ id: 'imdb' }, { id: 'sst2' }],
    );
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe('https://huggingface.co/api/datasets');
    expect(url.searchParams.get('search')).toBe('sentiment');
    expect(output).toHaveLength(1);
    expect(output[0].json.id).toBe('imdb');
  });

  it('searches Spaces demos', async () => {
    const { call, output } = await runOp(
      'huggingface',
      'searchSpaces',
      { query: 'image', limit: 5 },
      [{ id: 'black-forest-labs/FLUX.1-schnell' }],
    );
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe('https://huggingface.co/api/spaces');
    expect(url.searchParams.get('search')).toBe('image');
    expect(output[0].json.id).toBe('black-forest-labs/FLUX.1-schnell');
  });
});

describe('ElevenLabs', () => {
  it('lists voices with the xi-api-key header and unwraps voices', async () => {
    const { call, output } = await runOp(
      'elevenlabs',
      'listVoices',
      { token: 'sk_test' },
      { voices: [{ voice_id: 'v1', name: 'Rachel' }, { voice_id: 'v2', name: 'Adam' }] },
    );
    expect(call.method).toBe('GET');
    expect(call.url).toBe('https://api.elevenlabs.io/v1/voices');
    expect(call.headers['xi-api-key']).toBe('sk_test');
    expect(output.map((item) => item.json.name)).toEqual(['Rachel', 'Adam']);
  });

  it('lists models as items', async () => {
    const { call, output } = await runOp('elevenlabs', 'listModels', {}, [
      { model_id: 'eleven_multilingual_v2' },
      { model_id: 'eleven_turbo_v2_5' },
    ]);
    expect(call.url).toBe('https://api.elevenlabs.io/v1/models');
    expect(output.map((item) => item.json.model_id)).toEqual(['eleven_multilingual_v2', 'eleven_turbo_v2_5']);
  });

  it('turns text into speech with resolved expressions', async () => {
    const { call, output } = await runOp(
      'elevenlabs',
      'textToSpeech',
      { voiceId: 'v2', text: 'Hello {{ $json.name }}' },
      { audio: 'binary-audio-placeholder' },
    );
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/v2');
    expect(call.headers.accept).toBe('audio/mpeg');
    expect(call.headers['xi-api-key']).toBe('test-key');
    expect(JSON.parse(call.body ?? '{}')).toEqual({
      text: 'Hello Ada',
      model_id: 'eleven_multilingual_v2',
    });
    expect(output[0].json.audio).toBe('binary-audio-placeholder');
  });
});

describe('Deepgram', () => {
  it('lists projects', async () => {
    const { call, output } = await runOp(
      'deepgram',
      'listProjects',
      { token: 'dg_test' },
      { projects: [{ project_id: 'p1', name: 'Default' }] },
    );
    expect(call.method).toBe('GET');
    expect(call.url).toBe('https://api.deepgram.com/v1/projects');
    expect(call.headers.authorization).toBe('Bearer dg_test');
    expect(output[0].json.project_id).toBe('p1');
  });

  it('lists balances for a project', async () => {
    const { call, output } = await runOp(
      'deepgram',
      'listBalances',
      { projectId: 'p9' },
      { balances: [{ amount: 12.5, units: 'usd' }] },
    );
    expect(call.url).toBe('https://api.deepgram.com/v1/projects/p9/balances');
    expect(output[0].json.amount).toBe(12.5);
  });

  it('transcribes an audio URL with a model query parameter', async () => {
    const { call, output } = await runOp(
      'deepgram',
      'transcribeUrl',
      { url: 'https://example.com/audio.mp3', model: 'nova-3' },
      { results: { channels: [{ alternatives: [{ transcript: 'hello' }] }] } },
    );
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe('https://api.deepgram.com/v1/listen');
    expect(url.searchParams.get('model')).toBe('nova-3');
    expect(call.method).toBe('POST');
    expect(JSON.parse(call.body ?? '{}')).toEqual({ url: 'https://example.com/audio.mp3' });
    expect(output[0].json.results).toBeTruthy();
  });
});

describe('DeepL', () => {
  it('translates text and omits a blank optional source language', async () => {
    const { call, output } = await runOp(
      'deepl',
      'translateText',
      { token: 'deepl-key', text: 'Hello', targetLang: 'ES', sourceLang: '' },
      { translations: [{ text: 'Hola', detected_source_language: 'EN' }] },
    );
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api-free.deepl.com/v2/translate');
    expect(call.headers['deepl-auth-key']).toBe('deepl-key');
    expect(JSON.parse(call.body ?? '{}')).toEqual({ text: ['Hello'], target_lang: 'ES' });
    expect(output[0].json.text).toBe('Hola');
  });

  it('uses a custom API URL when set', async () => {
    const { call } = await runOp(
      'deepl',
      'getUsage',
      { apiUrl: 'https://api.deepl.com/v2' },
      { character_count: 10, character_limit: 500000 },
    );
    expect(call.url).toBe('https://api.deepl.com/v2/usage');
  });

  it('lists languages with a type query parameter', async () => {
    const { call, output } = await runOp(
      'deepl',
      'listLanguages',
      { languageType: 'source' },
      [{ language: 'EN', name: 'English' }],
    );
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe('https://api-free.deepl.com/v2/languages');
    expect(url.searchParams.get('type')).toBe('source');
    expect(output[0].json.language).toBe('EN');
  });

  it('reads usage', async () => {
    const { call, output } = await runOp('deepl', 'getUsage', {}, {
      character_count: 10,
      character_limit: 500000,
    });
    expect(call.method).toBe('GET');
    expect(call.url).toBe('https://api-free.deepl.com/v2/usage');
    expect(output[0].json.character_limit).toBe(500000);
  });
});

describe('Together AI', () => {
  it('runs a chat completion with parsed messages JSON', async () => {
    const { call, output } = await runOp(
      'together',
      'chatCompletions',
      {
        token: 'tgp_test',
        messages: '[{"role":"user","content":"Hi"}]',
        maxTokens: 128,
      },
      { choices: [{ message: { role: 'assistant', content: 'Hello there' } }] },
    );
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.together.xyz/v1/chat/completions');
    expect(call.headers.authorization).toBe('Bearer tgp_test');
    expect(JSON.parse(call.body ?? '{}')).toEqual({
      model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      messages: [{ role: 'user', content: 'Hi' }],
      max_tokens: 128,
    });
    expect((output[0].json.choices as { message: { content: string } }[])[0].message.content).toBe(
      'Hello there',
    );
  });

  it('lists models from a top-level array', async () => {
    const { call, output } = await runOp('together', 'listModels', {}, [
      { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', type: 'chat' },
      { id: 'togethercomputer/m2-bert-80M-8k-retrieval', type: 'embedding' },
    ]);
    expect(call.method).toBe('GET');
    expect(call.url).toBe('https://api.together.xyz/v1/models');
    expect(output.map((item) => item.json.id)).toEqual([
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'togethercomputer/m2-bert-80M-8k-retrieval',
    ]);
  });

  it('creates embeddings', async () => {
    const { call, output } = await runOp(
      'together',
      'embeddings',
      { input: 'Hello world' },
      { data: [{ embedding: [0.1, 0.2] }] },
    );
    expect(call.url).toBe('https://api.together.xyz/v1/embeddings');
    expect(JSON.parse(call.body ?? '{}')).toEqual({
      model: 'togethercomputer/m2-bert-80M-8k-retrieval',
      input: 'Hello world',
    });
    expect((output[0].json.data as { embedding: number[] }[])[0].embedding).toEqual([0.1, 0.2]);
  });
});

describe('Fireworks AI', () => {
  it('runs a chat completion', async () => {
    const { call, output } = await runOp(
      'fireworks',
      'chatCompletions',
      { token: 'fw_test', maxTokens: 256 },
      { choices: [{ message: { role: 'assistant', content: 'Hi' } }] },
    );
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.fireworks.ai/inference/v1/chat/completions');
    expect(call.headers.authorization).toBe('Bearer fw_test');
    expect(JSON.parse(call.body ?? '{}')).toEqual({
      model: 'accounts/fireworks/models/llama-v3p1-8b-instruct',
      messages: [
        { role: 'user', content: 'Say hello in one sentence.' },
      ],
      max_tokens: 256,
    });
    expect((output[0].json.choices as { message: { content: string } }[])[0].message.content).toBe('Hi');
  });

  it('lists models from the data array', async () => {
    const { call, output } = await runOp('fireworks', 'listModels', {}, {
      object: 'list',
      data: [{ id: 'accounts/fireworks/models/llama-v3p1-8b-instruct' }],
    });
    expect(call.url).toBe('https://api.fireworks.ai/inference/v1/models');
    expect(output[0].json.id).toBe('accounts/fireworks/models/llama-v3p1-8b-instruct');
  });
});

describe('DeepInfra', () => {
  it('runs a chat completion on the OpenAI-compatible path', async () => {
    const { call, output } = await runOp(
      'deepinfra',
      'chatCompletions',
      { token: 'di_test', messages: '[{"role":"user","content":"Hi"}]' },
      { choices: [{ message: { role: 'assistant', content: 'Hello' } }] },
    );
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.deepinfra.com/v1/openai/chat/completions');
    expect(call.headers.authorization).toBe('Bearer di_test');
    expect(JSON.parse(call.body ?? '{}')).toEqual({
      model: 'meta-llama/Meta-Llama-3.1-8B-Instruct',
      messages: [{ role: 'user', content: 'Hi' }],
      max_tokens: 512,
    });
    expect((output[0].json.choices as { message: { content: string } }[])[0].message.content).toBe(
      'Hello',
    );
  });

  it('lists models from the data array', async () => {
    const { call, output } = await runOp('deepinfra', 'listModels', {}, {
      object: 'list',
      data: [{ id: 'meta-llama/Meta-Llama-3.1-8B-Instruct' }],
    });
    expect(call.method).toBe('GET');
    expect(call.url).toBe('https://api.deepinfra.com/v1/openai/models');
    expect(output[0].json.id).toBe('meta-llama/Meta-Llama-3.1-8B-Instruct');
  });
});
