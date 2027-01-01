import type { CustomNodeDef, Item } from '../shared/types';
import { isPlainObject, resolveText, resolveValue, stringifyValue, type ExpressionContext } from './expression';
import { integrationContext, toBase64 } from './integrations';
import { fetchOutboundText, OutboundError, redactUrl, type OutboundFetchResult } from './outbound';
import type { RunState } from './engine';

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const EXACT_PLACEHOLDER = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/;
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function errorToMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err ?? 'Unknown error');
}

function clipText(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function singleLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim();
}

function configText(state: RunState, key: string): unknown {
  return state.config ? state.config[key] : undefined;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}

function setHeader(headers: Record<string, string>, name: string, value: string): void {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) delete headers[key];
  }
  headers[name] = value;
}

/** Replace `{key}` with the text value when the key is a defined field; leave other braces alone. */
function replaceTextPlaceholders(text: string, values: Record<string, unknown>): string {
  return text.replace(PLACEHOLDER, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? stringifyValue(values[key]) : match,
  );
}

/** Replace `{key}` with a URL-encoded value for path/query insertion. */
function replaceUrlPlaceholders(text: string, values: Record<string, unknown>): string {
  return text.replace(PLACEHOLDER, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? encodeURIComponent(stringifyValue(values[key])) : match,
  );
}

/**
 * Substitute `{field}` placeholders in a resolved JSON tree. A string that is
 * only a placeholder keeps the field's type (numbers and booleans stay typed).
 */
function replaceTreePlaceholders(value: unknown, values: Record<string, unknown>): unknown {
  if (typeof value === 'string') {
    const exact = EXACT_PLACEHOLDER.exec(value);
    if (exact && Object.prototype.hasOwnProperty.call(values, exact[1])) {
      const raw = values[exact[1]];
      return raw === undefined ? '' : raw;
    }
    return replaceTextPlaceholders(value, values);
  }
  if (Array.isArray(value)) return value.map((entry) => replaceTreePlaceholders(entry, values));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      Object.defineProperty(out, key, {
        value: replaceTreePlaceholders(entry, values),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

function parseObjectTemplate(text: unknown, label: string, name: string): Record<string, unknown> | null {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(`${name}: ${label} must be a JSON object.`);
  }
  if (!isPlainObject(parsed)) throw new Error(`${name}: ${label} must be a JSON object.`);
  return parsed;
}

function parseBodyTemplate(text: unknown, name: string): unknown {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(`${name}: Body must be valid JSON.`);
  }
}

function getDotted(data: unknown, path: string): unknown {
  let current: unknown = data;
  for (const part of path.split('.')) {
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(part)) return undefined;
      current = current[Number(part)];
      continue;
    }
    if (!isPlainObject(current)) return undefined;
    current = current[part];
  }
  return current;
}

function fieldValues(def: CustomNodeDef, state: RunState, ctx: ExpressionContext): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  const fields = Array.isArray(def.fields) ? def.fields : [];
  for (const field of fields) {
    const configured = configText(state, field.key);
    const raw = configured !== undefined ? configured : field.defaultValue;
    let value = resolveValue(raw, ctx);
    if (value === undefined || value === null) {
      value = field.type === 'boolean' ? false : '';
    }
    if (field.type === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      value = Number(value);
    } else if (field.type === 'boolean' && typeof value === 'string') {
      value = /^(true|1|yes|on)$/i.test(value.trim());
    }
    values[field.key] = value;
  }
  return values;
}

function applyAuth(
  def: CustomNodeDef,
  state: RunState,
  ctx: ExpressionContext,
  headers: Record<string, string>,
  name: string,
): void {
  const auth = def.auth ?? 'none';
  if (auth === 'none') return;

  if (auth === 'bearer' || auth === 'header') {
    const rawToken = configText(state, 'token');
    const token = singleLine(resolveText(rawToken ?? '', ctx));
    if (auth === 'bearer') {
      if (token) {
        if (!hasHeader(headers, 'authorization')) headers.Authorization = `Bearer ${token}`;
      } else if (!hasHeader(headers, 'authorization')) {
        throw new Error(`${name} needs an API token. Open the node settings and add one.`);
      }
      return;
    }
    const headerName = (def.authHeader ?? '').trim() || 'X-API-Key';
    if (!HEADER_NAME.test(headerName)) {
      throw new Error(`${name}: "${headerName}" is not a valid auth header name.`);
    }
    if (token) setHeader(headers, headerName, token);
    else if (!hasHeader(headers, headerName)) {
      throw new Error(`${name} needs an API token. Open the node settings and add one.`);
    }
    return;
  }

  // basic
  const username = singleLine(resolveText(configText(state, 'username') ?? '', ctx));
  const password = singleLine(resolveText(configText(state, 'password') ?? '', ctx));
  if (username && password) {
    if (!hasHeader(headers, 'authorization')) {
      headers.Authorization = `Basic ${toBase64(`${username}:${password}`)}`;
    }
  } else if (!hasHeader(headers, 'authorization')) {
    throw new Error(`${name} needs a username and password. Open the node settings and add them.`);
  }
}

interface CustomResponse {
  ok: boolean;
  status: number;
  statusText: string;
  text: string;
  data: unknown;
}

async function customRequest(
  state: RunState,
  url: string,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  name: string,
): Promise<CustomResponse> {
  let result: OutboundFetchResult;
  try {
    const init: RequestInit = { method, headers };
    if (body !== undefined) init.body = body;
    result = await fetchOutboundText(state.fetchImpl, url, init, {
      timeoutMs: 30_000,
      timeoutMessage: `${name} timed out after 30s.`,
    });
  } catch (err) {
    if (err instanceof OutboundError) {
      if (err.kind === 'timeout' || err.kind === 'blocked') throw new Error(err.message);
      throw new Error(`${name} request failed: ${err.message}`);
    }
    throw new Error(`${name} request failed: ${errorToMessage(err)}`);
  }
  const text = result.text;
  let data: unknown = text;
  const responseType = result.headers?.get?.('content-type') ?? '';
  if (text.trim()) {
    if (responseType.toLowerCase().includes('json') || /^[[{]/.test(text.trim())) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
  } else {
    data = null;
  }
  return { ok: result.ok, status: result.status, statusText: result.statusText ?? '', text, data };
}

/**
 * Run a user-made custom API node (`custom.<id>`). The definition is embedded
 * on the workflow node (`node.customDef`) so exported workflows stay portable.
 */
export async function executeCustomNode(state: RunState): Promise<Item[]> {
  const def = state.node.customDef;
  if (!def || !isPlainObject(def)) {
    throw new Error('This custom API node has no definition. Delete it and add it again from the palette.');
  }
  const name = (typeof def.name === 'string' && def.name.trim()) || 'Custom API';
  const method = String(def.method ?? 'GET').toUpperCase();
  const contentType = def.contentType ?? 'json';

  // Parse templates once so JSON mistakes fail before any network call.
  const headerTemplate = parseObjectTemplate(def.headers, 'Headers', name);
  const queryTemplate = parseObjectTemplate(def.query, 'Query', name);
  const wantsBody = method !== 'GET' && method !== 'DELETE' && contentType !== 'none' && Boolean((def.body ?? '').trim());
  const bodyTemplate = wantsBody ? parseBodyTemplate(def.body, name) : undefined;

  const results: Item[] = [];

  for (let i = 0; i < state.inputItems.length; i += 1) {
    const item = state.inputItems[i];
    const ctx = integrationContext(state, item, i);
    const values = fieldValues(def, state, ctx);

    // URL: expressions first, then field placeholders (encoded).
    const rawUrl = resolveText(def.url ?? '', ctx).trim();
    if (!rawUrl) throw new Error(`${name} needs a URL. Open the custom node editor and add one.`);
    const filledUrl = replaceUrlPlaceholders(rawUrl, values);
    let url: URL;
    try {
      url = new URL(filledUrl);
    } catch {
      throw new Error(`${name}: URL is not valid: ${redactUrl(filledUrl)}`);
    }
    if (!/^https?:$/.test(url.protocol)) {
      throw new Error(`${name} URL must start with http:// or https://.`);
    }

    // Headers from the definition.
    const headers: Record<string, string> = {};
    if (headerTemplate) {
      const resolvedHeaders = resolveValue(headerTemplate, ctx);
      if (isPlainObject(resolvedHeaders)) {
        for (const [rawKey, rawValue] of Object.entries(resolvedHeaders)) {
          if (rawValue === undefined || rawValue === null) continue;
          const key = rawKey.trim();
          if (!HEADER_NAME.test(key)) throw new Error(`${name}: "${rawKey}" is not a valid header name.`);
          const replaced = replaceTreePlaceholders(rawValue, values);
          if (replaced === undefined || replaced === null) continue;
          headers[key] = singleLine(typeof replaced === 'string' ? replaced : stringifyValue(replaced));
        }
      }
    }

    // Query parameters from the definition.
    if (queryTemplate) {
      const resolvedQuery = resolveValue(queryTemplate, ctx);
      if (isPlainObject(resolvedQuery)) {
        for (const [key, rawValue] of Object.entries(resolvedQuery)) {
          if (rawValue === undefined || rawValue === null) continue;
          const replaced = replaceTreePlaceholders(rawValue, values);
          if (replaced === undefined || replaced === null) continue;
          if (Array.isArray(replaced)) {
            for (const entry of replaced) {
              if (entry !== undefined && entry !== null) url.searchParams.append(key, stringifyValue(entry));
            }
          } else {
            url.searchParams.append(key, stringifyValue(replaced));
          }
        }
      }
    }

    if (!hasHeader(headers, 'accept')) headers.Accept = 'application/json';
    applyAuth(def, state, ctx, headers, name);

    // Body.
    let requestBody: string | undefined;
    if (wantsBody && bodyTemplate !== undefined) {
      const resolvedBody = resolveValue(bodyTemplate, ctx);
      const bodyTree = replaceTreePlaceholders(resolvedBody, values);
      if (contentType === 'form') {
        const params = new URLSearchParams();
        if (isPlainObject(bodyTree)) {
          for (const [key, value] of Object.entries(bodyTree)) {
            if (value === undefined || value === null) continue;
            params.append(key, stringifyValue(value));
          }
        }
        requestBody = params.toString();
        if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      } else {
        requestBody = JSON.stringify(bodyTree);
        if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = 'application/json';
      }
    }

    const response = await customRequest(state, url.toString(), method, headers, requestBody, name);
    if (!response.ok) {
      const statusText = response.statusText ? ` ${response.statusText}` : '';
      const detail = clipText(response.text, 240);
      throw new Error(`${name} failed (HTTP ${response.status}${statusText}): ${detail || 'Request failed'}`);
    }

    const httpInfo = { statusCode: response.status };
    const pushArray = (list: unknown[]) => {
      if (!list.length) {
        results.push({ json: { count: 0, items: [], _http: httpInfo } });
        return;
      }
      for (const entry of list) {
        results.push(isPlainObject(entry) ? { json: entry } : { json: { value: entry } });
      }
    };

    const data = response.data;
    const resultKey = (def.resultKey ?? '').trim();
    if (resultKey) {
      const payload = getDotted(data, resultKey);
      if (Array.isArray(payload)) pushArray(payload);
      else if (payload === undefined || payload === null) results.push({ json: { found: false, _http: httpInfo } });
      else if (isPlainObject(payload)) results.push({ json: { ...payload, _http: httpInfo } });
      else results.push({ json: { value: payload, _http: httpInfo } });
    } else if (isPlainObject(data)) {
      results.push({ json: { ...data, _http: httpInfo } });
    } else if (Array.isArray(data)) {
      results.push({ json: { data, _http: httpInfo } });
    } else {
      results.push({ json: { value: data, _http: httpInfo } });
    }
  }

  return results;
}
