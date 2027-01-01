/**
 * Pure, browser-safe outbound URL checks shared by the workflow engine and the
 * server/browser HTTP clients. No Node built-ins are imported here.
 */

export interface OutboundUrlOptions {
  /** Allow loopback and private network targets (never metadata/link-local). */
  allowPrivateNetwork?: boolean;
}

export const ALLOW_PRIVATE_ENV = 'TERRESSAMATION_ALLOW_PRIVATE_NETWORK';

type AddressClass = 'metadata' | 'blocked' | 'private' | 'public';

const METADATA_HOSTNAMES = [
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
  'metadata.oraclecloud.com',
  'instance-data',
  'instance-data.ec2.internal',
];

const TRUTHY = new Set(['1', 'true', 'yes', 'on']);

/** True when the operator opted in to private/loopback network targets. */
export function privateNetworkOptIn(): boolean {
  try {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const raw = proc?.env?.[ALLOW_PRIVATE_ENV];
    if (typeof raw === 'string' && TRUTHY.has(raw.trim().toLowerCase())) return true;
  } catch {
    // Ignore environments without process.
  }
  try {
    const viteEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    const raw = viteEnv?.VITE_TERRESSAMATION_ALLOW_PRIVATE_NETWORK;
    if (typeof raw === 'string' && TRUTHY.has(raw.trim().toLowerCase())) return true;
  } catch {
    // Ignore environments without import.meta.env.
  }
  const flag = (globalThis as { __TERRESSAMATION_ALLOW_PRIVATE_NETWORK__?: unknown }).__TERRESSAMATION_ALLOW_PRIVATE_NETWORK__;
  return flag === true || (typeof flag === 'string' && TRUTHY.has(flag.trim().toLowerCase()));
}

function parseIPv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    out.push(value);
  }
  return out;
}

function parseIPv6(input: string): number[] | null {
  let host = input.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  const zone = host.indexOf('%');
  if (zone !== -1) host = host.slice(0, zone);
  if (!host.includes(':')) return null;

  const lastColon = host.lastIndexOf(':');
  const lastPart = host.slice(lastColon + 1);
  if (lastPart.includes('.')) {
    const v4 = parseIPv4(lastPart);
    if (!v4) return null;
    const high = ((v4[0] << 8) | v4[1]).toString(16);
    const low = ((v4[2] << 8) | v4[3]).toString(16);
    host = `${host.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = host.split('::');
  if (halves.length > 2) return null;
  const parseGroups = (text: string): number[] | null => {
    if (!text) return [];
    const groups: number[] = [];
    for (const group of text.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      groups.push(parseInt(group, 16));
    }
    return groups;
  };
  const left = parseGroups(halves[0]);
  const right = halves.length === 2 ? parseGroups(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

function classifyIPv4(octets: number[]): AddressClass {
  const [a, b, c, d] = octets;
  // Cloud metadata endpoints. Always blocked, even with the private opt-in.
  if (a === 169 && b === 254) return 'metadata';
  if (a === 100 && b === 100 && c === 100 && d === 200) return 'metadata';
  if (a === 192 && b === 0 && c === 0 && d === 192) return 'metadata';
  // Loopback, private, shared, documentation, multicast and reserved ranges.
  if (a === 127 || a === 0 || a === 10) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 192 && b === 168) return 'private';
  if (a === 100 && b >= 64 && b <= 127) return 'private';
  if (a === 192 && b === 0 && c === 0) return 'private';
  if (a === 192 && b === 0 && c === 2) return 'private';
  if (a === 198 && (b === 18 || b === 19)) return 'private';
  if (a === 198 && b === 51 && c === 100) return 'private';
  if (a === 203 && b === 0 && c === 113) return 'private';
  if (a >= 224) return 'private';
  return 'public';
}

function classifyIPv6(groups: number[]): AddressClass {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  const embeddedIPv4 = (): number[] => [(g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff];
  const zeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (zeroPrefix && (g5 === 0xffff || g5 === 0)) {
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d) forms.
    return classifyIPv4(embeddedIPv4());
  }
  // IPv4-translated form (::ffff:0:0:0/96): 80 zero bits, ffff, 16 zero bits, then IPv4.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    return classifyIPv4(embeddedIPv4());
  }
  // NAT64 well-known prefix (64:ff9b::/96) embeds an IPv4 address in the last 32 bits.
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return classifyIPv4(embeddedIPv4());
  }
  // NAT64 local-use prefix (64:ff9b:1::/48) is reserved for local networks. Block it
  // entirely so an embedded metadata address cannot hide behind the private opt-in.
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) {
    return 'blocked';
  }
  // Teredo (2001:0000::/32) is a transition tunnel that can carry private or
  // metadata addresses in obfuscated form. Block it entirely.
  if (g0 === 0x2001 && g1 === 0x0000) {
    return 'blocked';
  }
  // AWS IPv6 metadata endpoint (also inside fc00::/7, check first).
  if (g0 === 0xfd00 && g1 === 0x0ec2 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 0x0254) {
    return 'metadata';
  }
  if ((g0 & 0xffc0) === 0xfe80) return 'metadata'; // fe80::/10 link-local: always blocked
  if ((g0 & 0xffc0) === 0xfec0) return 'private'; // fec0::/10 deprecated site-local
  if ((g0 & 0xfe00) === 0xfc00) return 'private'; // fc00::/7 unique local
  if ((g0 & 0xff00) === 0xff00) return 'private'; // ff00::/8 multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return 'private'; // documentation
  if (g0 === 0x2002) {
    // 6to4 embeds an IPv4 address in groups 1 and 2.
    const v4 = [(g1 >> 8) & 0xff, g1 & 0xff, (g2 >> 8) & 0xff, g2 & 0xff];
    return classifyIPv4(v4);
  }
  return 'public';
}

function isMetadataHostname(host: string): boolean {
  return METADATA_HOSTNAMES.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

function isPrivateHostname(host: string): boolean {
  if (host === 'localhost' || host === 'localhost.localdomain' || host === 'ip6-localhost' || host === 'ip6-loopback') {
    return true;
  }
  if (host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host.endsWith('.home.arpa') || host.endsWith('.lan') || host.endsWith('.localdomain')) return true;
  // Single-label names such as "redis" or "intranet" resolve through local search domains.
  if (!host.includes('.') && !host.includes(':')) return true;
  return false;
}

function privateBlockedError(host: string): Error {
  return new Error(
    `Blocked outbound request: private or local address "${host}" is not allowed. Set ${ALLOW_PRIVATE_ENV}=1 to allow local network services such as Ollama.`,
  );
}

function applyAddressClass(kind: AddressClass, host: string, options: OutboundUrlOptions): void {
  if (kind === 'metadata') {
    throw new Error(`Blocked outbound request: cloud metadata or link-local address "${host}" is never allowed.`);
  }
  if (kind === 'blocked') {
    throw new Error(
      `Blocked outbound request: address "${host}" is in a blocked transition or reserved range and is never allowed.`,
    );
  }
  if (kind === 'private' && !options.allowPrivateNetwork) {
    throw privateBlockedError(host);
  }
}

/** Validate a hostname or IP literal against the outbound policy. */
export function checkOutboundHost(rawHostname: string, options: OutboundUrlOptions = {}): void {
  const effective: OutboundUrlOptions = {
    allowPrivateNetwork: options.allowPrivateNetwork ?? privateNetworkOptIn(),
  };
  let host = rawHostname.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  host = host.replace(/\.+$/, '');
  if (!host) throw new Error('Blocked outbound request: the URL has no host name.');

  if (isMetadataHostname(host)) {
    throw new Error(`Blocked outbound request: cloud metadata host "${host}" is never allowed.`);
  }

  const v4 = parseIPv4(host);
  if (v4) {
    applyAddressClass(classifyIPv4(v4), host, effective);
    return;
  }
  const v6 = parseIPv6(host);
  if (v6) {
    applyAddressClass(classifyIPv6(v6), host, effective);
    return;
  }
  if (isPrivateHostname(host) && !effective.allowPrivateNetwork) {
    throw privateBlockedError(host);
  }
}

/** Validate a list of DNS-resolved addresses; any blocked address rejects the host. */
export function checkResolvedAddresses(addresses: string[], options: OutboundUrlOptions = {}): void {
  for (const address of addresses) {
    checkOutboundHost(address, options);
  }
}

/** True when the hostname is an IPv4/IPv6 literal rather than a DNS name. */
export function isIpLiteral(hostname: string): boolean {
  let host = hostname.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (host.includes('%')) host = host.slice(0, host.indexOf('%'));
  return Boolean(parseIPv4(host) || parseIPv6(host));
}

/** Validate a full URL before any outbound network call. */
export function assertOutboundUrl(input: string | URL, options: OutboundUrlOptions = {}): URL {
  let url: URL;
  try {
    url = input instanceof URL ? new URL(input.toString()) : new URL(input);
  } catch {
    throw new Error('Blocked outbound request: the URL is not valid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Blocked outbound request: only http:// and https:// URLs are allowed.');
  }
  if (url.username || url.password) {
    throw new Error('Blocked outbound request: URLs with embedded usernames or passwords are not allowed.');
  }
  checkOutboundHost(url.hostname, options);
  return url;
}

/** Remove userinfo, query values, and fragments from a URL for safe error text. */
export function redactUrl(input: string | URL): string {
  try {
    const url = input instanceof URL ? new URL(input.toString()) : new URL(input);
    const path = url.pathname === '/' ? '' : url.pathname;
    return `${url.protocol}//${url.host}${path}`;
  } catch {
    return '[invalid URL]';
  }
}
