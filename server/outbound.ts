import {
  assertOutboundUrl,
  checkResolvedAddresses,
  isIpLiteral,
  privateNetworkOptIn,
  redactUrl,
  type OutboundUrlOptions,
} from '../shared/outbound-url';

export { assertOutboundUrl, checkOutboundHost, checkResolvedAddresses, isIpLiteral, privateNetworkOptIn, redactUrl } from '../shared/outbound-url';

/** Default maximum response body size (10 MB). */
export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
/** Maximum number of redirects followed by fetchOutboundText. */
export const MAX_REDIRECTS = 5;

export type OutboundErrorKind = 'blocked' | 'timeout' | 'too_large' | 'redirect' | 'network';

export class OutboundError extends Error {
  readonly kind: OutboundErrorKind;

  constructor(kind: OutboundErrorKind, message: string) {
    super(message);
    this.name = 'OutboundError';
    this.kind = kind;
  }
}

export interface OutboundFetchOptions {
  timeoutMs: number;
  /** Message used when the request times out (headers or body). */
  timeoutMessage?: string;
  maxBytes?: number;
  maxRedirects?: number;
  allowPrivateNetwork?: boolean;
  /** Override the outbound allow list; empty means no allow list. */
  allowHosts?: string | string[];
  /** Override the outbound deny list; empty means no deny list. */
  denyHosts?: string | string[];
  /** Extra URL validation, for example an integration host allowlist. */
  validateUrl?: (url: URL) => void;
  /**
   * Force or skip Node DNS validation. By default it is enforced outside test
   * runtimes (Vitest sets VITEST/NODE_ENV=test for mocked fetch tests). Browsers
   * skip DNS resolution because they cannot perform it; the browser CORS and
   * network stack resolve the name instead.
   */
  requireDnsValidation?: boolean;
  /** DNS lookup timeout in milliseconds (default 2000). */
  dnsTimeoutMs?: number;
}

export interface OutboundFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Headers;
  text: string;
  /** Final URL after redirects (without userinfo/query in logs). */
  url: string;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err ?? 'Unknown error');
}

function formatLimit(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

function cloneHeaders(input: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) return out;
  if (typeof Headers !== 'undefined' && input instanceof Headers) {
    input.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(input)) {
    for (const [key, value] of input) out[key] = value;
    return out;
  }
  for (const [key, value] of Object.entries(input as Record<string, string>)) {
    if (value !== undefined && value !== null) out[key] = String(value);
  }
  return out;
}

function stripCredentialHeaders(headers: Record<string, string>): void {
  const sensitive = /(auth|token|key|secret|session|password|passwd|credential|signature|cookie|private)/i;
  for (const name of Object.keys(headers)) {
    if (sensitive.test(name)) delete headers[name];
  }
}

function deleteHeader(headers: Record<string, string>, name: string): void {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) delete headers[key];
  }
}

/** Vitest and other test runners set these variables. Production runs must not. */
function isTestRuntime(): boolean {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (!proc?.env) return false;
  return Boolean(proc.env.VITEST) || proc.env.NODE_ENV === 'test';
}

interface DnsModule {
  lookup?: (host: string, options: { all: true; verbatim: boolean }) => Promise<{ address: string }[]>;
}

interface DnsLookupResult {
  /** False in browsers or runtimes without a DNS module; no Node DNS check is possible there. */
  available: boolean;
  addresses: string[];
  /** True when the lookup failed, timed out, or returned no addresses. */
  failed: boolean;
}

async function loadDnsModule(): Promise<DnsModule | null> {
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  if (proc && typeof proc.getBuiltinModule === 'function') {
    try {
      const dns = proc.getBuiltinModule('node:dns/promises') as DnsModule | undefined;
      if (dns && typeof dns.lookup === 'function') return dns;
    } catch {
      // Fall through to the dynamic import below.
    }
  }
  try {
    // No static node: import, so the same module stays safe for browser bundles.
    const specifier = 'node:dns/promises';
    const dns = (await import(/* @vite-ignore */ specifier)) as DnsModule;
    return dns && typeof dns.lookup === 'function' ? dns : null;
  } catch {
    return null;
  }
}

/**
 * Resolve DNS in Node without a static node: import. Failures are returned as
 * `failed: true` so the caller can fail closed (block the request). Browsers
 * report `available: false` because they cannot resolve DNS in page code.
 */
async function resolveHostAddresses(hostname: string, timeoutMs: number): Promise<DnsLookupResult> {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    return { available: false, addresses: [], failed: false };
  }
  const dns = await loadDnsModule();
  if (!dns || typeof dns.lookup !== 'function') {
    return { available: false, addresses: [], failed: false };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rows = await Promise.race([
      dns.lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error('DNS lookup timed out'), { code: 'ETIMEOUT' }));
        }, Math.max(1, timeoutMs));
        (timer as { unref?: () => void }).unref?.();
      }),
    ]);
    if (!Array.isArray(rows) || rows.length === 0) {
      return { available: true, addresses: [], failed: true };
    }
    return { available: true, addresses: rows.map((row) => String(row.address)), failed: false };
  } catch {
    return { available: true, addresses: [], failed: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function prepareTarget(
  raw: string | URL,
  allowPrivate: boolean,
  validateUrl: ((url: URL) => void) | undefined,
  requireDns: boolean,
  dnsTimeoutMs: number,
  hostPolicy: Pick<OutboundUrlOptions, 'allowHosts' | 'denyHosts'> = {},
): Promise<URL> {
  let url: URL;
  try {
    url = assertOutboundUrl(raw, {
      allowPrivateNetwork: allowPrivate,
      allowHosts: hostPolicy.allowHosts,
      denyHosts: hostPolicy.denyHosts,
    });
  } catch (err) {
    throw new OutboundError('blocked', errorText(err));
  }
  if (validateUrl) {
    try {
      validateUrl(url);
    } catch (err) {
      throw new OutboundError('blocked', errorText(err));
    }
  }
  const host = url.hostname;
  if (requireDns && !isIpLiteral(host)) {
    const lookup = await resolveHostAddresses(host, dnsTimeoutMs);
    if (lookup.available) {
      if (lookup.failed || lookup.addresses.length === 0) {
        // Fail closed: if a server cannot verify where a host name points, do not call it.
        throw new OutboundError(
          'blocked',
          `Blocked outbound request: could not verify the host address for "${host}".`,
        );
      }
      try {
        checkResolvedAddresses(lookup.addresses, { allowPrivateNetwork: allowPrivate });
      } catch (err) {
        throw new OutboundError('blocked', errorText(err));
      }
    }
  }
  return url;
}

async function readLimitedText(
  response: Response,
  maxBytes: number,
  controller: AbortController,
): Promise<string> {
  const limitLabel = formatLimit(maxBytes);
  const lengthHeader = response.headers?.get?.('content-length') ?? null;
  if (lengthHeader && /^\d+$/.test(lengthHeader) && Number(lengthHeader) > maxBytes) {
    try {
      await response.body?.cancel?.();
    } catch {
      // Ignore cancel errors.
    }
    throw new OutboundError('too_large', `Response is larger than the ${limitLabel} limit.`);
  }

  const body = response.body as (ReadableStream<Uint8Array> & { getReader?: () => ReadableStreamDefaultReader<Uint8Array> }) | null | undefined;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // Ignore cancel errors.
          }
          throw new OutboundError('too_large', `Response is larger than the ${limitLabel} limit.`);
        }
        chunks.push(value);
      }
    } finally {
      try {
        reader.releaseLock?.();
      } catch {
        // Ignore release errors.
      }
    }
    if (controller.signal.aborted) throw new OutboundError('timeout', 'Request timed out.');
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder('utf-8').decode(merged);
  }

  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new OutboundError('too_large', `Response is larger than the ${limitLabel} limit.`);
  }
  return text;
}

/**
 * Fetch with SSRF validation (URL + DNS + redirects), a timeout that covers
 * reading the response body, a response size cap, and redirect credential
 * stripping. Validation is applied to every redirect target.
 */
export async function fetchOutboundText(
  fetchImpl: typeof fetch,
  rawUrl: string,
  init: RequestInit,
  options: OutboundFetchOptions,
): Promise<OutboundFetchResult> {
  const timeoutMs = Math.max(1, options.timeoutMs);
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const maxRedirects = Math.max(0, options.maxRedirects ?? MAX_REDIRECTS);
  const allowPrivate = options.allowPrivateNetwork ?? privateNetworkOptIn();
  const requireDns = options.requireDnsValidation ?? !isTestRuntime();
  const dnsTimeoutMs = Math.max(1, options.dnsTimeoutMs ?? 2000);
  const timeoutMessage =
    options.timeoutMessage ?? `Request timed out after ${Math.max(1, Math.round(timeoutMs / 1000))}s.`;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  (timer as { unref?: () => void }).unref?.();

  try {
    const hostPolicy = { allowHosts: options.allowHosts, denyHosts: options.denyHosts };
    let currentUrl = await prepareTarget(
      rawUrl,
      allowPrivate,
      options.validateUrl,
      requireDns,
      dnsTimeoutMs,
      hostPolicy,
    );
    let method = String(init.method ?? 'GET').toUpperCase();
    let methodExplicit = init.method !== undefined;
    let headers = cloneHeaders(init.headers);
    let body = init.body;
    let redirects = 0;

    while (true) {
      let target = currentUrl;
      if (redirects > 0) {
        target = await prepareTarget(
          currentUrl.toString(),
          allowPrivate,
          options.validateUrl,
          requireDns,
          dnsTimeoutMs,
          hostPolicy,
        );
      }

      let response: Response;
      try {
        const requestInit: RequestInit = {
          ...init,
          headers,
          redirect: 'manual',
          signal: controller.signal,
        };
        if (methodExplicit) requestInit.method = method;
        else delete (requestInit as { method?: unknown }).method;
        if (body !== undefined && body !== null) requestInit.body = body;
        else delete (requestInit as { body?: unknown }).body;
        response = await fetchImpl(target.toString(), requestInit);
      } catch (err) {
        if (timedOut || controller.signal.aborted) throw new OutboundError('timeout', timeoutMessage);
        throw new OutboundError('network', errorText(err));
      }

      const status = response.status;
      const isRedirectStatus = status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
      const location = isRedirectStatus ? response.headers?.get?.('location') ?? null : null;
      if (location) {
        try {
          await response.body?.cancel?.();
        } catch {
          // Ignore cancel errors.
        }
        redirects += 1;
        if (redirects > maxRedirects) {
          throw new OutboundError('redirect', `Too many redirects (limit ${maxRedirects}).`);
        }
        let next: URL;
        try {
          next = new URL(location, target);
        } catch {
          throw new OutboundError('blocked', 'Blocked outbound request: the redirect target is not a valid URL.');
        }
        if (next.origin !== target.origin) {
          stripCredentialHeaders(headers);
          deleteHeader(headers, 'authorization');
          deleteHeader(headers, 'cookie');
          deleteHeader(headers, 'proxy-authorization');
        }
        if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) {
          method = 'GET';
          methodExplicit = true;
          body = undefined;
          deleteHeader(headers, 'content-length');
          deleteHeader(headers, 'content-type');
        }
        currentUrl = next;
        continue;
      }

      let text: string;
      try {
        text = await readLimitedText(response, maxBytes, controller);
      } catch (err) {
        if (err instanceof OutboundError) {
          if (timedOut || controller.signal.aborted) throw new OutboundError('timeout', timeoutMessage);
          throw err;
        }
        if (timedOut || controller.signal.aborted) throw new OutboundError('timeout', timeoutMessage);
        throw new OutboundError('network', errorText(err));
      }
      if (timedOut || controller.signal.aborted) throw new OutboundError('timeout', timeoutMessage);

      return {
        ok: Boolean(response.ok),
        status,
        statusText: response.statusText ?? '',
        headers: response.headers,
        text,
        url: target.toString(),
      };
    }
  } catch (err) {
    if (err instanceof OutboundError) throw err;
    if (timedOut || controller.signal.aborted) throw new OutboundError('timeout', timeoutMessage);
    throw new OutboundError('network', errorText(err));
  } finally {
    clearTimeout(timer);
  }
}

export type { OutboundUrlOptions };
