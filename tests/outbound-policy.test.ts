import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OUTBOUND_ALLOW_ENV,
  OUTBOUND_DENY_ENV,
  assertOutboundUrl,
  checkOutboundHost,
  checkResolvedAddresses,
  hostMatchesRule,
  parseHostRules,
  resolveOutboundHostPolicy,
} from '../shared/outbound-url';
import { fetchOutboundText, OutboundError } from '../server/outbound';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function mockDnsLookup(lookup: (host: string) => Promise<{ address: string; family: number }[]>) {
  const original = process.getBuiltinModule.bind(process);
  vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
    if (id === 'node:dns/promises') return { lookup: vi.fn(lookup) };
    return original(id as never);
  }) as typeof process.getBuiltinModule);
}

describe('outbound host rule parsing', () => {
  it('parses exact hosts, wildcard subdomains, commas, arrays, case, and trailing dots', () => {
    const parsed = parseHostRules('API.Example.com, *.Example.org,example.net. , ,');
    expect(parsed.invalid).toEqual([]);
    expect(parsed.rules).toEqual([
      { kind: 'exact', hostname: 'api.example.com', raw: 'API.Example.com' },
      { kind: 'wildcard', hostname: 'example.org', raw: '*.Example.org' },
      { kind: 'exact', hostname: 'example.net', raw: 'example.net.' },
    ]);

    const fromArray = parseHostRules(['one.example.test, two.example.test', '*.three.example.test']);
    expect(fromArray.rules.map((rule) => `${rule.kind}:${rule.hostname}`)).toEqual([
      'exact:one.example.test',
      'exact:two.example.test',
      'wildcard:three.example.test',
    ]);
  });

  it('deduplicates rules and accepts IP literals', () => {
    const parsed = parseHostRules('api.example.test, API.EXAMPLE.TEST, 93.184.216.34, [2606:4700:4700:0:0:0:0:1111]');
    expect(parsed.invalid).toEqual([]);
    expect(parsed.rules.map((rule) => rule.hostname)).toEqual([
      'api.example.test',
      '93.184.216.34',
      '2606:4700:4700::1111',
    ]);
  });

  it('rejects invalid entries without throwing', () => {
    const parsed = parseHostRules(
      '*, foo*, *., http://api.example.test, api.example.test/path, api.example.test:8443, bad host, a..b, -bad.example.test, *.127.0.0.1, good.example.test',
    );
    expect(parsed.rules).toEqual([{ kind: 'exact', hostname: 'good.example.test', raw: 'good.example.test' }]);
    expect(parsed.invalid).toEqual([
      '*',
      'foo*',
      '*.',
      'http://api.example.test',
      'api.example.test/path',
      'api.example.test:8443',
      'bad host',
      'a..b',
      '-bad.example.test',
      '*.127.0.0.1',
    ]);
  });

  it('matches wildcards to subdomains only, not the apex or suffix lookalikes', () => {
    const rules = parseHostRules('*.example.test, exact.test').rules;
    const wildcard = rules.find((rule) => rule.kind === 'wildcard')!;
    const exact = rules.find((rule) => rule.kind === 'exact')!;
    expect(hostMatchesRule('a.example.test', wildcard)).toBe(true);
    expect(hostMatchesRule('a.b.example.test', wildcard)).toBe(true);
    expect(hostMatchesRule('A.EXAMPLE.TEST.', wildcard)).toBe(true);
    expect(hostMatchesRule('example.test', wildcard)).toBe(false);
    expect(hostMatchesRule('notexample.test', wildcard)).toBe(false);
    expect(hostMatchesRule('evil-example.test', wildcard)).toBe(false);
    expect(hostMatchesRule('exact.test', exact)).toBe(true);
    expect(hostMatchesRule('sub.exact.test', exact)).toBe(false);
    expect(hostMatchesRule('notexact.test', exact)).toBe(false);
  });
});

describe('outbound host allow and deny lists', () => {
  it('restricts requests to allowed hosts, including wildcard subdomains', () => {
    const options = { allowHosts: 'api.example.test, *.trusted.test' };
    expect(assertOutboundUrl('https://api.example.test/v1').hostname).toBe('api.example.test');
    expect(assertOutboundUrl('https://API.EXAMPLE.TEST:8443/v1').hostname).toBe('api.example.test');
    expect(assertOutboundUrl('https://api.example.test./v1').hostname).toBe('api.example.test.');
    expect(assertOutboundUrl('https://a.trusted.test/path').hostname).toBe('a.trusted.test');
    expect(assertOutboundUrl('https://a.b.trusted.test/path').hostname).toBe('a.b.trusted.test');

    expect(() => assertOutboundUrl('https://trusted.test/', options)).toThrow(
      'Blocked outbound request: host "trusted.test" is not on the outbound allow list.',
    );
    expect(() => assertOutboundUrl('https://evil.test/', options)).toThrow(
      'Blocked outbound request: host "evil.test" is not on the outbound allow list.',
    );
    expect(() => assertOutboundUrl('https://nottrusted.test/', options)).toThrow(/not on the outbound allow list/);
    expect(() => assertOutboundUrl('https://evil-api.example.test/', { allowHosts: 'api.example.test' })).toThrow(
      /not on the outbound allow list/,
    );
  });

  it('applies deny rules first and lets deny win over allow', () => {
    expect(() => assertOutboundUrl('https://admin.example.test/', { denyHosts: 'admin.example.test' })).toThrow(
      'Blocked outbound request: host "admin.example.test" is on the outbound deny list.',
    );
    expect(() => assertOutboundUrl('https://x.blocked.test/', { denyHosts: '*.blocked.test' })).toThrow(
      /on the outbound deny list/,
    );
    expect(assertOutboundUrl('https://blocked.test/', { denyHosts: '*.blocked.test' }).hostname).toBe('blocked.test');
    expect(() =>
      assertOutboundUrl('https://api.example.test/', {
        allowHosts: '*.example.test',
        denyHosts: 'api.example.test',
      }),
    ).toThrow(/on the outbound deny list/);
    expect(() =>
      assertOutboundUrl('https://api.example.test/', {
        allowHosts: 'api.example.test',
        denyHosts: '*.example.test',
      }),
    ).toThrow(/on the outbound deny list/);
    expect(assertOutboundUrl('https://api.example.test/', { denyHosts: 'other.test' }).hostname).toBe(
      'api.example.test',
    );
  });

  it('fails closed when an allow list has no valid rules and ignores invalid entries beside valid ones', () => {
    expect(() => assertOutboundUrl('https://api.example.test/', { allowHosts: '' })).not.toThrow();
    expect(() => assertOutboundUrl('https://api.example.test/', { allowHosts: '   ' })).not.toThrow();
    expect(() => assertOutboundUrl('https://api.example.test/', { allowHosts: ' , , ' })).toThrow(
      /outbound allow list has no valid host rules/,
    );
    expect(() => assertOutboundUrl('https://api.example.test/', { allowHosts: 'http://bad.test, bad host' })).toThrow(
      'Blocked outbound request: the outbound allow list has no valid host rules.',
    );
    expect(() => assertOutboundUrl('https://api.example.test/', { allowHosts: '*,' })).toThrow(
      /outbound allow list has no valid host rules/,
    );
    expect(assertOutboundUrl('https://api.example.test/', { allowHosts: 'bad host, api.example.test' }).hostname).toBe(
      'api.example.test',
    );
    expect(() => assertOutboundUrl('https://other.test/', { denyHosts: 'bad host, *' })).not.toThrow();
  });

  it('never lets host lists bypass metadata, private-network, or DNS address checks', () => {
    expect(() =>
      assertOutboundUrl('http://169.254.169.254/latest/meta-data/', {
        allowHosts: '169.254.169.254',
        allowPrivateNetwork: true,
      }),
    ).toThrow(/never allowed/);
    expect(() =>
      assertOutboundUrl('http://[fe80::1]/', { allowHosts: '[fe80::1]', allowPrivateNetwork: true }),
    ).toThrow(/never allowed/);
    expect(() => assertOutboundUrl('http://127.0.0.1:11434/', { allowHosts: '127.0.0.1' })).toThrow(
      /private or local address/,
    );
    expect(
      assertOutboundUrl('http://127.0.0.1:11434/', {
        allowHosts: '127.0.0.1',
        allowPrivateNetwork: true,
      }).hostname,
    ).toBe('127.0.0.1');
    expect(() =>
      assertOutboundUrl('http://localhost:8080/', { allowHosts: 'localhost', allowPrivateNetwork: true }).hostname,
    ).not.toThrow();
    expect(() => assertOutboundUrl('http://10.0.0.5/', { denyHosts: '10.0.0.5', allowPrivateNetwork: true })).toThrow(
      /on the outbound deny list/,
    );

    // Resolved addresses are checked for address class only; domain allow rules still match the requested host.
    expect(() => checkResolvedAddresses(['93.184.216.34'], { allowHosts: 'api.example.test' })).not.toThrow();
    expect(() => checkResolvedAddresses(['127.0.0.1'], { allowHosts: 'api.example.test' })).toThrow(
      /private or local address/,
    );
  });

  it('supports exact IP literal rules and checkOutboundHost policy checks', () => {
    expect(assertOutboundUrl('https://93.184.216.34/', { allowHosts: '93.184.216.34' }).hostname).toBe(
      '93.184.216.34',
    );
    expect(assertOutboundUrl('https://[2606:4700:4700::1111]/', { allowHosts: '2606:4700:4700::1111' }).hostname).toContain(
      '2606:4700:4700::1111',
    );
    expect(() => checkOutboundHost('blocked.example.test', { denyHosts: '*.example.test' })).toThrow(
      /on the outbound deny list/,
    );
    expect(() => checkOutboundHost('api.example.test', { allowHosts: 'api.example.test' })).not.toThrow();
  });
});

describe('outbound host policy environment variables', () => {
  it('reads allow and deny lists from environment variables when no explicit options are given', () => {
    vi.stubEnv(OUTBOUND_ALLOW_ENV, 'api.example.test, *.trusted.test');
    vi.stubEnv(OUTBOUND_DENY_ENV, 'admin.trusted.test');
    const policy = resolveOutboundHostPolicy();
    expect(policy.allowConfigured).toBe(true);
    expect(policy.denyConfigured).toBe(true);
    expect(policy.allow.map((rule) => rule.hostname)).toEqual(['api.example.test', 'trusted.test']);
    expect(policy.deny.map((rule) => rule.hostname)).toEqual(['admin.trusted.test']);

    expect(assertOutboundUrl('https://api.example.test/').hostname).toBe('api.example.test');
    expect(assertOutboundUrl('https://app.trusted.test/').hostname).toBe('app.trusted.test');
    expect(() => assertOutboundUrl('https://other.test/')).toThrow(/not on the outbound allow list/);
    expect(() => assertOutboundUrl('https://admin.trusted.test/')).toThrow(/on the outbound deny list/);
  });

  it('treats missing, empty, or whitespace environment values as no restriction', () => {
    expect(resolveOutboundHostPolicy().allowConfigured).toBe(false);
    vi.stubEnv(OUTBOUND_ALLOW_ENV, '   ');
    vi.stubEnv(OUTBOUND_DENY_ENV, '');
    const policy = resolveOutboundHostPolicy();
    expect(policy.allowConfigured).toBe(false);
    expect(policy.denyConfigured).toBe(false);
    expect(assertOutboundUrl('https://anything.example.test/').hostname).toBe('anything.example.test');
  });

  it('fails closed for an invalid-only environment allow list and lets explicit options override env', () => {
    vi.stubEnv(OUTBOUND_ALLOW_ENV, 'not a host, http://bad.test');
    expect(() => assertOutboundUrl('https://api.example.test/')).toThrow(
      /outbound allow list has no valid host rules/,
    );

    expect(assertOutboundUrl('https://other.test/', { allowHosts: 'other.test' }).hostname).toBe('other.test');
    expect(() => assertOutboundUrl('https://api.example.test/', { allowHosts: 'other.test' })).toThrow(
      /not on the outbound allow list/,
    );

    vi.stubEnv(OUTBOUND_ALLOW_ENV, 'api.example.test');
    expect(assertOutboundUrl('https://anything.test/', { allowHosts: '' }).hostname).toBe('anything.test');
  });
});

describe('fetchOutboundText host policy', () => {
  it('blocks disallowed hosts before fetching and allows listed hosts', async () => {
    const fetchImpl = vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch;
    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://blocked.example.test/data',
        {},
        { timeoutMs: 1000, allowHosts: 'api.example.test', requireDnsValidation: false },
      ),
    ).rejects.toMatchObject({
      kind: 'blocked',
      message: 'Blocked outbound request: host "blocked.example.test" is not on the outbound allow list.',
    });
    expect(fetchImpl).not.toHaveBeenCalled();

    const allowed = await fetchOutboundText(
      fetchImpl,
      'https://api.example.test/data',
      {},
      { timeoutMs: 1000, allowHosts: 'api.example.test', requireDnsValidation: false },
    );
    expect(allowed.text).toBe('ok');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('applies environment deny rules to fetchOutboundText before fetching', async () => {
    vi.stubEnv(OUTBOUND_DENY_ENV, '*.blocked.test');
    const fetchImpl = vi.fn(async () => new Response('must not be reached')) as unknown as typeof fetch;
    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://secret.blocked.test/',
        {},
        { timeoutMs: 1000, requireDnsValidation: false },
      ),
    ).rejects.toMatchObject({
      kind: 'blocked',
      message: 'Blocked outbound request: host "secret.blocked.test" is on the outbound deny list.',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('re-checks allow and deny lists for every redirect target', async () => {
    const calls: string[] = [];
    const redirectingFetch = (async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith('https://a.example.test/')) {
        return new Response(null, { status: 302, headers: { location: 'https://evil.test/next' } });
      }
      return new Response('arrived', { status: 200 });
    }) as typeof fetch;

    await expect(
      fetchOutboundText(
        redirectingFetch,
        'https://a.example.test/start',
        {},
        { timeoutMs: 1000, allowHosts: '*.example.test', requireDnsValidation: false },
      ),
    ).rejects.toMatchObject({
      kind: 'blocked',
      message: 'Blocked outbound request: host "evil.test" is not on the outbound allow list.',
    });
    expect(calls).toEqual(['https://a.example.test/start']);

    const goodCalls: string[] = [];
    const goodFetch = (async (input: unknown) => {
      const url = String(input);
      goodCalls.push(url);
      if (url.startsWith('https://a.example.test/')) {
        return new Response(null, { status: 302, headers: { location: 'https://b.example.test/next' } });
      }
      return new Response('arrived', { status: 200 });
    }) as typeof fetch;
    const ok = await fetchOutboundText(
      goodFetch,
      'https://a.example.test/start',
      {},
      { timeoutMs: 1000, allowHosts: '*.example.test', requireDnsValidation: false },
    );
    expect(ok.text).toBe('arrived');
    expect(goodCalls).toEqual(['https://a.example.test/start', 'https://b.example.test/next']);

    const deniedCalls: string[] = [];
    const deniedFetch = (async (input: unknown) => {
      const url = String(input);
      deniedCalls.push(url);
      if (url.startsWith('https://a.example.test/')) {
        return new Response(null, { status: 302, headers: { location: 'https://b.example.test/next' } });
      }
      return new Response('arrived', { status: 200 });
    }) as typeof fetch;
    await expect(
      fetchOutboundText(
        deniedFetch,
        'https://a.example.test/start',
        {},
        { timeoutMs: 1000, denyHosts: 'b.example.test', requireDnsValidation: false },
      ),
    ).rejects.toBeInstanceOf(OutboundError);
    expect(deniedCalls).toEqual(['https://a.example.test/start']);
  });

  it('still blocks private DNS answers even when the hostname is allowlisted', async () => {
    mockDnsLookup(async () => [{ address: '127.0.0.1', family: 4 }]);
    const fetchImpl = vi.fn(async () => new Response('should not run')) as unknown as typeof fetch;

    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://local-alias.example.test/',
        {},
        { timeoutMs: 1000, allowHosts: '*.example.test', requireDnsValidation: true },
      ),
    ).rejects.toMatchObject({
      kind: 'blocked',
      message: /private or local address/,
    });
    expect(fetchImpl).not.toHaveBeenCalled();

    const allowed = await fetchOutboundText(
      fetchImpl,
      'https://local-alias.example.test/',
      {},
      {
        timeoutMs: 1000,
        allowHosts: '*.example.test',
        allowPrivateNetwork: true,
        requireDnsValidation: true,
      },
    );
    expect(allowed.text).toBe('should not run');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
