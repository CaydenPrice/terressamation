/**
 * Base64 and URL-safe Base64 helpers for the Base64 node.
 * Works on UTF-8 text in browsers and Node without Node-only imports.
 */

export const BASE64_INPUT_LIMIT = 1024 * 1024;

function bytesToBinary(bytes: Uint8Array): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function binaryToBytes(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i) & 0xff;
  return bytes;
}

export function encodeBase64(value: unknown, urlSafe = false): string {
  const text = String(value ?? '');
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const encoded = btoa(binary);
  if (!urlSafe) return encoded;
  return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64(value: unknown, urlSafe = false): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  let normalized = text.replace(/\s+/g, '');
  if (urlSafe || /[-_]/.test(normalized)) {
    normalized = normalized.replace(/-/g, '+').replace(/_/g, '/');
  }
  const pad = normalized.length % 4;
  if (pad === 1) throw new Error('Base64 input has an invalid length.');
  if (pad) normalized += '='.repeat(4 - pad);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) throw new Error('Base64 input has invalid characters.');
  let binary: string;
  try {
    binary = atob(normalized);
  } catch {
    throw new Error('Base64 input is not valid Base64.');
  }
  const bytes = binaryToBytes(binary);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function encodeBase64Json(value: unknown, urlSafe = false): string {
  return encodeBase64(JSON.stringify(value), urlSafe);
}

export function decodeBase64Json(value: unknown, urlSafe = false): unknown {
  const text = decodeBase64(value, urlSafe);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Decoded Base64 text is not valid JSON.');
  }
}
