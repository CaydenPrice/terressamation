import type { ChatMessage, ChatRequest, ChatResult } from '../shared/types';
import { fetchOutboundText, OutboundError, redactUrl, type OutboundFetchResult } from './outbound';

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
export const DEFAULT_OLLAMA_MODEL = 'gemma4:e2b';
export const DEFAULT_OPENAI_URL = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
export const HORDE_URL = 'https://oai.aihorde.net/v1';

function envValue(key: string): string | undefined {
  if (typeof process === 'undefined' || !process.env) return undefined;
  const value = process.env[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function clip(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  if (content === null || content === undefined) return '';
  return String(content);
}

function isDirectOutboundFailure(err: unknown): err is OutboundError {
  return err instanceof OutboundError && err.kind !== 'network';
}

function timeoutMessage(label: string, timeoutMs: number): string {
  return `${label} timed out after ${Math.round(timeoutMs / 1000)}s. Try again or pick a smaller model.`;
}

function demoReply(messages: ChatMessage[]): string {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  if (/reply with the single word:\s*ready/i.test(lastUser)) return 'ready';
  const clean = clip(lastUser, 140);
  if (!clean) return 'Demo AI is ready. Connect Ollama or an OpenAI-compatible provider for full model answers.';
  return `Demo AI read your request: "${clean}". Connect Ollama or an OpenAI-compatible provider for a full model answer.`;
}

async function callOllama(request: ChatRequest, fetchImpl: typeof fetch): Promise<ChatResult> {
  const rawBase = request.credential?.baseUrl?.trim() || envValue('OLLAMA_URL') || DEFAULT_OLLAMA_URL;
  let base = trimSlash(rawBase);
  if (base.endsWith('/api/chat')) base = base.slice(0, -'/api/chat'.length);
  else if (base.endsWith('/v1')) base = base.slice(0, -'/v1'.length);
  const model = request.model?.trim() || envValue('OLLAMA_MODEL') || DEFAULT_OLLAMA_MODEL;
  const temperature = Number.isFinite(request.temperature) ? Number(request.temperature) : 0.4;
  const label = `Ollama at ${redactUrl(base)}`;

  let result: OutboundFetchResult;
  try {
    result = await fetchOutboundText(
      fetchImpl,
      `${base}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: request.messages,
          stream: false,
          options: { temperature },
        }),
      },
      { timeoutMs: 120_000, timeoutMessage: timeoutMessage(label, 120_000) },
    );
  } catch (err) {
    if (isDirectOutboundFailure(err)) throw new Error(err.message);
    throw new Error(
      `Cannot reach ${label}. Start Ollama, then run: ollama pull ${model}. (${errorText(err)})`,
    );
  }

  const text = result.text;
  if (!result.ok) {
    if (result.status === 404) {
      throw new Error(`Ollama model "${model}" is not installed. Run: ollama pull ${model}. (${clip(text)})`);
    }
    throw new Error(`Ollama request failed (HTTP ${result.status}): ${clip(text) || result.statusText}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Ollama returned a response that was not JSON: ${clip(text)}`);
  }
  const obj = (data ?? {}) as { message?: { content?: unknown }; model?: string; response?: string };
  const content = contentToText(obj.message?.content ?? obj.response);
  if (!content) throw new Error('Ollama returned an empty response. Check that the model finished loading.');
  return { text: content, model: obj.model || model, provider: 'ollama' };
}

async function callOpenAiCompatible(
  request: ChatRequest,
  fetchImpl: typeof fetch,
  provider: 'openai' | 'horde',
): Promise<ChatResult> {
  const isHorde = provider === 'horde';
  if (isHorde) {
    const base = trimSlash(request.credential?.baseUrl?.trim() || envValue('HORDE_BASE_URL') || HORDE_URL);
    const apiKey = request.credential?.apiKey || envValue('HORDE_API_KEY');
    let model = request.model?.trim() || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const displayBase = redactUrl(base);
    if (!model || model.toLowerCase() === 'auto') {
      let listResult: OutboundFetchResult;
      try {
        listResult = await fetchOutboundText(fetchImpl, `${base}/models`, { headers }, {
          timeoutMs: 25_000,
          timeoutMessage: timeoutMessage('AI Horde', 25_000),
        });
      } catch (err) {
        if (isDirectOutboundFailure(err)) throw new Error(err.message);
        throw new Error(`Cannot reach AI Horde at ${displayBase}. Connect Ollama for a reliable local model. (${errorText(err)})`);
      }
      const listText = listResult.text;
      if (!listResult.ok) {
        throw new Error(
          `AI Horde could not list models (HTTP ${listResult.status}). Try again, or connect Ollama for a reliable local model.`,
        );
      }
      let listData: unknown;
      try {
        listData = JSON.parse(listText);
      } catch {
        throw new Error('AI Horde returned an unreadable model list.');
      }
      const rawList = Array.isArray(listData)
        ? listData
        : Array.isArray((listData as { data?: unknown }).data)
          ? (listData as { data: unknown[] }).data
          : [];
      const first = rawList[0];
      if (typeof first === 'string') model = first;
      else if (first && typeof first === 'object') {
        const entry = first as { id?: unknown; name?: unknown; model?: unknown };
        model = String(entry.id ?? entry.name ?? entry.model ?? '').trim();
      }
      if (!model) {
        throw new Error('AI Horde has no models available right now. Try again, or connect Ollama for a local model.');
      }
    }

    let result: OutboundFetchResult;
    try {
      result = await fetchOutboundText(
        fetchImpl,
        `${base}/chat/completions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            messages: request.messages,
            temperature: Number.isFinite(request.temperature) ? Number(request.temperature) : 0.4,
          }),
        },
        { timeoutMs: 120_000, timeoutMessage: timeoutMessage('AI Horde', 120_000) },
      );
    } catch (err) {
      if (isDirectOutboundFailure(err)) throw new Error(err.message);
      throw new Error(`Cannot reach AI Horde at ${displayBase}. Try again, or connect Ollama for a local model. (${errorText(err)})`);
    }
    const text = result.text;
    if (!result.ok) {
      if (result.status === 429) {
        throw new Error('AI Horde is busy right now (HTTP 429). Wait a moment and try again, or connect Ollama for a local model.');
      }
      throw new Error(`AI Horde request failed (HTTP ${result.status}): ${clip(text) || result.statusText}`);
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`AI Horde returned a response that was not JSON: ${clip(text)}`);
    }
    const choice = (data as { choices?: { message?: { content?: unknown } }[] }).choices?.[0];
    const content = contentToText(choice?.message?.content).trim();
    if (!content) throw new Error('AI Horde returned an empty response. Try again in a moment.');
    return { text: content, model, provider: 'horde' };
  }

  const rawBase =
    request.credential?.baseUrl?.trim() || envValue('OPENAI_BASE_URL') || DEFAULT_OPENAI_URL;
  let base = trimSlash(rawBase);
  if (base.endsWith('/chat/completions')) base = base.slice(0, -'/chat/completions'.length);
  const apiKey = request.credential?.apiKey || envValue('OPENAI_API_KEY');
  if (!apiKey) {
    throw new Error(
      'This OpenAI-compatible model needs an API key. Open Connections and add one, or switch the node to Ollama or Demo AI.',
    );
  }
  const model = request.model?.trim() || envValue('OPENAI_MODEL') || DEFAULT_OPENAI_MODEL;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  const displayBase = redactUrl(base);
  const label = `the AI provider at ${displayBase}`;

  let result: OutboundFetchResult;
  try {
    result = await fetchOutboundText(
      fetchImpl,
      `${base}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: request.messages,
          temperature: Number.isFinite(request.temperature) ? Number(request.temperature) : 0.4,
        }),
      },
      { timeoutMs: 120_000, timeoutMessage: timeoutMessage(label, 120_000) },
    );
  } catch (err) {
    if (isDirectOutboundFailure(err)) throw new Error(err.message);
    throw new Error(`Cannot reach ${label}. Check the base URL and your network. (${errorText(err)})`);
  }
  const text = result.text;
  if (!result.ok) {
    if (result.status === 401 || result.status === 403) {
      throw new Error(
        `The AI provider rejected the API key (HTTP ${result.status}). Check the connection under Connections.`,
      );
    }
    if (result.status === 429) {
      throw new Error(
        `The AI provider's rate limit was reached (HTTP 429). Wait a moment, try a smaller model, or use Ollama locally.`,
      );
    }
    if (result.status === 404) {
      throw new Error(
        `Model "${model}" was not found at ${displayBase}. Check the model name and base URL. (${clip(text)})`,
      );
    }
    throw new Error(`AI request failed (HTTP ${result.status}): ${clip(text) || result.statusText}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`The AI provider returned a response that was not JSON: ${clip(text)}`);
  }
  const choice = (data as { choices?: { message?: { content?: unknown } }[] }).choices?.[0];
  const content = contentToText(choice?.message?.content).trim();
  if (!content) throw new Error('The AI provider returned an empty response. Try again or pick another model.');
  return { text: content, model: (data as { model?: string }).model || model, provider: 'openai' };
}

/**
 * Send a chat request to the selected provider.
 * Demo AI is offline. Ollama needs no key. OpenAI-compatible uses a saved key.
 */
export async function completeChat(request: ChatRequest): Promise<ChatResult> {
  const fetchImpl: typeof fetch = request.fetchImpl ?? ((input, init) => fetch(input, init));
  const provider = request.provider;
  if (provider === 'demo') {
    return { text: demoReply(request.messages), model: 'terressamation-demo', provider: 'demo' };
  }
  if (provider === 'ollama') return callOllama(request, fetchImpl);
  if (provider === 'openai' || provider === 'horde') return callOpenAiCompatible(request, fetchImpl, provider);
  throw new Error(`Unknown AI provider "${String(provider)}". Use demo, ollama, openai, or horde.`);
}

/** Parse JSON from a model response, tolerating markdown fences and extra prose. */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('The AI returned an empty response.');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidates = [fenced?.[1]?.trim(), trimmed].filter((v): v is string => Boolean(v));
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the first JSON object or array inside the candidate.
    }
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
      } catch {
        // Keep looking.
      }
    }
    const firstBracket = candidate.indexOf('[');
    const lastBracket = candidate.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      try {
        return JSON.parse(candidate.slice(firstBracket, lastBracket + 1));
      } catch {
        // Keep looking.
      }
    }
  }
  throw new Error(`The AI response was not valid JSON: ${clip(trimmed, 180)}`);
}
