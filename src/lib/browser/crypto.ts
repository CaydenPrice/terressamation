/**
 * Small synchronous crypto stand-in for `node:crypto` used by the workflow engine
 * in the browser edition. Supports md5, sha1, sha256, sha512, HMAC, and randomUUID.
 * The server build and tests use Node's native crypto module instead.
 */

type HashBytes = (data: Uint8Array) => Uint8Array;
type Encoding = 'hex' | 'base64';

const encoder = new TextEncoder();

function toBytes(value: string | Uint8Array): Uint8Array {
  return typeof value === 'string' ? encoder.encode(value) : value;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  let length = 0;
  for (const chunk of chunks) length += chunk.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

function encodeDigest(bytes: Uint8Array, encoding: Encoding): string {
  return encoding === 'base64' ? bytesToBase64(bytes) : bytesToHex(bytes);
}

function padBigEndian(msg: Uint8Array, blockSize: number, lengthBytes: number): Uint8Array {
  const total = Math.ceil((msg.length + 1 + lengthBytes) / blockSize) * blockSize;
  const out = new Uint8Array(total);
  out.set(msg);
  out[msg.length] = 0x80;
  const bits = BigInt(msg.length) * 8n;
  for (let i = 0; i < lengthBytes; i += 1) {
    out[total - lengthBytes + i] = Number((bits >> BigInt(8 * (lengthBytes - 1 - i))) & 0xffn);
  }
  return out;
}

/* ---------------------------------- MD5 ---------------------------------- */

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);

function md5Bytes(msg: Uint8Array): Uint8Array {
  const total = Math.ceil((msg.length + 9) / 64) * 64;
  const padded = new Uint8Array(total);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const bits = BigInt(msg.length) * 8n;
  for (let i = 0; i < 8; i += 1) {
    padded[total - 8 + i] = Number((bits >> BigInt(8 * i)) & 0xffn);
  }
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  for (let offset = 0; offset < total; offset += 64) {
    const words = new Uint32Array(16);
    for (let i = 0; i < 16; i += 1) {
      words[i] =
        (padded[offset + 4 * i] |
          (padded[offset + 4 * i + 1] << 8) |
          (padded[offset + 4 * i + 2] << 16) |
          (padded[offset + 4 * i + 3] << 24)) >>>
        0;
    }
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (a + f + MD5_K[i] + words[g]) >>> 0;
      const shift = MD5_SHIFTS[i];
      const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
      const previousD = d;
      d = c;
      c = b;
      b = (b + rotated) >>> 0;
      a = previousD;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16);
  const state = [a0, b0, c0, d0];
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) out[i * 4 + j] = (state[i] >>> (8 * j)) & 0xff;
  }
  return out;
}

/* --------------------------------- SHA-1 --------------------------------- */

function sha1Bytes(msg: Uint8Array): Uint8Array {
  const padded = padBigEndian(msg, 64, 8);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  for (let offset = 0; offset < padded.length; offset += 64) {
    const w = new Uint32Array(80);
    for (let i = 0; i < 16; i += 1) {
      w[i] =
        ((padded[offset + 4 * i] << 24) |
          (padded[offset + 4 * i + 1] << 16) |
          (padded[offset + 4 * i + 2] << 8) |
          padded[offset + 4 * i + 3]) >>>
        0;
    }
    for (let i = 16; i < 80; i += 1) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = ((x << 1) | (x >>> 31)) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i += 1) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const state = [h0, h1, h2, h3, h4];
  for (let i = 0; i < 5; i += 1) {
    out[4 * i] = (state[i] >>> 24) & 0xff;
    out[4 * i + 1] = (state[i] >>> 16) & 0xff;
    out[4 * i + 2] = (state[i] >>> 8) & 0xff;
    out[4 * i + 3] = state[i] & 0xff;
  }
  return out;
}

/* -------------------------------- SHA-256 -------------------------------- */

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const rotr32 = (x: number, n: number): number => ((x >>> n) | (x << (32 - n))) >>> 0;

function sha256Bytes(msg: Uint8Array): Uint8Array {
  const padded = padBigEndian(msg, 64, 8);
  const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let offset = 0; offset < padded.length; offset += 64) {
    const w = new Uint32Array(64);
    for (let i = 0; i < 16; i += 1) {
      w[i] =
        ((padded[offset + 4 * i] << 24) |
          (padded[offset + 4 * i + 1] << 16) |
          (padded[offset + 4 * i + 2] << 8) |
          padded[offset + 4 * i + 3]) >>>
        0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i += 1) {
    out[4 * i] = (hash[i] >>> 24) & 0xff;
    out[4 * i + 1] = (hash[i] >>> 16) & 0xff;
    out[4 * i + 2] = (hash[i] >>> 8) & 0xff;
    out[4 * i + 3] = hash[i] & 0xff;
  }
  return out;
}

/* -------------------------------- SHA-512 -------------------------------- */

const MASK64 = (1n << 64n) - 1n;

function firstPrimes(count: number): bigint[] {
  const primes: bigint[] = [];
  for (let n = 2; primes.length < count; n += 1) {
    let prime = true;
    for (let d = 2; d * d <= n; d += 1) {
      if (n % d === 0) {
        prime = false;
        break;
      }
    }
    if (prime) primes.push(BigInt(n));
  }
  return primes;
}

function integerRoot(value: bigint, degree: number): bigint {
  if (value < 2n) return value;
  const bits = value.toString(2).length;
  let x = 1n << BigInt(Math.ceil(bits / degree));
  for (;;) {
    const y = ((BigInt(degree - 1) * x + value / x ** BigInt(degree - 1)) / BigInt(degree));
    if (y >= x) return x;
    x = y;
  }
}

const SHA512_PRIMES = firstPrimes(80);
// First 64 bits of the fractional parts of the square roots of the first 8 primes.
const SHA512_H = SHA512_PRIMES.slice(0, 8).map((p) => integerRoot(p << 128n, 2) & MASK64);
// First 64 bits of the fractional parts of the cube roots of the first 80 primes.
const SHA512_K = SHA512_PRIMES.map((p) => integerRoot(p << 192n, 3) & MASK64);

const rotr64 = (x: bigint, n: bigint): bigint => ((x >> n) | (x << (64n - n))) & MASK64;

function sha512Bytes(msg: Uint8Array): Uint8Array {
  const padded = padBigEndian(msg, 128, 16);
  const hash = [...SHA512_H];
  for (let offset = 0; offset < padded.length; offset += 128) {
    const w: bigint[] = new Array<bigint>(80);
    for (let i = 0; i < 16; i += 1) {
      let word = 0n;
      for (let j = 0; j < 8; j += 1) word = (word << 8n) | BigInt(padded[offset + 8 * i + j]);
      w[i] = word;
    }
    for (let i = 16; i < 80; i += 1) {
      const s0 = rotr64(w[i - 15], 1n) ^ rotr64(w[i - 15], 8n) ^ (w[i - 15] >> 7n);
      const s1 = rotr64(w[i - 2], 19n) ^ rotr64(w[i - 2], 61n) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 80; i += 1) {
      const S1 = rotr64(e, 14n) ^ rotr64(e, 18n) ^ rotr64(e, 41n);
      const ch = (e & f) ^ (~e & MASK64 & g);
      const temp1 = (h + S1 + ch + SHA512_K[i] + w[i]) & MASK64;
      const S0 = rotr64(a, 28n) ^ rotr64(a, 34n) ^ rotr64(a, 39n);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) & MASK64;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) & MASK64;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & MASK64;
    }
    hash[0] = (hash[0] + a) & MASK64;
    hash[1] = (hash[1] + b) & MASK64;
    hash[2] = (hash[2] + c) & MASK64;
    hash[3] = (hash[3] + d) & MASK64;
    hash[4] = (hash[4] + e) & MASK64;
    hash[5] = (hash[5] + f) & MASK64;
    hash[6] = (hash[6] + g) & MASK64;
    hash[7] = (hash[7] + h) & MASK64;
  }
  const out = new Uint8Array(64);
  for (let i = 0; i < 8; i += 1) {
    for (let j = 0; j < 8; j += 1) {
      out[8 * i + j] = Number((hash[i] >> BigInt(8 * (7 - j))) & 0xffn);
    }
  }
  return out;
}

/* ------------------------------ Public API -------------------------------- */

interface Algorithm {
  fn: HashBytes;
  blockSize: number;
}

function algorithmFor(name: string): Algorithm {
  switch (name.toLowerCase().replace(/[-_]/g, '')) {
    case 'md5':
      return { fn: md5Bytes, blockSize: 64 };
    case 'sha1':
      return { fn: sha1Bytes, blockSize: 64 };
    case 'sha256':
      return { fn: sha256Bytes, blockSize: 64 };
    case 'sha512':
      return { fn: sha512Bytes, blockSize: 128 };
    default:
      throw new Error(`Unsupported hash algorithm in the browser edition: ${name}`);
  }
}

export function createHash(algorithm: string) {
  const { fn } = algorithmFor(algorithm);
  const chunks: Uint8Array[] = [];
  return {
    update(data: string | Uint8Array) {
      chunks.push(toBytes(data));
      return this;
    },
    digest(encoding: string = 'hex'): string {
      return encodeDigest(fn(concat(chunks)), encoding === 'base64' ? 'base64' : 'hex');
    },
  };
}

export function createHmac(algorithm: string, key: string | Uint8Array) {
  const { fn, blockSize } = algorithmFor(algorithm);
  let keyBytes = toBytes(key);
  if (keyBytes.length > blockSize) keyBytes = fn(keyBytes);
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(keyBytes);
  const innerPad = new Uint8Array(blockSize);
  const outerPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    innerPad[i] = paddedKey[i] ^ 0x36;
    outerPad[i] = paddedKey[i] ^ 0x5c;
  }
  const chunks: Uint8Array[] = [];
  return {
    update(data: string | Uint8Array) {
      chunks.push(toBytes(data));
      return this;
    },
    digest(encoding: string = 'hex'): string {
      const inner = fn(concat([innerPad, ...chunks]));
      const outer = fn(concat([outerPad, inner]));
      return encodeDigest(outer, encoding === 'base64' ? 'base64' : 'hex');
    },
  };
}

export function randomUUID(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
