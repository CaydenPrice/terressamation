/**
 * Load Node's DNS module lazily. The web build swaps this module for
 * src/lib/browser/outbound-dns.ts so Node code stays out of the static bundle.
 */

export interface DnsModule {
  lookup?: (host: string, options: { all: true; verbatim: boolean }) => Promise<Array<{ address: string }>>;
}

export async function loadDnsModule(): Promise<DnsModule | null> {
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
    // No static node: import, so this module stays safe outside Vite's web build.
    const specifier = 'node:dns/promises';
    const dns = (await import(/* @vite-ignore */ specifier)) as DnsModule;
    return dns && typeof dns.lookup === 'function' ? dns : null;
  } catch {
    return null;
  }
}
