/**
 * Provider model discovery helpers shared by the server, the browser edition,
 * and the Inspector UI. Pure and browser-safe.
 */

export type DiscoverableProvider = 'ollama' | 'openai' | 'horde';

export const DISCOVERABLE_PROVIDERS: DiscoverableProvider[] = ['ollama', 'openai', 'horde'];

export const DISCOVERABLE_PROVIDER_LABELS: Record<DiscoverableProvider, string> = {
  ollama: 'Ollama',
  openai: 'OpenAI-compatible API',
  horde: 'AI Horde',
};

export const DEFAULT_DISCOVERY_BASE: Record<DiscoverableProvider, string> = {
  ollama: 'http://127.0.0.1:11434',
  openai: 'https://api.openai.com/v1',
  horde: 'https://oai.aihorde.net/v1',
};

export const MAX_MODELS = 200;
export const MAX_MODEL_NAME_LENGTH = 200;
export const MAX_MODELS_BASE_URL_LENGTH = 500;
export const MODEL_DISCOVERY_TIMEOUT_MS = 8_000;
export const MAX_MODELS_RESPONSE_BYTES = 512 * 1024;

export interface AiModelsRequest {
  provider: DiscoverableProvider;
  /** Saved connection id. Optional: environment fallback still applies on the server. */
  credentialId?: string;
}

export interface AiModelsResponse {
  models: string[];
  provider: DiscoverableProvider;
  source: DiscoverableProvider;
}

export function supportsModelDiscovery(provider: unknown): provider is DiscoverableProvider {
  return (
    typeof provider === 'string' &&
    (DISCOVERABLE_PROVIDERS as string[]).includes(provider.trim().toLowerCase())
  );
}

export function normalizeDiscoverableProvider(provider: unknown): DiscoverableProvider | null {
  if (typeof provider !== 'string') return null;
  const clean = provider.trim().toLowerCase();
  if (!supportsModelDiscovery(clean)) return null;
  return clean as DiscoverableProvider;
}

export function discoveryProviderLabel(provider: string): string {
  const normalized = normalizeDiscoverableProvider(provider);
  return normalized ? DISCOVERABLE_PROVIDER_LABELS[normalized] : 'AI provider';
}

/** Validate a request body for POST /api/ai/models. */
export function normalizeAiModelsRequest(raw: unknown): AiModelsRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Request body must be a JSON object.');
  }
  const body = raw as Record<string, unknown>;
  const provider = normalizeDiscoverableProvider(body.provider);
  if (!provider) {
    if (typeof body.provider !== 'string' || !body.provider.trim()) {
      throw new Error('Choose a model provider first.');
    }
    throw new Error(
      'Model discovery is not available for this provider. Use Ollama, an OpenAI-compatible API, or AI Horde.',
    );
  }
  let credentialId: string | undefined;
  if (provider !== 'horde' && typeof body.credentialId === 'string') {
    const clean = body.credentialId.trim().slice(0, 80);
    if (clean) credentialId = clean;
  }
  return credentialId ? { provider, credentialId } : { provider };
}

/**
 * Normalize a provider base URL the same way AI chat requests do, without
 * trailing slashes, endpoint paths, query strings, or embedded credentials.
 */
export function normalizeAiBaseUrl(provider: DiscoverableProvider, baseUrl?: string): string {
  const raw = String(baseUrl ?? '').trim() || DEFAULT_DISCOVERY_BASE[provider];
  if (raw.length > MAX_MODELS_BASE_URL_LENGTH) {
    throw new Error('The base URL is too long. Use 500 characters or fewer.');
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(
      'Enter a valid base URL, like http://127.0.0.1:11434 or https://api.openai.com/v1.',
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('The base URL must start with http:// or https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Remove the user name and password from the base URL. Put keys in a connection.');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('The base URL cannot include a query string or fragment.');
  }

  let pathname = parsed.pathname.replace(/\/+$/, '');
  const stripSuffix = (suffix: string) => {
    if (pathname.toLowerCase().endsWith(suffix)) pathname = pathname.slice(0, -suffix.length);
  };

  if (provider === 'ollama') {
    if (/\/api\/chat$/i.test(pathname)) stripSuffix('/api/chat');
    else if (/\/api\/tags$/i.test(pathname)) stripSuffix('/api/tags');
    else if (/\/v1$/i.test(pathname)) stripSuffix('/v1');
    else if (/\/api$/i.test(pathname)) stripSuffix('/api');
  } else if (/\/chat\/completions$/i.test(pathname)) {
    stripSuffix('/chat/completions');
  } else if (/\/models$/i.test(pathname)) {
    stripSuffix('/models');
  }

  const base = `${parsed.protocol}//${parsed.host}${pathname}`.replace(/\/+$/, '');
  return base || `${parsed.protocol}//${parsed.host}`;
}

export function buildModelsUrl(provider: DiscoverableProvider, baseUrl?: string): string {
  const base = normalizeAiBaseUrl(provider, baseUrl);
  return provider === 'ollama' ? `${base}/api/tags` : `${base}/models`;
}

function modelNameFromEntry(entry: unknown, provider: DiscoverableProvider): string {
  if (typeof entry === 'string') return entry;
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return '';
  const record = entry as Record<string, unknown>;
  const keys =
    provider === 'ollama' ? ['name', 'model', 'id'] : ['id', 'name', 'model'];
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

/** Extract, clean, dedupe, and cap model names from a provider response. */
export function parseModelList(provider: DiscoverableProvider, payload: unknown): string[] {
  let rawItems: unknown[] = [];
  if (Array.isArray(payload)) {
    rawItems = payload;
  } else if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const preferred =
      provider === 'ollama'
        ? [record.models, record.data]
        : [record.data, record.models];
    for (const candidate of preferred) {
      if (Array.isArray(candidate)) {
        rawItems = candidate;
        break;
      }
    }
  }

  const models: string[] = [];
  const seen = new Set<string>();
  for (const entry of rawItems) {
    let name = modelNameFromEntry(entry, provider).replace(/\s+/g, ' ').trim();
    // Strip control characters that could break option labels or logs.
    name = name.replace(/[\u0000-\u001f\u007f]/g, '');
    if (!name) continue;
    if (name.length > MAX_MODEL_NAME_LENGTH) name = name.slice(0, MAX_MODEL_NAME_LENGTH);
    if (seen.has(name)) continue;
    seen.add(name);
    models.push(name);
    if (models.length >= MAX_MODELS) break;
  }
  return models;
}
