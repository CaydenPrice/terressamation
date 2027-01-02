import type {
  CustomNodeAuth,
  CustomNodeContentType,
  CustomNodeDef,
  CustomNodeFieldDef,
  CustomNodeFieldType,
  CustomNodeMethod,
  FieldDef,
  FieldOption,
  NodeTypeDef,
} from './types';

/** Slug used in the node type: `custom.<id>`. */
export const CUSTOM_NODE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

const FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const METHODS: CustomNodeMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const AUTH_KINDS: CustomNodeAuth[] = ['none', 'bearer', 'header', 'basic'];
const CONTENT_TYPES: CustomNodeContentType[] = ['json', 'form', 'none'];
const FIELD_TYPES: CustomNodeFieldType[] = ['text', 'textarea', 'number', 'boolean', 'json', 'select'];
const RESERVED_FIELD_KEYS = new Set(['token', 'username', 'password']);
/** Keys that can change object prototypes and must never be field names. */
const DANGEROUS_FIELD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_FIELDS = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function parseJsonObjectText(value: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (err) {
    throw new Error(`${label} must be valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isRecord(parsed)) throw new Error(`${label} must be a JSON object, for example {"Accept":"application/json"}.`);
  return parsed;
}

/** Turn a custom node name into a safe id slug. */
export function customNodeSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'custom-api';
}

/**
 * Validate and clean a custom API node definition.
 * Throws Error with a clear message the API can pass on as a 400.
 */
export function normalizeCustomNodeInput(raw: unknown): Omit<CustomNodeDef, 'createdAt' | 'updatedAt'> {
  if (!isRecord(raw)) throw new Error('Custom node details are required.');
  const name = asString(raw.name).trim();
  if (!name) throw new Error('Custom node name is required.');
  if (name.length > 80) throw new Error('Custom node name must be 80 characters or fewer.');

  const rawId = asString(raw.id).trim();
  const id = rawId || customNodeSlug(name);
  if (!CUSTOM_NODE_ID.test(id)) {
    throw new Error('Custom node ID must be lowercase letters, digits, and dashes (max 48 characters), for example my-crm.');
  }

  const description = asString(raw.description).trim();
  if (description.length > 400) throw new Error('Custom node description must be 400 characters or fewer.');

  const method = (asString(raw.method, 'GET').trim().toUpperCase() || 'GET') as CustomNodeMethod;
  if (!METHODS.includes(method)) throw new Error('Method must be GET, POST, PUT, PATCH, or DELETE.');

  const url = asString(raw.url).trim();
  if (!url) throw new Error('API URL is required.');
  if (url.length > 2000) throw new Error('API URL must be 2,000 characters or fewer.');
  if (!/^https?:\/\//i.test(url)) throw new Error('API URL must start with http:// or https://.');

  const readTemplateText = (key: 'headers' | 'query' | 'body', label: string): string => {
    const value = raw[key];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw new Error(`${label} must be JSON text.`);
    const trimmed = value.trim();
    if (trimmed.length > 8000) throw new Error(`${label} must be 8,000 characters or fewer.`);
    return trimmed;
  };

  const headers = readTemplateText('headers', 'Headers');
  if (headers) parseJsonObjectText(headers, 'Headers');
  const query = readTemplateText('query', 'Query');
  if (query) parseJsonObjectText(query, 'Query');
  const body = readTemplateText('body', 'Body');
  if (body) {
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(body);
    } catch (err) {
      throw new Error(`Body must be valid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (typeof parsedBody !== 'object' || parsedBody === null) {
      throw new Error('Body must be a JSON object or array.');
    }
  }

  const rawContentType = asString(raw.contentType).trim().toLowerCase();
  const contentType = (rawContentType || (body ? 'json' : 'none')) as CustomNodeContentType;
  if (!CONTENT_TYPES.includes(contentType)) throw new Error('Body type must be json, form, or none.');

  const auth = (asString(raw.auth, 'none').trim().toLowerCase() || 'none') as CustomNodeAuth;
  if (!AUTH_KINDS.includes(auth)) throw new Error('Auth must be none, bearer, header, or basic.');

  const authHeader = asString(raw.authHeader).trim() || 'X-API-Key';
  if (!HEADER_NAME.test(authHeader)) throw new Error('Auth header name is not valid.');

  const resultKey = asString(raw.resultKey).trim();
  if (resultKey.length > 120) throw new Error('Result key must be 120 characters or fewer.');

  if (raw.fields !== undefined && !Array.isArray(raw.fields)) throw new Error('Fields must be a list.');
  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  if (rawFields.length > MAX_FIELDS) throw new Error(`A custom node can have at most ${MAX_FIELDS} fields.`);

  const fields: CustomNodeFieldDef[] = [];
  const usedKeys = new Set<string>();
  for (const entry of rawFields) {
    if (!isRecord(entry)) throw new Error('Every custom field needs a key and a label.');
    const key = asString(entry.key).trim();
    if (!FIELD_KEY.test(key)) {
      throw new Error(`Field key "${key || '(empty)'}" must start with a letter or underscore and use only letters, digits, and underscores.`);
    }
    if (DANGEROUS_FIELD_KEYS.has(key)) {
      throw new Error(`Field key "${key}" is reserved and cannot be used.`);
    }
    if (RESERVED_FIELD_KEYS.has(key)) {
      throw new Error(`Field key "${key}" is reserved for auth. Use the Auth setting instead.`);
    }
    if (usedKeys.has(key)) throw new Error(`Field key "${key}" is used more than once.`);
    usedKeys.add(key);

    const type = (asString(entry.type, 'text').trim().toLowerCase() || 'text') as CustomNodeFieldType;
    if (!FIELD_TYPES.includes(type)) {
      throw new Error(`Field "${key}" type must be text, textarea, number, boolean, json, or select.`);
    }
    const label = asString(entry.label).trim() || key;
    if (label.length > 80) throw new Error(`Field "${key}" label must be 80 characters or fewer.`);
    const field: CustomNodeFieldDef = { key, label, type };

    const placeholder = asString(entry.placeholder).trim();
    if (placeholder) {
      if (placeholder.length > 120) throw new Error(`Field "${key}" placeholder must be 120 characters or fewer.`);
      field.placeholder = placeholder;
    }
    const help = asString(entry.help).trim();
    if (help) {
      if (help.length > 240) throw new Error(`Field "${key}" help text must be 240 characters or fewer.`);
      field.help = help;
    }
    if (entry.required === true) field.required = true;

    if (type === 'select') {
      const rawOptions = Array.isArray(entry.options)
        ? entry.options
        : typeof entry.options === 'string'
          ? entry.options.split(',')
          : [];
      const options = rawOptions
        .map((option) => String(option ?? '').trim())
        .filter(Boolean)
        .slice(0, 20);
      if (options.length === 0) throw new Error(`Field "${key}" is a select field and needs at least one option.`);
      field.options = options;
      const def = asString(entry.defaultValue).trim();
      field.defaultValue = options.includes(def) ? def : options[0];
    } else if (type === 'boolean') {
      field.defaultValue = entry.defaultValue === true || entry.defaultValue === 'true';
    } else if (type === 'number') {
      const rawDefault = entry.defaultValue;
      if (rawDefault === undefined || rawDefault === null || rawDefault === '') {
        field.defaultValue = 0;
      } else {
        const num = Number(rawDefault);
        if (!Number.isFinite(num)) throw new Error(`Field "${key}" default value must be a number.`);
        field.defaultValue = num;
      }
    } else {
      const def = entry.defaultValue === undefined || entry.defaultValue === null ? '' : String(entry.defaultValue);
      if (type === 'json' && def.trim()) {
        try {
          JSON.parse(def);
        } catch {
          throw new Error(`Field "${key}" default value must be valid JSON.`);
        }
      }
      field.defaultValue = def;
    }
    fields.push(field);
  }

  const cleaned: Omit<CustomNodeDef, 'createdAt' | 'updatedAt'> = {
    id,
    name,
    description,
    method,
    url,
    headers,
    query,
    body,
    contentType,
    auth,
    authHeader,
    resultKey,
    fields,
  };
  return cleaned;
}

/**
 * Throw a clear error when a workflow node embeds an invalid custom API definition.
 * Saves must reject bad definitions instead of silently dropping them.
 */
export function assertValidEmbeddedCustomDefs(nodes: unknown): void {
  if (!Array.isArray(nodes)) return;
  for (const candidate of nodes) {
    if (!isRecord(candidate) || !isRecord(candidate.customDef)) continue;
    try {
      normalizeCustomNodeInput(candidate.customDef);
    } catch (err) {
      const label =
        typeof candidate.name === 'string' && candidate.name.trim()
          ? candidate.name.trim().slice(0, 80)
          : typeof candidate.type === 'string' && candidate.type.trim()
            ? candidate.type.trim().slice(0, 80)
            : 'Custom API node';
      throw new Error(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function toFieldDef(field: CustomNodeFieldDef): FieldDef {
  const def: FieldDef = {
    key: field.key,
    label: field.label,
    type: field.type ?? 'text',
    placeholder: field.placeholder,
    help: field.help,
    defaultValue: field.defaultValue ?? '',
    required: field.required,
    rows: field.type === 'textarea' ? 4 : undefined,
  };
  if (field.type === 'select' && field.options) {
    def.options = field.options.map<FieldOption>((option) => ({ label: option, value: option }));
  }
  return def;
}

/** Build a catalog-style node definition from a custom API node. */
export function customNodeTypeDef(def: CustomNodeDef): NodeTypeDef {
  const fields: FieldDef[] = def.fields.map(toFieldDef);
  const defaults: Record<string, unknown> = {};
  for (const field of fields) defaults[field.key] = field.defaultValue ?? '';

  if (def.auth === 'bearer' || def.auth === 'header') {
    const label = def.auth === 'bearer' ? 'API token' : `${def.authHeader || 'X-API-Key'} token`;
    fields.push({
      key: 'token',
      label,
      type: 'text',
      placeholder: def.auth === 'bearer' ? 'Your API token' : 'Your API key',
      help: 'Stored in the node settings. Exports strip this field.',
      defaultValue: '',
    });
    defaults.token = '';
  } else if (def.auth === 'basic') {
    fields.push(
      { key: 'username', label: 'Username', type: 'text', defaultValue: '' },
      { key: 'password', label: 'Password', type: 'text', help: 'Stored in the node settings. Exports strip this field.', defaultValue: '' },
    );
    defaults.username = '';
    defaults.password = '';
  }

  let host = def.url;
  try {
    host = new URL(def.url.replace(/\{[^}]+\}/g, 'x')).host;
  } catch {
    host = def.url;
  }

  return {
    type: `custom.${def.id}`,
    label: def.name,
    category: 'action',
    description: def.description || `${def.method} ${host}`,
    icon: 'Code2',
    accent: 'teal',
    inputs: [{ id: 'main', label: 'Input' }],
    outputs: [{ id: 'main', label: 'Output' }],
    fields,
    defaults,
    aliases: ['custom', 'api', 'http', def.name.toLowerCase(), def.method.toLowerCase()],
    outputHint: `Response from ${def.name}. When the result path points at an array, each entry becomes one item.`,
    customDef: def,
  };
}
