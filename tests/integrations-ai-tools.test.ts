import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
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
    id: 'wf_ai_tools',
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

function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { message: 'Hello', text: 'Hello world' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('AI tools integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

interface OpCase {
  integration: string;
  operation: string;
  method: string;
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  bodyCheck?: (body: Record<string, unknown>) => void;
  outputCheck?: (output: Record<string, unknown>) => void;
}

const CASES: OpCase[] = [
  {
    integration: 'openai-api',
    operation: 'chat',
    method: 'POST',
    url: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('gpt-4o-mini');
      expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
      expect(body.temperature).toBe(0.7);
    },
  },
  {
    integration: 'openai-api',
    operation: 'listModels',
    method: 'GET',
    url: 'https://api.openai.com/v1/models',
    headers: { authorization: 'Bearer test-key' },
  },
  {
    integration: 'openai-api',
    operation: 'embeddings',
    method: 'POST',
    url: 'https://api.openai.com/v1/embeddings',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('text-embedding-3-small');
      expect(body.input).toBe('Hello world');
    },
    outputCheck: (output) => {
      expect(output.id).toBe('row-1');
    },
  },
  {
    integration: 'anthropic',
    operation: 'message',
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: { 'x-api-key': 'test-key', 'anthropic-version': '2023-06-01' },
    bodyCheck: (body) => {
      expect(body.model).toBe('claude-sonnet-4-5');
      expect(body.max_tokens).toBe(1024);
      expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
      expect(body.system).toBeUndefined();
    },
  },
  {
    integration: 'anthropic',
    operation: 'listModels',
    method: 'GET',
    url: 'https://api.anthropic.com/v1/models',
    headers: { 'x-api-key': 'test-key', 'anthropic-version': '2023-06-01' },
  },
  {
    integration: 'gemini',
    operation: 'generate',
    method: 'POST',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent',
    query: { key: 'test-key' },
    bodyCheck: (body) => {
      expect(body.contents).toEqual([{ parts: [{ text: 'Hello' }] }]);
      expect(body.generationConfig).toEqual({ temperature: 0.7 });
    },
  },
  {
    integration: 'gemini',
    operation: 'listModels',
    method: 'GET',
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    query: { key: 'test-key' },
  },
  {
    integration: 'gemini',
    operation: 'embed',
    method: 'POST',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent',
    query: { key: 'test-key' },
    bodyCheck: (body) => {
      expect(body.content).toEqual({ parts: [{ text: 'Hello world' }] });
    },
  },
  {
    integration: 'mistral',
    operation: 'chat',
    method: 'POST',
    url: 'https://api.mistral.ai/v1/chat/completions',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('mistral-small-latest');
      expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
    },
  },
  {
    integration: 'mistral',
    operation: 'listModels',
    method: 'GET',
    url: 'https://api.mistral.ai/v1/models',
    headers: { authorization: 'Bearer test-key' },
  },
  {
    integration: 'mistral',
    operation: 'embeddings',
    method: 'POST',
    url: 'https://api.mistral.ai/v1/embeddings',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('mistral-embed');
      expect(body.input).toBe('Hello world');
    },
    outputCheck: (output) => {
      expect(output.id).toBe('row-1');
    },
  },
  {
    integration: 'cohere',
    operation: 'chat',
    method: 'POST',
    url: 'https://api.cohere.com/v2/chat',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('command-a-03-2025');
      expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
      expect(body.stream).toBe(false);
    },
  },
  {
    integration: 'cohere',
    operation: 'embed',
    method: 'POST',
    url: 'https://api.cohere.com/v2/embed',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('embed-v4.0');
      expect(body.texts).toEqual(['Hello world']);
      expect(body.input_type).toBe('search_document');
      expect(body.embedding_types).toEqual(['float']);
    },
  },
  {
    integration: 'cohere',
    operation: 'listModels',
    method: 'GET',
    url: 'https://api.cohere.com/v1/models',
    headers: { authorization: 'Bearer test-key' },
  },
  {
    integration: 'groq',
    operation: 'chat',
    method: 'POST',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('llama-3.3-70b-versatile');
      expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
    },
  },
  {
    integration: 'groq',
    operation: 'listModels',
    method: 'GET',
    url: 'https://api.groq.com/openai/v1/models',
    headers: { authorization: 'Bearer test-key' },
  },
  {
    integration: 'perplexity',
    operation: 'chat',
    method: 'POST',
    url: 'https://api.perplexity.ai/chat/completions',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('sonar');
      expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
    },
  },
  {
    integration: 'perplexity',
    operation: 'listModels',
    method: 'GET',
    url: 'https://api.perplexity.ai/orchestrator/v1/models',
    headers: { authorization: 'Bearer test-key' },
  },
  {
    integration: 'openrouter',
    operation: 'chat',
    method: 'POST',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    headers: { authorization: 'Bearer test-key' },
    bodyCheck: (body) => {
      expect(body.model).toBe('openrouter/free');
      expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
    },
  },
  {
    integration: 'openrouter',
    operation: 'listModels',
    method: 'GET',
    url: 'https://openrouter.ai/api/v1/models',
    headers: { authorization: 'Bearer test-key' },
  },
  {
    integration: 'openrouter',
    operation: 'key',
    method: 'GET',
    url: 'https://openrouter.ai/api/v1/key',
    headers: { authorization: 'Bearer test-key' },
  },
];

describe('AI tool integrations', () => {
  it('ships every AI tool with all operations and defaults', () => {
    const ids = [
      'openai-api',
      'anthropic',
      'gemini',
      'mistral',
      'cohere',
      'groq',
      'perplexity',
      'openrouter',
    ];
    const covered = new Set(CASES.map((entry) => `${entry.integration}.${entry.operation}`));
    for (const id of ids) {
      const def = getNodeType(`app.${id}`);
      expect(def, id).toBeDefined();
      expect(def?.category).toBe('action');
      for (const operation of CASES.filter((entry) => entry.integration === id)) {
        expect(covered.has(`${id}.${operation.operation}`), `${id}.${operation.operation}`).toBe(true);
      }
    }
    for (const id of ids) {
      const def = getNodeType(`app.${id}`);
      const opField = def?.fields.find((field) => field.key === 'operation');
      const opIds = opField?.options?.map((option) => option.value) ?? [];
      expect(opIds.length, `${id} operations`).toBeGreaterThanOrEqual(2);
      for (const caseEntry of CASES.filter((entry) => entry.integration === id)) {
        expect(opIds, `${id} missing ${caseEntry.operation}`).toContain(caseEntry.operation);
      }
    }
  });

  it('runs every operation with the right request and auth', async () => {
    for (const entry of CASES) {
      const { calls, fetchImpl } = captureFetch((call) => {
        if (call.method === 'GET') {
          return jsonResponse({ data: [{ id: 'model-1' }], models: [{ id: 'model-1' }] });
        }
        return jsonResponse({
          id: 'resp-1',
          data: [{ id: 'row-1', embedding: [0.1, 0.2] }],
          choices: [{ message: { content: 'Hi' } }],
        });
      });
      const execution = await runIntegrationNode(
        `app.${entry.integration}`,
        { operation: entry.operation, token: 'test-key' },
        fetchImpl,
      );
      expect(execution.status, `${entry.integration}.${entry.operation} error: ${execution.error ?? ''}`).toBe('success');
      expect(calls, `${entry.integration}.${entry.operation} calls`).toHaveLength(1);
      const call = calls[0];
      expect(call.method, `${entry.integration}.${entry.operation} method`).toBe(entry.method);
      const url = new URL(call.url);
      expect(url.origin + url.pathname, `${entry.integration}.${entry.operation} url`).toBe(entry.url);
      for (const [key, value] of Object.entries(entry.headers ?? {})) {
        expect(call.headers[key], `${entry.integration}.${entry.operation} header ${key}`).toBe(value);
      }
      for (const [key, value] of Object.entries(entry.query ?? {})) {
        expect(url.searchParams.get(key), `${entry.integration}.${entry.operation} query ${key}`).toBe(value);
      }
      if (entry.bodyCheck) {
        expect(call.body, `${entry.integration}.${entry.operation} body`).toBeDefined();
        entry.bodyCheck(JSON.parse(call.body ?? '{}') as Record<string, unknown>);
      }
      if (entry.outputCheck) {
        const step = execution.steps.find((item) => item.nodeType === `app.${entry.integration}`);
        expect(step, `${entry.integration}.${entry.operation} step`).toBeDefined();
        entry.outputCheck((step?.output.main?.[0]?.json ?? {}) as Record<string, unknown>);
      }
    }
  });

  it('reports a clear error when a bearer token is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.openai-api', { operation: 'listModels', token: '' }, fetchImpl);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/OpenAI API needs OpenAI API key/);
  });

  it('uses a saved connection when no token field is set', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ data: [{ id: 'model-1' }] }));
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ message: 'Hello' }) });
    const action = makeNode('app.openai-api', 'Action', {
      operation: 'listModels',
      token: '',
      credentialId: 'cred_1',
    });
    const workflow = makeWorkflow('Saved connection test', [trigger, action], [link(trigger, action)]);
    const execution = await runWorkflow(workflow, {
      fetchImpl,
      credentials: {
        cred_1: {
          id: 'cred_1',
          name: 'OpenAI header',
          type: 'http',
          data: { headers: { Authorization: 'Bearer saved-token' } },
        },
      },
    });
    expect(execution.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('Bearer saved-token');
  });
});
