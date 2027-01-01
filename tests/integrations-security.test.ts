import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { INTEGRATIONS } from '../shared/integrations/index';
import { runWorkflow } from '../server/engine';

let sequence = 0;

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function captureFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const raw = init.headers as Record<string, string>;
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = value;
    }
    const call: CapturedCall = {
      url: String(input),
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_security',
    name: 'Security integration test',
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

async function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow([trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string) {
  const step = execution.steps.find((entry) => entry.nodeType === type);
  if (!step) throw new Error(`Missing step for ${type}`);
  return step;
}

describe('security integration catalog', () => {
  it('ships all 8 security services with unique ids', () => {
    const ids = ['virustotal', 'abuseipdb', 'shodan', 'haveibeenpwned', 'urlscan', 'greynoise', 'nvd', 'alienvault-otx'];
    for (const id of ids) {
      expect(INTEGRATIONS.some((entry) => entry.id === id), id).toBe(true);
      expect(getNodeType(`app.${id}`), id).toBeDefined();
    }
    const allIds = INTEGRATIONS.map((entry) => entry.id);
    expect(new Set(allIds).size).toBe(allIds.length);
  });
});

describe('executeIntegration: security services', () => {
  it('calls VirusTotal with the x-apikey header and reads each report', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ data: { id: 'abc', attributes: { last_analysis_stats: { malicious: 1 } } } }),
    );
    const hash = await runIntegrationNode(
      'app.virustotal',
      { operation: 'getFileReport', token: 'vt-key', hash: '44d88612fea8a8f36de82e1278abb02f' },
      fetchImpl,
    );
    expect(hash.status).toBe('success');
    expect(calls[0].url).toBe('https://www.virustotal.com/api/v3/files/44d88612fea8a8f36de82e1278abb02f');
    expect(calls[0].headers['x-apikey']).toBe('vt-key');
    const reportJson = stepOutput(hash, 'app.virustotal').output.main[0].json as { data: { attributes: unknown } };
    expect(reportJson.data.attributes).toBeDefined();

    const url = await runIntegrationNode(
      'app.virustotal',
      { operation: 'getUrlReport', token: 'vt-key', urlId: 'aHR0cHM6Ly9leGFtcGxlLmNvbQ' },
      fetchImpl,
    );
    expect(url.status).toBe('success');
    expect(calls[1].url).toBe('https://www.virustotal.com/api/v3/urls/aHR0cHM6Ly9leGFtcGxlLmNvbQ');

    const domain = await runIntegrationNode(
      'app.virustotal',
      { operation: 'getDomainReport', token: 'vt-key', domain: 'example.com' },
      fetchImpl,
    );
    expect(domain.status).toBe('success');
    expect(calls[2].url).toBe('https://www.virustotal.com/api/v3/domains/example.com');
  });

  it('checks and reports IPs with AbuseIPDB using the Key header', async () => {
    const { calls, fetchImpl } = captureFetch((call) =>
      call.method === 'POST'
        ? jsonResponse({ data: { ipAddress: '118.25.6.39' } })
        : jsonResponse({ data: { ipAddress: '118.25.6.39', abuseConfidenceScore: 42 } }),
    );
    const check = await runIntegrationNode(
      'app.abuseipdb',
      { operation: 'checkIp', token: 'abuse-key', ipAddress: '118.25.6.39', maxAgeInDays: 30 },
      fetchImpl,
    );
    expect(check.status).toBe('success');
    const checkUrl = new URL(calls[0].url);
    expect(checkUrl.origin + checkUrl.pathname).toBe('https://api.abuseipdb.com/api/v2/check');
    expect(checkUrl.searchParams.get('ipAddress')).toBe('118.25.6.39');
    expect(checkUrl.searchParams.get('maxAgeInDays')).toBe('30');
    expect(calls[0].headers.key).toBe('abuse-key');
    const checkJson = stepOutput(check, 'app.abuseipdb').output.main[0].json as {
      data: { abuseConfidenceScore: number };
    };
    expect(checkJson.data.abuseConfidenceScore).toBe(42);

    const blacklist = await runIntegrationNode(
      'app.abuseipdb',
      { operation: 'listBlacklist', token: 'abuse-key', confidenceMinimum: 90, limit: 5 },
      fetchImpl,
    );
    expect(blacklist.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('confidenceMinimum')).toBe('90');

    const report = await runIntegrationNode(
      'app.abuseipdb',
      {
        operation: 'reportIp',
        token: 'abuse-key',
        ipAddress: '118.25.6.39',
        categories: '18,22',
        comment: 'Repeated login failures',
      },
      fetchImpl,
    );
    expect(report.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].url).toBe('https://api.abuseipdb.com/api/v2/report');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({
      ip: '118.25.6.39',
      categories: '18,22',
      comment: 'Repeated login failures',
    });
  });

  it('passes the Shodan key in the query string for host info, search, and DNS', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/shodan/host/search')) return jsonResponse({ matches: [{ ip_str: '1.2.3.4' }] });
      if (call.url.includes('/dns/resolve')) return jsonResponse({ 'example.com': '93.184.216.34' });
      return jsonResponse({ ip_str: '8.8.8.8', ports: [53] });
    });
    const host = await runIntegrationNode('app.shodan', { operation: 'hostInfo', token: 'shodan-key', ip: '8.8.8.8' }, fetchImpl);
    expect(host.status).toBe('success');
    expect(new URL(calls[0].url).searchParams.get('key')).toBe('shodan-key');
    expect(new URL(calls[0].url).pathname).toBe('/shodan/host/8.8.8.8');
    expect(stepOutput(host, 'app.shodan').output.main[0].json.ports).toEqual([53]);

    const search = await runIntegrationNode(
      'app.shodan',
      { operation: 'searchHosts', token: 'shodan-key', query: 'apache' },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('query')).toBe('apache');
    expect(stepOutput(search, 'app.shodan').output.main[0].json.ip_str).toBe('1.2.3.4');

    const dns = await runIntegrationNode(
      'app.shodan',
      { operation: 'dnsResolve', token: 'shodan-key', hostnames: 'example.com' },
      fetchImpl,
    );
    expect(dns.status).toBe('success');
    expect(new URL(calls[2].url).searchParams.get('hostnames')).toBe('example.com');
  });

  it('uses the HIBP key header, User-Agent, and paths for breaches', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/breachedaccount/')) return jsonResponse([{ Name: 'Adobe' }]);
      if (call.url.includes('/dataclasses')) return jsonResponse(['Email addresses']);
      return jsonResponse([{ Name: 'Adobe', Domain: 'adobe.com' }]);
    });
    const account = await runIntegrationNode(
      'app.haveibeenpwned',
      { operation: 'breachedAccount', token: 'hibp-key', account: 'ada@example.com', truncateResponse: true },
      fetchImpl,
    );
    expect(account.status).toBe('success');
    const accountUrl = new URL(calls[0].url);
    expect(accountUrl.pathname).toBe('/api/v3/breachedaccount/ada%40example.com');
    expect(accountUrl.searchParams.get('truncateResponse')).toBe('true');
    expect(calls[0].headers['hibp-api-key']).toBe('hibp-key');
    expect(calls[0].headers['user-agent']).toBe('Terressamation');

    const breaches = await runIntegrationNode(
      'app.haveibeenpwned',
      { operation: 'allBreaches', token: 'hibp-key', domain: 'adobe.com' },
      fetchImpl,
    );
    expect(breaches.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('domain')).toBe('adobe.com');

    const classes = await runIntegrationNode('app.haveibeenpwned', { operation: 'dataClasses', token: 'hibp-key' }, fetchImpl);
    expect(classes.status).toBe('success');
    expect(calls[2].url).toBe('https://haveibeenpwned.com/api/v3/dataclasses');
    const classesJson = stepOutput(classes, 'app.haveibeenpwned').output.main[0].json as { data: string[] };
    expect(classesJson.data).toEqual(['Email addresses']);
  });

  it('searches, reads, and submits urlscan.io scans with the API-Key header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ message: 'Submission successful', uuid: 'scan-1' });
      if (call.url.includes('/result/')) return jsonResponse({ task: { url: 'https://example.com' } });
      return jsonResponse({ results: [{ task: { url: 'https://example.com' }, page: { domain: 'example.com' } }] });
    });
    const search = await runIntegrationNode(
      'app.urlscan',
      { operation: 'search', token: 'urlscan-key', query: 'domain:example.com' },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://urlscan.io/api/v1/search/');
    expect(searchUrl.searchParams.get('q')).toBe('domain:example.com');
    expect(calls[0].headers['api-key']).toBe('urlscan-key');
    const searchJson = stepOutput(search, 'app.urlscan').output.main[0].json as { page: { domain: string } };
    expect(searchJson.page.domain).toBe('example.com');

    const result = await runIntegrationNode('app.urlscan', { operation: 'result', token: 'urlscan-key', scanId: 'scan-1' }, fetchImpl);
    expect(result.status).toBe('success');
    expect(calls[1].url).toBe('https://urlscan.io/api/v1/result/scan-1/');

    const submit = await runIntegrationNode(
      'app.urlscan',
      { operation: 'submitScan', token: 'urlscan-key', url: 'https://example.com', visibility: 'unlisted' },
      fetchImpl,
    );
    expect(submit.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].url).toBe('https://urlscan.io/api/v1/scan/');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ url: 'https://example.com', visibility: 'unlisted' });
    expect(stepOutput(submit, 'app.urlscan').output.main[0].json.uuid).toBe('scan-1');
  });

  it('looks up GreyNoise IP and community reports with the key header', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ ip: '8.8.8.8', noise: false, riot: true }));
    const lookup = await runIntegrationNode(
      'app.greynoise',
      { operation: 'lookupIp', token: 'gn-key', ip: '8.8.8.8', quick: true },
      fetchImpl,
    );
    expect(lookup.status).toBe('success');
    const lookupUrl = new URL(calls[0].url);
    expect(lookupUrl.origin + lookupUrl.pathname).toBe('https://api.greynoise.io/v3/ip/8.8.8.8');
    expect(lookupUrl.searchParams.get('quick')).toBe('true');
    expect(calls[0].headers.key).toBe('gn-key');
    expect((stepOutput(lookup, 'app.greynoise').output.main[0].json as { riot: boolean }).riot).toBe(true);

    const community = await runIntegrationNode(
      'app.greynoise',
      { operation: 'communityLookup', token: 'gn-key', ip: '8.8.8.8' },
      fetchImpl,
    );
    expect(community.status).toBe('success');
    expect(calls[1].url).toBe('https://api.greynoise.io/v3/community/8.8.8.8');
  });

  it('queries NVD CVEs, CVE history, and CPE products without auth', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ vulnerabilities: [{ cve: { id: 'CVE-2024-3400' } }], cveChanges: [{ change: {} }], products: [{ cpe: {} }] }),
    );
    const cves = await runIntegrationNode(
      'app.nvd',
      { operation: 'cveSearch', cveId: 'CVE-2024-3400', keyword: 'log4j', resultsPerPage: 5 },
      fetchImpl,
    );
    expect(cves.status).toBe('success');
    const cvesUrl = new URL(calls[0].url);
    expect(cvesUrl.origin + cvesUrl.pathname).toBe('https://services.nvd.nist.gov/rest/json/cves/2.0');
    expect(cvesUrl.searchParams.get('cveId')).toBe('CVE-2024-3400');
    expect(cvesUrl.searchParams.get('resultsPerPage')).toBe('5');
    expect((stepOutput(cves, 'app.nvd').output.main[0].json as { cve: { id: string } }).cve.id).toBe('CVE-2024-3400');

    const history = await runIntegrationNode(
      'app.nvd',
      { operation: 'cveHistory', changeStartDate: '2026-01-01T00:00:00.000', changeEndDate: '2026-01-02T00:00:00.000' },
      fetchImpl,
    );
    expect(history.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/rest/json/cvehistory/2.0');
    expect(new URL(calls[1].url).searchParams.get('changeEndDate')).toBe('2026-01-02T00:00:00.000');

    const cpes = await runIntegrationNode(
      'app.nvd',
      { operation: 'cpeSearch', cpeMatchString: 'cpe:2.3:a:apache:log4j', resultsPerPage: 3 },
      fetchImpl,
    );
    expect(cpes.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/rest/json/cpes/2.0');
    expect(new URL(calls[2].url).searchParams.get('cpeMatchString')).toBe('cpe:2.3:a:apache:log4j');
  });

  it('reads AlienVault OTX pulses and indicators with the X-OTX-API-KEY header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/indicators')) return jsonResponse({ results: [{ indicator: '1.2.3.4', type: 'IPv4' }] });
      if (call.url.includes('/pulses/subscribed')) return jsonResponse({ results: [{ id: 'pulse-1', name: 'Test pulse' }] });
      return jsonResponse({ id: 'pulse-1', name: 'Test pulse' });
    });
    const pulses = await runIntegrationNode(
      'app.alienvault-otx',
      { operation: 'subscribedPulses', token: 'otx-key', limit: 5, page: 2 },
      fetchImpl,
    );
    expect(pulses.status).toBe('success');
    const pulsesUrl = new URL(calls[0].url);
    expect(pulsesUrl.origin + pulsesUrl.pathname).toBe('https://otx.alienvault.com/api/v1/pulses/subscribed');
    expect(pulsesUrl.searchParams.get('limit')).toBe('5');
    expect(pulsesUrl.searchParams.get('page')).toBe('2');
    expect(calls[0].headers['x-otx-api-key']).toBe('otx-key');
    expect((stepOutput(pulses, 'app.alienvault-otx').output.main[0].json as { name: string }).name).toBe('Test pulse');

    const pulse = await runIntegrationNode(
      'app.alienvault-otx',
      { operation: 'getPulse', token: 'otx-key', pulseId: 'pulse-1' },
      fetchImpl,
    );
    expect(pulse.status).toBe('success');
    expect(calls[1].url).toBe('https://otx.alienvault.com/api/v1/pulses/pulse-1');

    const indicators = await runIntegrationNode(
      'app.alienvault-otx',
      { operation: 'pulseIndicators', token: 'otx-key', pulseId: 'pulse-1', limit: 10, page: 1 },
      fetchImpl,
    );
    expect(indicators.status).toBe('success');
    expect(calls[2].url).toContain('/api/v1/pulses/pulse-1/indicators');
    expect((stepOutput(indicators, 'app.alienvault-otx').output.main[0].json as { indicator: string }).indicator).toBe(
      '1.2.3.4',
    );
  });
});
