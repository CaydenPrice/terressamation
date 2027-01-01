/** URL parse and build helpers for the URL node. */

export interface ParsedUrl {
  href: string;
  protocol: string;
  host: string;
  hostname: string;
  port: string;
  pathname: string;
  search: string;
  hash: string;
  origin: string;
  query: Record<string, string>;
}

function baseForParse(): string {
  return 'http://localhost';
}

export function parseUrlParts(value: unknown): ParsedUrl {
  const text = String(value ?? '').trim();
  if (!text) throw new Error('URL parse needs a URL.');
  if (text.length > 8192) throw new Error('URL is too long.');
  let url: URL;
  try {
    url = new URL(text, baseForParse());
  } catch {
    throw new Error('URL is not valid.');
  }
  const query: Record<string, string> = {};
  url.searchParams.forEach((val, key) => {
    if (query[key] === undefined) query[key] = val;
    else query[key] = `${query[key]},${val}`;
  });
  return {
    href: url.href,
    protocol: url.protocol.replace(/:$/, ''),
    host: url.host,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    origin: url.origin === 'null' ? '' : url.origin,
    query,
  };
}

function toQueryRows(query: unknown): Array<[string, unknown]> {
  if (query === undefined || query === null) return [];
  let source = query;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return [];
    try {
      source = JSON.parse(trimmed);
    } catch {
      throw new Error('Query parameters must be a JSON object or a list of name/value pairs.');
    }
  }
  if (Array.isArray(source)) {
    return source
      .filter(
        (entry): entry is Record<string, unknown> =>
          Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry),
      )
      .map((entry) => [String(entry.name ?? entry.key ?? ''), entry.value]);
  }
  if (typeof source === 'object') return Object.entries(source as Record<string, unknown>);
  throw new Error('Query parameters must be a JSON object or a list of name/value pairs.');
}

function appendQueryValue(params: URLSearchParams, name: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  if (Array.isArray(value)) {
    for (const item of value) appendQueryValue(params, name, item);
    return;
  }
  params.append(name, String(value));
}

export function buildUrl(base: unknown, query: unknown = {}): string {
  const text = String(base ?? '').trim();
  if (!text) throw new Error('URL build needs a base URL.');
  if (text.length > 8192) throw new Error('URL is too long.');
  let url: URL;
  try {
    url = new URL(text, baseForParse());
  } catch {
    throw new Error('Base URL is not valid.');
  }
  for (const [key, value] of toQueryRows(query)) {
    const name = String(key ?? '').trim();
    if (!name) continue;
    appendQueryValue(url.searchParams, name, value);
  }
  return url.href;
}

export function parseQueryString(value: unknown): Record<string, string> {
  const text = String(value ?? '').trim().replace(/^\?/, '');
  const out: Record<string, string> = {};
  if (!text) return out;
  const params = new URLSearchParams(text);
  params.forEach((val, key) => {
    if (out[key] === undefined) out[key] = val;
    else out[key] = `${out[key]},${val}`;
  });
  return out;
}

export function buildQueryString(query: unknown = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of toQueryRows(query)) {
    const name = String(key ?? '').trim();
    if (!name) continue;
    appendQueryValue(params, name, value);
  }
  return params.toString();
}
