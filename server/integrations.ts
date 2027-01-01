import type { Item } from '../shared/types';
import { getIntegrationDef } from '../shared/integrations/index';
import type { IntegrationDef, IntegrationOperation } from '../shared/integrations/index';
import { createExpressionContext, isPlainObject, resolveText, resolveValue, stringifyValue, type ExpressionContext } from './expression';
import { fetchOutboundText, OutboundError, type OutboundFetchResult } from './outbound';
import type { RunState } from './engine';
import { executeIcloudCalendar } from './icloud-calendar';

const OMIT = Symbol('omit');

function errorToMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err ?? 'Unknown error');
}

function clipText(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function configValue(state: RunState, key: string): unknown {
  if (state.config && state.config[key] !== undefined) return state.config[key];
  return state.def?.defaults[key];
}

function fieldLabel(state: RunState, key: string): string {
  return state.def?.fields?.find((field) => field.key === key)?.label ?? key;
}

export function integrationContext(state: RunState, item: Item, index: number): ExpressionContext {
  return createExpressionContext({
    json: item.json,
    index,
    nodes: state.namedOutputs,
    vars: state.options.variables ?? {},
    workflow: { id: state.workflow.id, name: state.workflow.name },
    execution: { id: state.executionMeta.id, mode: state.executionMeta.mode },
    now: state.runDate,
  });
}

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function toBase64Url(text: string): string {
  return toBase64(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function isLeafValue(value: unknown): value is { field: string; optional?: boolean; as?: string; spread?: boolean } {
  return (
    isPlainObject(value) &&
    typeof value.field === 'string' &&
    Object.keys(value).every((key) => ['field', 'optional', 'as', 'spread'].includes(key))
  );
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function resolveLeaf(state: RunState, ctx: ExpressionContext, leaf: { field: string; optional?: boolean; as?: string }): unknown {
  const label = fieldLabel(state, leaf.field);
  if (leaf.as === 'json') {
    const raw = configValue(state, leaf.field);
    if (isBlank(raw)) {
      if (leaf.optional) return OMIT;
      throw new Error(`${label} is empty. Add JSON in the node settings.`);
    }
    if (typeof raw !== 'string') return raw;
    const resolved = resolveText(raw, ctx).trim();
    try {
      return JSON.parse(resolved);
    } catch (err) {
      throw new Error(`${label} is not valid JSON: ${errorToMessage(err)}`);
    }
  }
  const raw = resolveValue(configValue(state, leaf.field), ctx);
  if (isBlank(raw)) {
    if (leaf.optional) return OMIT;
    if (leaf.as === 'number') throw new Error(`${label} needs a number. Add it in the node settings.`);
    if (leaf.as === 'boolean') return false;
    return raw === undefined || raw === null ? '' : raw;
  }
  if (leaf.as === 'number') {
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isFinite(n)) throw new Error(`${label} must be a number (got "${String(raw)}").`);
    return n;
  }
  if (leaf.as === 'boolean') {
    return raw === true || raw === 1 || /^(true|1|yes|on)$/i.test(String(raw).trim());
  }
  return raw;
}

function resolveTemplate(state: RunState, ctx: ExpressionContext, template: unknown): unknown {
  if (Array.isArray(template)) {
    const out: unknown[] = [];
    for (const entry of template) {
      const value = resolveTemplate(state, ctx, entry);
      if (value !== OMIT) out.push(value);
    }
    return out;
  }
  if (isLeafValue(template)) return resolveLeaf(state, ctx, template);
  if (isPlainObject(template)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(template)) {
      if (isLeafValue(entry) && entry.spread) {
        const value = resolveLeaf(state, ctx, entry);
        if (value === OMIT) continue;
        if (!isPlainObject(value)) {
          throw new Error(`${fieldLabel(state, entry.field)} must be a JSON object.`);
        }
        Object.assign(out, value);
        continue;
      }
      const value = resolveTemplate(state, ctx, entry);
      if (value !== OMIT) out[key] = value;
    }
    return out;
  }
  if (typeof template === 'string') return resolveText(template, ctx);
  return template;
}

interface IntegrationResponse {
  ok: boolean;
  status: number;
  statusText: string;
  text: string;
  data: unknown;
}

async function integrationRequest(
  state: RunState,
  url: string,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  label: string,
): Promise<IntegrationResponse> {
  let result: OutboundFetchResult;
  try {
    const init: RequestInit = { method, headers };
    if (body !== undefined) init.body = body;
    result = await fetchOutboundText(state.fetchImpl, url, init, {
      timeoutMs: 30_000,
      timeoutMessage: `${label} timed out after 30s.`,
    });
  } catch (err) {
    if (err instanceof OutboundError) {
      if (err.kind === 'timeout' || err.kind === 'blocked') throw new Error(err.message);
      throw new Error(`${label} request failed: ${err.message}`);
    }
    throw new Error(`${label} request failed: ${errorToMessage(err)}`);
  }
  const text = result.text;
  let data: unknown = text;
  const contentType = result.headers?.get?.('content-type') ?? '';
  if (text.trim()) {
    if (contentType.toLowerCase().includes('json') || /^[[{]/.test(text.trim())) {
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

function getDotted(data: unknown, path: string): unknown {
  let current: unknown = data;
  for (const part of path.split('.')) {
    if (!isPlainObject(current)) return undefined;
    current = current[part];
  }
  return current;
}

function credentialHeaders(state: RunState, def: IntegrationDef): Record<string, string> {
  const credentialId = String(configValue(state, 'credentialId') ?? '').trim();
  if (!credentialId) return {};
  const credential = state.options.credentials?.[credentialId];
  if (!credential) {
    throw new Error(
      `Connection not found for "${state.node.name}". Pick a saved connection in the node settings, or add one under Connections.`,
    );
  }
  const headers: Record<string, string> = {};
  if (isPlainObject(credential.data.headers)) {
    for (const [key, value] of Object.entries(credential.data.headers)) {
      if (key.trim()) headers[key.trim()] = String(value);
    }
  }
  if (!Object.keys(headers).length) {
    throw new Error(`Saved connection for "${state.node.name}" has no headers. Add an Authorization header to the connection.`);
  }
  void def;
  return headers;
}

function baseUrlFor(state: RunState, def: IntegrationDef, ctx: ExpressionContext): string {
  let base = def.baseUrl;
  if (def.baseUrlField) {
    const label = def.baseUrlField.label;
    const custom = resolveText(configValue(state, def.baseUrlField.key) ?? '', ctx).trim().replace(/\/+$/, '');
    if (custom) {
      if (!/^https?:\/\//i.test(custom)) throw new Error(`${def.label}: ${label} must start with https://.`);
      base = custom;
    } else if (/your[-.]/.test(base)) {
      throw new Error(`${def.label} needs its ${label} in the node settings. ${def.baseUrlField.help}`);
    }
  }
  let missing = '';
  base = base.replace(/\{(\w+)\}/g, (_, key: string) => {
    const fieldKey = def.baseUrlFields?.[key] ?? key;
    const value = resolveText(configValue(state, fieldKey) ?? '', ctx).trim();
    if (!value) {
      missing = fieldLabel(state, fieldKey);
      return '';
    }
    return encodeURIComponent(value);
  });
  if (missing) throw new Error(`${def.label} needs ${missing}. Add it in the node settings.`);
  if (/your[-.](domain|instance|store|subdomain)/i.test(base)) {
    throw new Error(`${def.label} still uses the placeholder URL. Open the node settings and enter your own site URL.`);
  }
  return base;
}

export async function executeIntegration(state: RunState): Promise<Item[]> {
  const def = getIntegrationDef(state.node.type);
  if (!def) {
    throw new Error(`Unknown integration "${state.node.type}". Re-add the node from the palette.`);
  }
  const operationId = String(configValue(state, 'operation') ?? def.operations[0].id);
  const operation = def.operations.find((entry) => entry.id === operationId) ?? def.operations[0];
  if (!operation) throw new Error(`${def.label} has no operations.`);

  if (def.id === 'icloud-calendar') return executeIcloudCalendar(state, def, operation);
  if (def.id === 'gmail' && operation.id === 'send') return executeGmailSend(state, def);

  const savedHeaders = credentialHeaders(state, def);
  const results: Item[] = [];

  for (let i = 0; i < state.inputItems.length; i += 1) {
    const item = state.inputItems[i];
    const ctx = integrationContext(state, item, i);

    let base = baseUrlFor(state, def, ctx);
    let missingPath: string[] = [];
    const path = operation.path.replace(/\{(\w+)\}/g, (_, placeholder: string) => {
      const fieldKey = operation.pathFields?.[placeholder] ?? placeholder;
      const value = resolveText(configValue(state, fieldKey) ?? '', ctx).trim();
      if (!value) {
        missingPath.push(fieldLabel(state, fieldKey));
        return '';
      }
      return encodeURIComponent(value);
    });
    if (missingPath.length) {
      throw new Error(`${def.label} needs ${missingPath.join(', ')}. Add it in the node settings.`);
    }

    base = base.replace(/\/+$/, '');
    let url: URL;
    try {
      url = new URL(operation.path === '/' ? base : `${base}${path.startsWith('/') ? path : `/${path}`}`);
    } catch {
      throw new Error(`${def.label} URL is not valid. Check the site URL in the node settings.`);
    }
    if (!/^https?:$/.test(url.protocol)) throw new Error(`${def.label} URL must start with http:// or https://.`);

    for (const [name, value] of Object.entries(operation.queryFixed ?? {})) {
      url.searchParams.set(name, resolveText(value, ctx));
    }
    for (const [param, fieldKey] of Object.entries(operation.query ?? {})) {
      const value = resolveValue(configValue(state, fieldKey), ctx);
      if (isBlank(value)) continue;
      url.searchParams.append(param, stringifyValue(value));
    }

    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(def.headers ?? {})) headers[key] = resolveText(value, ctx);
    for (const [key, value] of Object.entries(operation.headers ?? {})) headers[key] = resolveText(value, ctx);
    const hasHeader = (name: string) => Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());
    for (const [key, value] of Object.entries(savedHeaders)) {
      if (!hasHeader(key)) headers[key] = value;
    }
    const savedHasAuth = Object.keys(savedHeaders).some((key) => key.toLowerCase() === 'authorization');

    if (!hasHeader('accept')) headers.Accept = 'application/json';
    if (def.auth.kind === 'bearer') {
      const token = resolveText(configValue(state, 'token') ?? '', ctx).trim();
      if (token) {
        if (!hasHeader('authorization')) headers.Authorization = `Bearer ${token}`;
      } else if (!savedHasAuth) {
        throw new Error(`${def.label} needs ${def.auth.tokenLabel}. Add it in the node settings or pick a saved connection.`);
      }
    } else if (def.auth.kind === 'header') {
      const token = resolveText(configValue(state, 'token') ?? '', ctx).trim();
      if (token) {
        if (!hasHeader(def.auth.headerName)) headers[def.auth.headerName] = token;
      } else if (!savedHasAuth) {
        throw new Error(`${def.label} needs ${def.auth.tokenLabel}. Add it in the node settings or pick a saved connection.`);
      }
    } else if (def.auth.kind === 'basic') {
      const username = resolveText(configValue(state, 'username') ?? '', ctx).trim();
      const password = resolveText(configValue(state, 'password') ?? '', ctx);
      if (username && password) {
        if (!hasHeader('authorization')) headers.Authorization = `Basic ${toBase64(`${username}:${password}`)}`;
      } else if (username || password || !savedHasAuth) {
        throw new Error(`${def.label} needs ${def.auth.usernameLabel} and ${def.auth.passwordLabel}. Add them in the node settings.`);
      }
    }

    let requestBody: string | undefined;
    if (operation.body !== undefined && operation.method !== 'GET') {
      const resolved = resolveTemplate(state, ctx, operation.body);
      if (operation.contentType === 'form') {
        const params = new URLSearchParams();
        if (isPlainObject(resolved)) {
          for (const [key, value] of Object.entries(resolved)) {
            if (value === undefined || value === null) continue;
            params.append(key, stringifyValue(value));
          }
        }
        requestBody = params.toString();
        if (!hasHeader('content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      } else {
        requestBody = JSON.stringify(resolved);
        if (!hasHeader('content-type')) headers['Content-Type'] = 'application/json';
      }
    }

    const response = await integrationRequest(
      state,
      url.toString(),
      operation.method,
      headers,
      requestBody,
      `${def.label} ${operation.label.toLowerCase()}`,
    );
    if (!response.ok) {
      const statusText = response.statusText ? ` ${response.statusText}` : '';
      const detail = clipText(response.text, 240);
      throw new Error(`${def.label} ${operation.label.toLowerCase()} failed (HTTP ${response.status}${statusText}): ${detail || 'Request failed'}`);
    }

    const httpInfo = { statusCode: response.status };
    const pushArray = (list: unknown[]) => {
      let chosen = list;
      if (operation.sliceField) {
        const limit = Number(resolveValue(configValue(state, operation.sliceField), ctx));
        if (Number.isFinite(limit) && limit >= 0) chosen = chosen.slice(0, Math.floor(limit));
      }
      if (!chosen.length) {
        results.push({ json: { count: 0, items: [], _http: httpInfo } });
        return;
      }
      for (const entry of chosen) {
        results.push(isPlainObject(entry) ? { json: entry } : { json: { value: entry } });
      }
    };

    const data = response.data;
    if (operation.resultKey) {
      const payload = getDotted(data, operation.resultKey);
      if (Array.isArray(payload)) pushArray(payload);
      else if (payload === undefined || payload === null) results.push({ json: { found: false, _http: httpInfo } });
      else if (isPlainObject(payload)) results.push({ json: { ...payload, _http: httpInfo } });
      else results.push({ json: { value: payload, _http: httpInfo } });
    } else if (Array.isArray(data) && (operation.emitArray || operation.sliceField)) {
      pushArray(data);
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

function encodeMailHeader(text: string): string {
  if (!/[^\x00-\x7F]/.test(text)) return text;
  return `=?UTF-8?B?${toBase64(text)}?=`;
}

function wrapBase64(text: string): string {
  return toBase64(text).replace(/.{1,76}/g, '$&\r\n').trimEnd();
}

async function executeGmailSend(state: RunState, def: IntegrationDef): Promise<Item[]> {
  const savedHeaders = credentialHeaders(state, def);
  const results: Item[] = [];
  for (let i = 0; i < state.inputItems.length; i += 1) {
    const item = state.inputItems[i];
    const ctx = integrationContext(state, item, i);
    // Header injection guard: public form or chat input can reach these fields through expressions.
    const address = (raw: string, label: string): string => {
      const value = raw.trim();
      if (/[\r\n]/.test(value)) throw new Error(`Gmail ${label} cannot contain line breaks.`);
      return value;
    };
    const singleLine = (raw: string): string => raw.replace(/[\r\n]+/g, ' ').trim();
    const to = address(resolveText(configValue(state, 'to') ?? '', ctx), 'To address');
    if (!to) throw new Error('Gmail needs a To address. Add it in the node settings.');
    const cc = address(resolveText(configValue(state, 'cc') ?? '', ctx), 'Cc address');
    const from = address(resolveText(configValue(state, 'from') ?? '', ctx), 'From address');
    const subject = singleLine(resolveText(configValue(state, 'subject') ?? '', ctx));
    const body = resolveText(configValue(state, 'body') ?? '', ctx);

    const headers: Record<string, string> = { ...savedHeaders };
    const hasAuth = Object.keys(headers).some((key) => key.toLowerCase() === 'authorization');
    const token = resolveText(configValue(state, 'token') ?? '', ctx).trim();
    if (token) {
      if (!hasAuth) headers.Authorization = `Bearer ${token}`;
    } else if (!hasAuth) {
      throw new Error(`Gmail needs ${def.auth.kind === 'none' ? 'a token' : def.auth.kind === 'basic' ? 'account credentials' : def.auth.tokenLabel}. Add it in the node settings or pick a saved connection.`);
    }
    headers['Content-Type'] = 'application/json';

    const lines = [
      `To: ${to}`,
      ...(cc ? [`Cc: ${cc}`] : []),
      ...(from ? [`From: ${from}`] : []),
      `Subject: ${encodeMailHeader(subject)}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(body),
    ];
    const raw = toBase64Url(lines.join('\r\n'));
    const response = await integrationRequest(
      state,
      `${def.baseUrl}/users/me/messages/send`,
      'POST',
      headers,
      JSON.stringify({ raw }),
      'Gmail send',
    );
    if (!response.ok) {
      const detail = clipText(response.text, 240);
      throw new Error(`Gmail send failed (HTTP ${response.status}): ${detail || 'Request failed'}`);
    }
    const httpInfo = { statusCode: response.status };
    if (isPlainObject(response.data)) results.push({ json: { ...response.data, _http: httpInfo } });
    else results.push({ json: { value: response.data, _http: httpInfo } });
  }
  return results;
}
