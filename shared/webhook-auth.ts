/**
 * Webhook authentication helpers shared by the server and browser editions.
 *
 * Uses Web Crypto (SHA-256, HMAC-SHA256) so the same code runs in Node 20 and
 * browsers. No Node-only imports, no eval, and no secret values are returned in
 * failure results.
 */

export const DEFAULT_HMAC_HEADER = 'X-Terressamation-Signature';

export type HmacFailureReason = 'missing' | 'malformed' | 'mismatch' | 'no_secret';
export type BasicFailureReason = 'missing' | 'malformed' | 'mismatch' | 'no_credentials';

export interface HmacVerification {
  ok: boolean;
  reason?: HmacFailureReason;
}

export interface BasicVerification {
  ok: boolean;
  reason?: BasicFailureReason;
}

const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const encoder = new TextEncoder();

function subtleCrypto(): SubtleCrypto {
  const webCrypto = globalThis.crypto;
  if (!webCrypto || !webCrypto.subtle) {
    throw new Error('Web Crypto is not available in this environment.');
  }
  return webCrypto.subtle;
}

/** Copy a Uint8Array view into a plain ArrayBuffer for Web Crypto calls. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let index = 0; index < bytes.length; index += 1) {
    out += bytes[index].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let index = 0; index < out.length; index += 1) {
    out[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

async function sha256Bytes(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  const digest = await subtleCrypto().digest('SHA-256', toArrayBuffer(bytes));
  return new Uint8Array(digest);
}

/** Compare two strings without leaking their lengths through timing (hashes both first). */
export async function safeEqualText(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  return bytesEqual(left, right);
}

/** HMAC-SHA256 of the body with the secret, returned as lowercase hex. */
export async function hmacSha256Hex(secret: string, body: Uint8Array | string): Promise<string> {
  const key = await subtleCrypto().importKey(
    'raw',
    toArrayBuffer(encoder.encode(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const bytes = typeof body === 'string' ? encoder.encode(body) : body;
  const signature = await subtleCrypto().sign('HMAC', key, toArrayBuffer(bytes));
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Verify an inbound HMAC-SHA256 webhook signature.
 * Accepts `sha256=<hex>` (case-insensitive prefix) or a plain 64-character hex digest.
 */
export async function verifyHmacSignature(input: {
  secret: string | undefined;
  rawBody: Uint8Array | string;
  headerValue: string | undefined;
}): Promise<HmacVerification> {
  const secret = input.secret ?? '';
  if (!secret) return { ok: false, reason: 'no_secret' };
  const header = String(input.headerValue ?? '').trim();
  if (!header) return { ok: false, reason: 'missing' };

  let hex = header;
  const prefixed = /^sha256\s*=\s*(.*)$/i.exec(header);
  if (prefixed) hex = prefixed[1].trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return { ok: false, reason: 'malformed' };

  const expectedHex = await hmacSha256Hex(secret, input.rawBody);
  const suppliedBytes = hexToBytes(hex.toLowerCase());
  const expectedBytes = hexToBytes(expectedHex);
  if (!suppliedBytes || !expectedBytes) return { ok: false, reason: 'malformed' };
  return bytesEqual(suppliedBytes, expectedBytes) ? { ok: true } : { ok: false, reason: 'mismatch' };
}

/** Decode standard base64 strictly. Returns null for malformed input. */
function decodeBase64Strict(value: string): Uint8Array | null {
  if (!value || value.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const outLength = (value.length / 4) * 3 - padding;
  const out = new Uint8Array(outLength);
  let outIndex = 0;
  for (let index = 0; index < value.length; index += 4) {
    const c0 = BASE64_ALPHABET.indexOf(value[index]);
    const c1 = BASE64_ALPHABET.indexOf(value[index + 1]);
    const c2char = value[index + 2];
    const c3char = value[index + 3];
    const c2 = c2char === '=' ? 0 : BASE64_ALPHABET.indexOf(c2char);
    const c3 = c3char === '=' ? 0 : BASE64_ALPHABET.indexOf(c3char);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return null;
    const block = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIndex < outLength) out[outIndex++] = (block >> 16) & 0xff;
    if (outIndex < outLength) out[outIndex++] = (block >> 8) & 0xff;
    if (outIndex < outLength) out[outIndex++] = block & 0xff;
  }
  return outIndex === outLength ? out : null;
}

/**
 * Verify an HTTP Basic Authorization header against a configured username and password.
 * Credentials are compared as hashes in constant time.
 */
export async function verifyBasicAuth(input: {
  username: string | undefined;
  password: string | undefined;
  headerValue: string | undefined;
}): Promise<BasicVerification> {
  const username = input.username ?? '';
  const password = input.password ?? '';
  if (!username || !password) return { ok: false, reason: 'no_credentials' };
  const header = String(input.headerValue ?? '').trim();
  if (!header) return { ok: false, reason: 'missing' };
  const match = /^Basic[ \t]+([A-Za-z0-9+/]+={0,2})$/i.exec(header);
  if (!match) return { ok: false, reason: 'malformed' };
  const bytes = decodeBase64Strict(match[1]);
  if (!bytes) return { ok: false, reason: 'malformed' };
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const separator = decoded.indexOf(':');
  if (separator < 0) return { ok: false, reason: 'malformed' };
  const suppliedUser = decoded.slice(0, separator);
  const suppliedPass = decoded.slice(separator + 1);
  const [userOk, passOk] = await Promise.all([
    safeEqualText(suppliedUser, username),
    safeEqualText(suppliedPass, password),
  ]);
  return userOk && passOk ? { ok: true } : { ok: false, reason: 'mismatch' };
}

/** Return a safe header name for HMAC signatures, or the default when blank or invalid. */
export function normalizeHmacHeaderName(value: unknown): string {
  const name = String(value ?? '').trim();
  if (!name || name.length > 80 || !HEADER_NAME_RE.test(name)) return DEFAULT_HMAC_HEADER;
  return name;
}
