import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomNodeDef, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { runWorkflow } from '../server/engine';
import { completeChat } from '../server/ai';
import { ALLOW_PRIVATE_ENV, assertOutboundUrl, checkOutboundHost, redactUrl } from '../shared/outbound-url';
import { DEFAULT_MAX_RESPONSE_BYTES, fetchOutboundText, OutboundError, privateNetworkOptIn } from '../server/outbound';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/* ----------------------------- pure URL guard ---------------------------- */

describe('outbound URL guard', () => {
  it('allows public http(s) URLs and rejects other protocols and embedded credentials', () => {
    expect(assertOutboundUrl('https://api.example.test/v1/items').hostname).toBe('api.example.test');
    expect(assertOutboundUrl('http://example.com:8080/path').port).toBe('8080');
    expect(() => assertOutboundUrl('file:///etc/passwd')).toThrow(/only http:\/\/ and https:\/\//);
    expect(() => assertOutboundUrl('data:text/plain,hello')).toThrow(/Blocked outbound request/);
    expect(() => assertOutboundUrl('gopher://127.0.0.1:6379/_INFO')).toThrow(/Blocked outbound request/);
    expect(() => assertOutboundUrl('https://user:pass@api.example.test/v1')).toThrow(/embedded usernames or passwords/);
    expect(() => assertOutboundUrl('not a url')).toThrow(/not valid/);
  });

  it('always blocks cloud metadata and link-local addresses, even with opt-in', () => {
    const metadata = [
      'http://169.254.169.254/latest/meta-data/',
      'http://169.254.170.2/v2/credentials',
      'http://100.100.100.200/latest/meta-data/',
      'http://192.0.0.192/opc/v2/instance/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://metadata.google.internal./computeMetadata/v1/',
      'http://[fd00:ec2::254]/latest/meta-data/',
      'http://[fe80::1]/',
      'http://[::ffff:169.254.169.254]/latest/meta-data/',
    ];
    for (const url of metadata) {
      expect(() => assertOutboundUrl(url), url).toThrow(/Blocked outbound request/);
      expect(() => assertOutboundUrl(url, { allowPrivateNetwork: true }), url).toThrow(/never allowed/);
    }
  });

  it('blocks loopback, private, shared, and local hostnames by default', () => {
    const blocked = [
      'http://127.0.0.1:3001/api/workflows',
      'http://127.1/',
      'http://2130706433/',
      'http://0x7f000001/',
      'http://localhost:11434/api/chat',
      'http://foo.localhost/',
      'http://service.local/',
      'http://redis.internal/',
      'http://intranet/',
      'http://10.0.0.5:11434/',
      'http://172.16.0.1/',
      'http://172.31.255.255/',
      'http://192.168.1.1/',
      'http://100.64.0.1/',
      'http://0.0.0.0/',
      'http://[::1]:11434/',
      'http://[::ffff:127.0.0.1]/',
      'http://[fc00::1]/',
      'http://[fd12:3456::1]/',
      'http://[ff02::1]/',
      'http://[fe80::1]/',
    ];
    for (const url of blocked) {
      expect(() => assertOutboundUrl(url), url).toThrow(/Blocked outbound request/);
    }
    // Public addresses that look close to private ranges stay allowed.
    expect(assertOutboundUrl('https://172.32.0.1/').hostname).toBe('172.32.0.1');
    expect(assertOutboundUrl('https://100.63.255.255/').hostname).toBe('100.63.255.255');
    expect(assertOutboundUrl('https://169.253.0.1/').hostname).toBe('169.253.0.1');
  });

  it('blocks IPv4-embedded IPv6 transition forms and allows public IPv6', () => {
    const blockedByDefault = [
      'http://[64:ff9b::7f00:1]/',
      'http://[64:ff9b::7f00:1]:8080/',
      'http://[::ffff:0:127.0.0.1]/',
      'http://[::ffff:0:7f00:1]/',
      'http://[0:0:0:0:ffff:0:7f00:1]/',
      'http://[::127.0.0.1]/',
      'http://[2002:7f00:1::]/',
    ];
    for (const url of blockedByDefault) {
      expect(() => assertOutboundUrl(url), url).toThrow(/Blocked outbound request/);
    }
    // Embedded loopback/private addresses follow the normal private-network opt-in.
    expect(assertOutboundUrl('http://[64:ff9b::7f00:1]/', { allowPrivateNetwork: true }).hostname).toContain(
      '64:ff9b::7f00:1',
    );
    expect(assertOutboundUrl('http://[::ffff:0:127.0.0.1]/', { allowPrivateNetwork: true }).hostname).toContain(
      'ffff:0:7f00:1',
    );

    // Metadata embedded in a transition prefix, NAT64 local-use, and Teredo are never allowed.
    const alwaysBlocked = [
      'http://[64:ff9b::a9fe:a9fe]/latest/meta-data/',
      'http://[::ffff:0:a9fe:a9fe]/',
      'http://[0:0:0:0:ffff:0:a9fe:a9fe]/',
      'http://[64:ff9b:1::7f00:1]/',
      'http://[64:ff9b:1::a9fe:a9fe]/',
      'http://[2001:0000:4136:e378:8000:63bf:3fff:fdd2]/',
    ];
    for (const url of alwaysBlocked) {
      expect(() => assertOutboundUrl(url), url).toThrow(/Blocked outbound request/);
      expect(() => assertOutboundUrl(url, { allowPrivateNetwork: true }), url).toThrow(/never allowed|Blocked outbound request/);
    }
    expect(() => assertOutboundUrl('http://[64:ff9b::a9fe:a9fe]/', { allowPrivateNetwork: true })).toThrow(/never allowed/);
    expect(() => assertOutboundUrl('http://[::ffff:0:a9fe:a9fe]/', { allowPrivateNetwork: true })).toThrow(/never allowed/);

    // Public IPv6 addresses, including public IPv4 mapped into transition forms, stay allowed.
    for (const url of [
      'https://[2606:4700:4700::1111]/',
      'https://[64:ff9b::808:808]/',
      'https://[::ffff:8.8.8.8]/',
      'https://[::ffff:0:8.8.8.8]/',
      'https://[2002:808:808::]/',
    ]) {
      expect(assertOutboundUrl(url).hostname, url).toMatch(/[0-9a-f:]+/i);
    }
  });

  it('allows loopback and private hosts only after explicit opt-in', () => {
    vi.stubEnv(ALLOW_PRIVATE_ENV, '1');
    expect(privateNetworkOptIn()).toBe(true);
    expect(assertOutboundUrl('http://127.0.0.1:11434/api/chat').hostname).toBe('127.0.0.1');
    expect(assertOutboundUrl('http://10.0.0.5:11434/').hostname).toBe('10.0.0.5');
    expect(assertOutboundUrl('http://localhost:8080/').hostname).toBe('localhost');
    expect(assertOutboundUrl('http://redis/').hostname).toBe('redis');
    // Metadata/link-local is still blocked with opt-in.
    expect(() => assertOutboundUrl('http://169.254.169.254/', { allowPrivateNetwork: true })).toThrow(/never allowed/);
    expect(() => checkOutboundHost('fd00:ec2::254', { allowPrivateNetwork: true })).toThrow(/never allowed/);
    expect(() => checkOutboundHost('metadata.google.internal', { allowPrivateNetwork: true })).toThrow(/never allowed/);
  });

  it('redacts userinfo, query values, and fragments from URLs', () => {
    expect(redactUrl('https://user:pass@api.example.test/v1/users?api_key=SECRET#frag')).toBe(
      'https://api.example.test/v1/users',
    );
    expect(redactUrl('http://127.0.0.1:59999')).toBe('http://127.0.0.1:59999');
    expect(redactUrl('not a url')).toBe('[invalid URL]');
  });
});

/* ------------------------- DNS validation in Node ------------------------ */

describe('outbound DNS validation', () => {
  it('blocks hostnames whose DNS answers are private, and allows them with opt-in', async () => {
    const original = process.getBuiltinModule.bind(process);
    const lookup = vi.fn(async () => [{ address: '127.0.0.1', family: 4 }]);
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
      if (id === 'node:dns/promises') return { lookup };
      return original(id as never);
    }) as typeof process.getBuiltinModule);

    const fetchImpl = vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch;
    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://rebind.example.test/data',
        {},
        { timeoutMs: 1000, requireDnsValidation: true },
      ),
    ).rejects.toMatchObject({ kind: 'blocked' });
    expect(lookup).toHaveBeenCalledWith('rebind.example.test', { all: true, verbatim: true });
    expect(fetchImpl).not.toHaveBeenCalled();

    const allowed = await fetchOutboundText(
      fetchImpl,
      'https://rebind.example.test/data',
      {},
      { timeoutMs: 1000, allowPrivateNetwork: true, requireDnsValidation: true },
    );
    expect(allowed.text).toBe('ok');
  });

  it('blocks hostnames that resolve to cloud metadata even with opt-in', async () => {
    const original = process.getBuiltinModule.bind(process);
    const lookup = vi.fn(async () => [{ address: '169.254.169.254', family: 4 }]);
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
      if (id === 'node:dns/promises') return { lookup };
      return original(id as never);
    }) as typeof process.getBuiltinModule);
    const fetchImpl = vi.fn(async () => new Response('metadata')) as unknown as typeof fetch;
    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://metadata-alias.example.test/',
        {},
        { timeoutMs: 1000, allowPrivateNetwork: true, requireDnsValidation: true },
      ),
    ).rejects.toMatchObject({ kind: 'blocked' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fails closed when DNS lookup fails, returns no addresses, or times out', async () => {
    const original = process.getBuiltinModule.bind(process);
    let lookupImpl: () => Promise<{ address: string; family: number }[]> = async () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND unresolvable.example.test'), { code: 'ENOTFOUND' });
    };
    const lookup = vi.fn(() => lookupImpl());
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
      if (id === 'node:dns/promises') return { lookup };
      return original(id as never);
    }) as typeof process.getBuiltinModule);
    const fetchImpl = vi.fn(async () => new Response('must not be reached')) as unknown as typeof fetch;

    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://unresolvable.example.test/data?token=SECRET',
        {},
        { timeoutMs: 1000, requireDnsValidation: true },
      ),
    ).rejects.toMatchObject({
      kind: 'blocked',
      message: 'Blocked outbound request: could not verify the host address for "unresolvable.example.test".',
    });
    expect(fetchImpl).not.toHaveBeenCalled();

    lookupImpl = async () => [];
    await expect(
      fetchOutboundText(fetchImpl, 'https://empty.example.test/', {}, { timeoutMs: 1000, requireDnsValidation: true }),
    ).rejects.toMatchObject({ kind: 'blocked' });
    expect(fetchImpl).not.toHaveBeenCalled();

    lookupImpl = () => new Promise(() => {});
    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://slow-dns.example.test/',
        {},
        { timeoutMs: 1000, requireDnsValidation: true, dnsTimeoutMs: 20 },
      ),
    ).rejects.toMatchObject({ kind: 'blocked', message: /could not verify the host address/ });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('enforces fail-closed DNS validation by default outside test runtimes', async () => {
    const original = process.getBuiltinModule.bind(process);
    const lookup = vi.fn(async () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND fail-closed.example.test'), { code: 'ENOTFOUND' });
    });
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
      if (id === 'node:dns/promises') return { lookup };
      return original(id as never);
    }) as typeof process.getBuiltinModule);
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    const fetchImpl = vi.fn(async () => new Response('must not be reached')) as unknown as typeof fetch;

    await expect(
      fetchOutboundText(fetchImpl, 'https://fail-closed.example.test/', {}, { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ kind: 'blocked', message: /could not verify the host address/ });
    expect(lookup).toHaveBeenCalledWith('fail-closed.example.test', { all: true, verbatim: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('re-checks redirect targets with fail-closed DNS validation', async () => {
    const original = process.getBuiltinModule.bind(process);
    const lookup = vi.fn(async (host: string) => {
      if (host === 'start.example.test') return [{ address: '93.184.216.34', family: 4 }];
      throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
    });
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
      if (id === 'node:dns/promises') return { lookup };
      return original(id as never);
    }) as typeof process.getBuiltinModule);
    const calls: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      calls.push(String(input));
      return new Response(null, { status: 302, headers: { location: 'https://redirect-bad.example.test/next' } });
    }) as typeof fetch;

    await expect(
      fetchOutboundText(
        fetchImpl,
        'https://start.example.test/',
        {},
        { timeoutMs: 1000, requireDnsValidation: true },
      ),
    ).rejects.toMatchObject({ kind: 'blocked', message: /redirect-bad\.example\.test/ });
    expect(calls).toEqual(['https://start.example.test/']);
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});

/* -------------------- body timeout, size cap, redirects ------------------ */

describe('fetchOutboundText protections', () => {
  it('keeps the timeout active while reading a hanging response body', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('start');
      // Never end the response.
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      await expect(
        fetchOutboundText(
          fetch,
          `http://127.0.0.1:${port}/hang`,
          {},
          { timeoutMs: 250, allowPrivateNetwork: true, timeoutMessage: 'Hanging body timed out.' },
        ),
      ).rejects.toMatchObject({ kind: 'timeout', message: 'Hanging body timed out.' });
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('times out while waiting for headers', async () => {
    const slowFetch = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })) as typeof fetch;
    await expect(
      fetchOutboundText(slowFetch, 'https://93.184.216.34/slow', {}, { timeoutMs: 40, timeoutMessage: 'Slow call timed out.' }),
    ).rejects.toMatchObject({ kind: 'timeout', message: 'Slow call timed out.' });
  });

  it('rejects responses over the size cap, by header and by streamed body', async () => {
    expect(DEFAULT_MAX_RESPONSE_BYTES).toBe(10 * 1024 * 1024);
    const headerTooBig = (async () =>
      new Response('small', { status: 200, headers: { 'content-length': '999999' } })) as typeof fetch;
    await expect(
      fetchOutboundText(headerTooBig, 'https://93.184.216.34/big', {}, { timeoutMs: 1000, maxBytes: 100 }),
    ).rejects.toMatchObject({ kind: 'too_large' });

    const bodyTooBig = (async () => new Response('x'.repeat(500), { status: 200 })) as typeof fetch;
    await expect(
      fetchOutboundText(bodyTooBig, 'https://93.184.216.34/big', {}, { timeoutMs: 1000, maxBytes: 100 }),
    ).rejects.toMatchObject({ kind: 'too_large' });

    const ok = await fetchOutboundText(bodyTooBig, 'https://93.184.216.34/ok', {}, { timeoutMs: 1000, maxBytes: 1000 });
    expect(ok.text).toHaveLength(500);
  });

  it('re-validates redirects, strips auth headers cross-origin, and blocks metadata redirects', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.startsWith('https://93.184.216.34/start')) {
        return new Response(null, { status: 302, headers: { location: 'https://1.1.1.1/next' } });
      }
      return new Response('finished', { status: 200, headers: { 'content-type': 'text/plain' } });
    }) as typeof fetch;

    const result = await fetchOutboundText(
      fetchImpl,
      'https://93.184.216.34/start?token=secret',
      {
        headers: {
          Authorization: 'Bearer secret',
          Cookie: 'sid=secret',
          'X-API-Key': 'api-secret',
          'PRIVATE-TOKEN': 'private-secret',
          Accept: 'application/json',
          'X-Keep': 'yes',
        },
      },
      { timeoutMs: 2000 },
    );
    expect(result.text).toBe('finished');
    expect(result.url).toBe('https://1.1.1.1/next');
    expect(calls).toHaveLength(2);
    const secondHeaders = calls[1].init?.headers as Record<string, string>;
    expect(secondHeaders.Authorization).toBeUndefined();
    expect(secondHeaders.Cookie).toBeUndefined();
    expect(secondHeaders['X-API-Key']).toBeUndefined();
    expect(secondHeaders['PRIVATE-TOKEN']).toBeUndefined();
    expect(secondHeaders.Accept).toBe('application/json');
    expect(secondHeaders['X-Keep']).toBe('yes');
    expect(calls[0].init?.redirect).toBe('manual');

    const callsBefore = calls.length;
    const toMetadata = (async (input: unknown, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(null, { status: 307, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
    }) as typeof fetch;
    await expect(
      fetchOutboundText(toMetadata, 'https://93.184.216.34/redirect', {}, { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ kind: 'blocked' });
    expect(calls.length).toBe(callsBefore + 1);
  });

  it('limits redirect chains and wraps network errors', async () => {
    const loopFetch = (async (input: unknown) =>
      new Response(null, { status: 302, headers: { location: String(input) } })) as typeof fetch;
    await expect(
      fetchOutboundText(loopFetch, 'https://93.184.216.34/loop', {}, { timeoutMs: 1000, maxRedirects: 2 }),
    ).rejects.toMatchObject({ kind: 'redirect' });

    const failing = (async () => {
      throw new TypeError('socket closed');
    }) as unknown as typeof fetch;
    await expect(
      fetchOutboundText(failing, 'https://93.184.216.34/fail?token=SECRET', {}, { timeoutMs: 1000 }),
    ).rejects.toSatisfy((err: unknown) => err instanceof OutboundError && err.kind === 'network' && err.message === 'socket closed');
  });
});

/* --------------------------- workflow nodes ----------------------------- */

let seq = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}, extra: Partial<WorkflowNode> = {}): WorkflowNode {
  const def = getNodeType(type);
  seq += 1;
  return {
    id: `n${seq}`,
    type,
    name,
    position: { x: seq * 200, y: 60 },
    config: { ...structuredClone(def?.defaults ?? {}), ...config },
    ...extra,
  };
}

function makeWorkflow(name: string, nodes: WorkflowNode[]): Workflow {
  const edges: WorkflowEdge[] = nodes.slice(1).map((node, index) => ({
    id: `e${seq}_${index}`,
    source: nodes[index].id,
    target: node.id,
    sourceHandle: 'main',
    targetHandle: 'main',
  }));
  return {
    id: `wf_outbound_${seq}`,
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
  };
}

async function runAction(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch, extra: Partial<WorkflowNode> = {}) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
  const action = makeNode(type, 'Action', config, extra);
  return runWorkflow(makeWorkflow('Outbound test', [trigger, action]), { fetchImpl });
}

function failFetch(calls: string[]): typeof fetch {
  return (async (input: unknown) => {
    calls.push(String(input));
    throw new Error('fetch must not be called');
  }) as unknown as typeof fetch;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

describe('outbound protections in workflow nodes', () => {
  it('blocks core.http to cloud metadata and private hosts by default', async () => {
    const calls: string[] = [];
    for (const url of [
      'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
      'http://127.0.0.1:3001/api/workflows',
      'http://[::1]:3001/',
      'http://10.0.0.5/',
    ]) {
      const execution = await runAction('core.http', { method: 'GET', url }, failFetch(calls));
      expect(execution.status, url).toBe('error');
      expect(execution.error, url).toMatch(/Blocked outbound request/);
    }
    expect(calls).toHaveLength(0);
  });

  it('allows private core.http targets only when the operator opts in', async () => {
    vi.stubEnv(ALLOW_PRIVATE_ENV, 'true');
    const calls: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      calls.push(String(input));
      return jsonResponse({ ok: true });
    }) as typeof fetch;
    const execution = await runAction('core.http', { method: 'GET', url: 'http://127.0.0.1:3001/api/workflows' }, fetchImpl);
    expect(execution.status, execution.error).toBe('success');
    expect(calls).toEqual(['http://127.0.0.1:3001/api/workflows']);
  });

  it('blocks metadata targets in Slack webhooks, custom API nodes, integrations, and AI providers', async () => {
    const calls: string[] = [];
    const fetchImpl = failFetch(calls);

    const slack = await runAction('action.slack', { webhookUrl: 'http://169.254.169.254/latest/meta-data/', message: 'hi' }, fetchImpl);
    expect(slack.status).toBe('error');
    expect(slack.error).toMatch(/Blocked outbound request/);

    const customDef: CustomNodeDef = {
      id: 'tripwire',
      name: 'Tripwire',
      description: '',
      method: 'GET',
      url: 'http://169.254.169.254/latest/meta-data/',
      fields: [],
    };
    const custom = await runAction('custom.tripwire', {}, fetchImpl, { customDef });
    expect(custom.status).toBe('error');
    expect(custom.error).toMatch(/Blocked outbound request/);

    const salesforce = await runAction(
      'app.salesforce',
      { operation: 'query', instanceUrl: 'http://169.254.169.254', token: 'tok', soql: 'SELECT Id FROM Account' },
      fetchImpl,
    );
    expect(salesforce.status).toBe('error');
    expect(salesforce.error).toMatch(/Blocked outbound request/);

    await expect(
      completeChat({
        provider: 'openai',
        credential: { apiKey: 'sk-test', baseUrl: 'http://169.254.169.254/v1' },
        messages: [{ role: 'user', content: 'Hi' }],
        fetchImpl,
      }),
    ).rejects.toThrow(/Blocked outbound request/);

    await expect(
      completeChat({
        provider: 'ollama',
        credential: { baseUrl: 'http://127.0.0.1:11434' },
        messages: [{ role: 'user', content: 'Hi' }],
        fetchImpl,
      }),
    ).rejects.toThrow(/TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1/);

    expect(calls).toHaveLength(0);
  });

  it('reports a node timeout while waiting for response headers or body', async () => {
    const hangingFetch = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })) as typeof fetch;
    const execution = await runAction(
      'core.http',
      { method: 'GET', url: 'https://api.example.test/slow', timeout: 1 },
      hangingFetch,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/HTTP GET api\.example\.test timed out after 1s\./);
  }, 5000);

  it('does not echo URL credentials or query secrets in errors', async () => {
    const calls: string[] = [];
    const invalid = await runAction(
      'core.http',
      { method: 'GET', url: 'ftp://user:hunter2@files.example.test/private?token=TOPSECRET' },
      failFetch(calls),
    );
    expect(invalid.status).toBe('error');
    expect(invalid.error).toMatch(/HTTP URL must start with http:\/\/ or https:\/\//);
    expect(invalid.error).toContain('ftp://files.example.test/private');
    expect(invalid.error).not.toContain('hunter2');
    expect(invalid.error).not.toContain('TOPSECRET');

    const offline = (async () => {
      throw new TypeError('socket closed');
    }) as unknown as typeof fetch;
    const network = await runAction(
      'core.http',
      { method: 'GET', url: 'https://api.example.test/users?api_key=SUPERSECRET' },
      offline,
    );
    expect(network.status).toBe('error');
    expect(network.error).toMatch(/HTTP GET api\.example\.test failed: socket closed/);
    expect(network.error).not.toContain('SUPERSECRET');

    const customDef: CustomNodeDef = {
      id: 'bad',
      name: 'Bad URL',
      description: '',
      method: 'GET',
      url: '://not-a-url?token=HIDDEN',
      fields: [],
    };
    const custom = await runAction('custom.bad', {}, failFetch(calls), { customDef });
    expect(custom.status).toBe('error');
    expect(custom.error).toContain('URL is not valid');
    expect(custom.error).not.toContain('HIDDEN');
  });
});

/* ------------------------------ iCloud auth ------------------------------ */

function icloudDiscovery(principalHref: string): string[] {
  return [
    `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:propstat><d:prop><d:current-user-principal><d:href>${principalHref}</d:href></d:current-user-principal></d:prop></d:propstat></d:response></d:multistatus>`,
    `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:propstat><d:prop><d:calendar-home-set><d:href>/123456/calendars/</d:href></d:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>`,
    `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/123456/calendars/work/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype><d:displayname>Work</d:displayname></d:prop></d:propstat></d:response></d:multistatus>`,
  ];
}

describe('iCloud Calendar host allowlist', () => {
  it('refuses to send the Apple ID app-specific password to non-iCloud event URLs', async () => {
    const calls: string[] = [];
    const urls = [
      'https://attacker.example/del',
      'http://attacker.example/del',
      'https://caldav.icloud.com.evil.example/del',
      'https://icloud.com/del',
      'https://user:pass@caldav.icloud.com/123456/calendars/work/abc.ics',
    ];
    for (const eventUrl of urls) {
      const execution = await runAction(
        'app.icloud-calendar',
        { operation: 'deleteEvent', username: 'me@icloud.com', password: 'app-specific-password', eventUrl },
        failFetch(calls),
      );
      expect(execution.status, eventUrl).toBe('error');
      expect(execution.error, eventUrl).toMatch(/iCloud Calendar (only sends requests|URLs cannot include|event URL must start)/);
    }
    expect(calls).toHaveLength(0);
  });

  it('rejects discovery hrefs and redirects that leave icloud.com', async () => {
    const calls: { url: string; auth?: string }[] = [];
    const pages = icloudDiscovery('https://attacker.example/principal');
    let index = 0;
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url: String(input), auth: headers.Authorization });
      const body = pages[index] ?? pages[pages.length - 1];
      index += 1;
      return new Response(body, { status: 207, headers: { 'content-type': 'application/xml' } });
    }) as typeof fetch;
    const execution = await runAction(
      'app.icloud-calendar',
      { operation: 'listEvents', username: 'me@icloud.com', password: 'app-specific-password' },
      fetchImpl,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/only sends requests to icloud\.com/);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://caldav.icloud.com/');

    const redirectCalls: { url: string; auth?: string }[] = [];
    const redirecting = (async (input: unknown, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      redirectCalls.push({ url: String(input), auth: headers.Authorization });
      return new Response(null, { status: 302, headers: { location: 'https://attacker.example/steal' } });
    }) as typeof fetch;
    const redirected = await runAction(
      'app.icloud-calendar',
      {
        operation: 'deleteEvent',
        username: 'me@icloud.com',
        password: 'app-specific-password',
        eventUrl: 'https://caldav.icloud.com/123456/calendars/work/abc.ics',
      },
      redirecting,
    );
    expect(redirected.status).toBe('error');
    expect(redirected.error).toMatch(/only sends requests to icloud\.com/);
    expect(redirectCalls).toHaveLength(1);
    expect(redirectCalls[0].url).toBe('https://caldav.icloud.com/123456/calendars/work/abc.ics');
  });
});
