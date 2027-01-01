/** gzip text helpers for the Compression node using standard Compression Streams. */

export const GZIP_INPUT_LIMIT = 1024 * 1024;

async function streamBytes(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const source = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  const buffer = await new Response(source).arrayBuffer();
  return new Uint8Array(buffer);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i) & 0xff;
  return bytes;
}

export function supportsGzip(): boolean {
  return typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined' && typeof Blob !== 'undefined' && typeof Response !== 'undefined';
}

export async function gzipText(value: unknown): Promise<string> {
  if (!supportsGzip()) throw new Error('Compression Streams are not available in this environment.');
  const text = String(value ?? '');
  if (text.length > GZIP_INPUT_LIMIT) throw new Error('Compression input is too large (limit 1 MB).');
  const bytes = new TextEncoder().encode(text);
  const compressed = await streamBytes(bytes, new CompressionStream('gzip'));
  return toBase64(compressed);
}

export async function gunzipText(value: unknown): Promise<string> {
  if (!supportsGzip()) throw new Error('Compression Streams are not available in this environment.');
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (text.length > GZIP_INPUT_LIMIT * 2) throw new Error('Compression input is too large.');
  let bytes: Uint8Array;
  try {
    bytes = fromBase64(text);
  } catch {
    throw new Error('Compressed input is not valid Base64.');
  }
  const inflated = await streamBytes(bytes, new DecompressionStream('gzip'));
  if (inflated.length > GZIP_INPUT_LIMIT) throw new Error('Decompressed output is too large (limit 1 MB).');
  return new TextDecoder().decode(inflated);
}
