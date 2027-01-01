/** Minimal HS256 JSON Web Token sign and verify helpers for the JWT node. */

export const JWT_TOKEN_LIMIT = 64 * 1024;

function base64UrlEncode(value: string | Uint8Array): string {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(value: string): string {
  let normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  if (pad) normalized += '='.repeat(4 - pad);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('JWT signing needs the Web Crypto API.');
  return subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function signHmac(secret: string, data: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('JWT signing needs the Web Crypto API.');
  const key = await importHmacKey(secret);
  const signature = await subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return base64UrlEncode(new Uint8Array(signature));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function parseJwtJson(value: unknown, label: string): Record<string, unknown> {
  if (value === undefined || value === null || value === '') return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  const text = String(value).trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed as Record<string, unknown>;
  } catch {
    throw new Error(`${label} must be a JSON object.`);
  }
}

export async function signJwt(
  payload: Record<string, unknown>,
  secret: string,
  options: { expiresInSeconds?: number; nowSeconds?: number } = {},
): Promise<string> {
  if (!secret) throw new Error('JWT signing needs a secret.');
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const body: Record<string, unknown> = { ...payload };
  if (body.iat === undefined) body.iat = now;
  if (options.expiresInSeconds && options.expiresInSeconds > 0 && body.exp === undefined) {
    body.exp = now + options.expiresInSeconds;
  }
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(body));
  const signature = await signHmac(secret, `${encodedHeader}.${encodedPayload}`);
  const token = `${encodedHeader}.${encodedPayload}.${signature}`;
  if (token.length > JWT_TOKEN_LIMIT) throw new Error('JWT token is too large.');
  return token;
}

export interface VerifiedJwt {
  valid: boolean;
  reason?: string;
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  expired?: boolean;
}

export async function verifyJwt(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<VerifiedJwt> {
  const text = String(token ?? '').trim();
  if (!text) throw new Error('JWT verify needs a token.');
  if (!secret) throw new Error('JWT verify needs a secret.');
  if (text.length > JWT_TOKEN_LIMIT) throw new Error('JWT token is too large.');
  const parts = text.split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'Token must have three parts.', header: {}, payload: {} };
  }
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecode(parts[0]));
    payload = JSON.parse(base64UrlDecode(parts[1]));
  } catch {
    return { valid: false, reason: 'Token header or payload is not valid JSON.', header: {}, payload: {} };
  }
  if (header.alg !== 'HS256') {
    return { valid: false, reason: 'Only HS256 tokens are supported.', header, payload };
  }
  const expected = await signHmac(secret, `${parts[0]}.${parts[1]}`);
  if (!timingSafeEqual(expected, parts[2])) {
    return { valid: false, reason: 'Signature does not match.', header, payload };
  }
  if (typeof payload.exp === 'number' && payload.exp <= nowSeconds) {
    return { valid: false, expired: true, reason: 'Token has expired.', header, payload };
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSeconds) {
    return { valid: false, reason: 'Token is not valid yet.', header, payload };
  }
  return { valid: true, header, payload };
}
