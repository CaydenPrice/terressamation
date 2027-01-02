/**
 * Browser stand-in for server/outbound-dns.ts. Browsers cannot resolve DNS in
 * page code, so the outbound guard skips the Node DNS check there.
 */

export interface DnsModule {
  lookup?: (host: string, options: { all: true; verbatim: boolean }) => Promise<Array<{ address: string }>>;
}

export async function loadDnsModule(): Promise<DnsModule | null> {
  return null;
}
