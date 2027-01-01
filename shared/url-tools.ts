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

export function buildUrl(
  base: unknown,
  query: Record<string, unknown> | Array<{ name: string; value: unknown }> = {},
): string {
  const text = String(base ?? '').trim();
  if (!text) throw new Error('URL build needs a base URL.');
  if (text.length > 8192) throw new Error('URL is too long.');
  let url: URL;
  try {
    url = new URL(text, baseForParse());
  } catch {
    throw new Error('Base URL is not valid.');
  }
  const entries: Array<[string, unknown]> = Array.isArray(query)
    ? query.filter((entry) => entry && typeof entry === 'object').map((entry) => [String(entry.name ?? ''), entry.value])
    : Object.entries(query && typeof query === 'object' ? query : {});
  for (const [key, value] of entries) {
    const name = String(key ?? '').trim();
    if (!name) continue;
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null) url.searchParams.append(name, String(item));
      }
    } else {
      url.searchParams.append(name, String(value));
    }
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

export function buildQueryString(query: Record<string, unknown> | Array<{ name: string; value: unknown }> = {}): string {
  const params = new URLSearchParams();
  const entries: Array<[string, unknown]> = Array.isArray(query)
    ? query.filter((entry) => entry && typeof entry === 'object').map((entry) => [String(entry.name ?? ''), entry.value])
    : Object.entries(query && typeof query === 'object' ? query : {});
  for (const [key, value] of entries) {
    const name = String(key ?? '').trim();
    if (!name || value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null) params.append(name, String(item));
      }
    } else {
      params.append(name, String(value));
    }
  }
  return params.toString();
}
