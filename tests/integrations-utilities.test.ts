import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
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

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[], settings: WorkflowSettings = {}): Workflow {
  return {
    id: 'wf_utilities',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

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

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step as typeof step & { output: { main?: { json: Record<string, any> }[] } };
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

describe('utility integrations', () => {
  it('Bitly shortens links, reads bitlink details, and gets click summaries', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/shorten')) return jsonResponse({ id: 'bit.ly/xyz', link: 'https://bit.ly/xyz' });
      if (call.url.includes('/clicks/summary')) return jsonResponse({ link_clicks: 42, unit: 'day' });
      return jsonResponse({ id: 'bit.ly/xyz', long_url: 'https://example.com/page', title: 'Example' });
    });

    const short = await runIntegrationNode(
      'app.bitly',
      { operation: 'shorten', token: 'bitly-token', longUrl: 'https://example.com/page' },
      fetchImpl,
    );
    expect(short.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api-ssl.bitly.com/v4/shorten');
    expect(calls[0].headers.authorization).toBe('Bearer bitly-token');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ long_url: 'https://example.com/page' });
    expect(stepOutput(short, 'app.bitly').output.main?.[0].json.link).toBe('https://bit.ly/xyz');

    const info = await runIntegrationNode('app.bitly', { operation: 'getBitlink', token: 'bitly-token', bitlink: 'bit.ly/xyz' }, fetchImpl);
    expect(info.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v4/bitlinks/bit.ly%2Fxyz');
    expect(stepOutput(info, 'app.bitly').output.main?.[0].json.long_url).toBe('https://example.com/page');

    const clicks = await runIntegrationNode(
      'app.bitly',
      { operation: 'clicksSummary', token: 'bitly-token', bitlink: 'bit.ly/xyz', unit: 'week', unitReference: '' },
      fetchImpl,
    );
    expect(clicks.status).toBe('success');
    const clickUrl = new URL(calls[2].url);
    expect(clickUrl.pathname).toBe('/v4/bitlinks/bit.ly%2Fxyz/clicks/summary');
    expect(clickUrl.searchParams.get('unit')).toBe('week');
    expect(clickUrl.searchParams.has('unit_reference')).toBe(false);
    expect(stepOutput(clicks, 'app.bitly').output.main?.[0].json.link_clicks).toBe(42);
  });

  it('Rebrandly lists and creates branded links with the apikey header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'GET') return jsonResponse([{ id: 'l1', shortUrl: 'rebrand.ly/a', destination: 'https://example.com' }]);
      return jsonResponse({ id: 'l2', shortUrl: 'rebrand.ly/b', title: 'Sale' });
    });

    const list = await runIntegrationNode('app.rebrandly', { operation: 'listLinks', token: 'rb-key', limit: 5, orderBy: 'clicks' }, fetchImpl);
    expect(list.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url.startsWith('https://api.rebrandly.com/v1/links?')).toBe(true);
    expect(calls[0].headers.apikey).toBe('rb-key');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(new URL(calls[0].url).searchParams.get('limit')).toBe('5');
    expect(new URL(calls[0].url).searchParams.get('orderBy')).toBe('clicks');
    expect(stepOutput(list, 'app.rebrandly').output.main?.map((item) => item.json.shortUrl)).toEqual(['rebrand.ly/a']);

    const created = await runIntegrationNode(
      'app.rebrandly',
      { operation: 'createLink', token: 'rb-key', destination: 'https://example.com/sale', title: 'Sale', slashtag: 'sale' },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[1].method).toBe('POST');
    expect(calls[1].headers.apikey).toBe('rb-key');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ destination: 'https://example.com/sale', title: 'Sale', slashtag: 'sale' });
    expect(stepOutput(created, 'app.rebrandly').output.main?.[0].json.shortUrl).toBe('rebrand.ly/b');
  });

  it('Short.io creates and lists links and domains with a raw Authorization key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/domains')) return jsonResponse([{ id: 1, hostname: 'example.short.gy' }]);
      if (call.method === 'POST') return jsonResponse({ id: 'ln1', shortURL: 'https://example.short.gy/spring' });
      return jsonResponse([{ id: 'ln1', shortURL: 'https://example.short.gy/spring' }]);
    });

    const created = await runIntegrationNode(
      'app.short-io',
      {
        operation: 'createLink',
        token: 'short-key',
        originalUrl: 'https://example.com/spring',
        domain: 'example.short.gy',
        path: 'spring',
        title: 'Spring',
      },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.short.io/links');
    expect(calls[0].headers.authorization).toBe('short-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      originalURL: 'https://example.com/spring',
      domain: 'example.short.gy',
      path: 'spring',
      title: 'Spring',
    });
    expect(stepOutput(created, 'app.short-io').output.main?.[0].json.shortURL).toBe('https://example.short.gy/spring');

    const list = await runIntegrationNode('app.short-io', { operation: 'listLinks', token: 'short-key', limit: 10 }, fetchImpl);
    expect(list.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/links');
    expect(new URL(calls[1].url).searchParams.get('limit')).toBe('10');
    expect(calls[1].headers.authorization).toBe('short-key');
    expect(stepOutput(list, 'app.short-io').output.main?.[0].json.id).toBe('ln1');

    const domains = await runIntegrationNode('app.short-io', { operation: 'listDomains', token: 'short-key' }, fetchImpl);
    expect(domains.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/domains');
    expect(stepOutput(domains, 'app.short-io').output.main?.[0].json.hostname).toBe('example.short.gy');
  });

  it('ipapi.co looks up an IP address and the current computer without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/8.8.8.8/json/')) {
        return jsonResponse({ ip: '8.8.8.8', city: 'Mountain View', country_name: 'United States', org: 'Google LLC' });
      }
      return jsonResponse({ ip: '203.0.113.5', city: 'London', country_name: 'United Kingdom' });
    });

    const lookup = await runIntegrationNode('app.ipapi-co', { operation: 'lookupIp', ip: '8.8.8.8' }, fetchImpl);
    expect(lookup.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('https://ipapi.co/8.8.8.8/json/');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(stepOutput(lookup, 'app.ipapi-co').output.main?.[0].json.city).toBe('Mountain View');

    const me = await runIntegrationNode('app.ipapi-co', { operation: 'lookupMe' }, fetchImpl);
    expect(me.status).toBe('success');
    expect(calls[1].url).toBe('https://ipapi.co/json/');
    expect(stepOutput(me, 'app.ipapi-co').output.main?.[0].json.country_name).toBe('United Kingdom');
  });

  it('TimeAPI.io reads the current time, converts zones, and lists zones', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('AvailableTimeZones')) return jsonResponse(['UTC', 'Europe/London', 'America/New_York']);
      if (call.method === 'POST') {
        return jsonResponse({ fromTimezone: 'Europe/London', toTimezone: 'America/New_York', conversionResult: '2027-01-15T05:00:00' });
      }
      if (call.url.includes('/current/ip')) return jsonResponse({ timeZone: 'America/Los_Angeles', dateTime: '2027-01-15T02:00:00' });
      return jsonResponse({ timeZone: 'America/New_York', dateTime: '2027-01-15T05:00:00', dayOfWeek: 'Friday' });
    });

    const now = await runIntegrationNode('app.timeapi-io', { operation: 'currentTime', timeZone: 'America/New_York' }, fetchImpl);
    expect(now.status).toBe('success');
    expect(new URL(calls[0].url).pathname).toBe('/api/Time/current/zone');
    expect(new URL(calls[0].url).searchParams.get('timeZone')).toBe('America/New_York');
    expect(stepOutput(now, 'app.timeapi-io').output.main?.[0].json.dayOfWeek).toBe('Friday');

    const byIp = await runIntegrationNode('app.timeapi-io', { operation: 'currentByIp', ipAddress: '8.8.8.8' }, fetchImpl);
    expect(byIp.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/api/Time/current/ip');
    expect(new URL(calls[1].url).searchParams.get('ipAddress')).toBe('8.8.8.8');
    expect(stepOutput(byIp, 'app.timeapi-io').output.main?.[0].json.timeZone).toBe('America/Los_Angeles');

    const converted = await runIntegrationNode(
      'app.timeapi-io',
      {
        operation: 'convert',
        fromTimeZone: 'Europe/London',
        dateTime: '2027-01-15 10:00:00',
        toTimeZone: 'America/New_York',
      },
      fetchImpl,
    );
    expect(converted.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].url).toBe('https://timeapi.io/api/Conversion/ConvertTimeZone');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({
      fromTimeZone: 'Europe/London',
      dateTime: '2027-01-15 10:00:00',
      toTimeZone: 'America/New_York',
    });
    expect(stepOutput(converted, 'app.timeapi-io').output.main?.[0].json.conversionResult).toBe('2027-01-15T05:00:00');

    const zones = await runIntegrationNode('app.timeapi-io', { operation: 'availableTimeZones' }, fetchImpl);
    expect(zones.status).toBe('success');
    expect(calls[3].url).toBe('https://timeapi.io/api/TimeZone/AvailableTimeZones');
    expect(stepOutput(zones, 'app.timeapi-io').output.main?.map((item) => item.json.value)).toEqual([
      'UTC',
      'Europe/London',
      'America/New_York',
    ]);
  });

  it('Zippopotam looks up postal codes, city postal codes, and nearby places', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/nearby/')) return jsonResponse({ 'post code': '90210', places: [{ 'place name': 'Beverly Hills' }] });
      if (call.url.endsWith('/us/ma/belmont')) return jsonResponse({ places: [{ 'post code': '02478' }] });
      return jsonResponse({ 'post code': '90210', country: 'United States', places: [{ 'place name': 'Beverly Hills', state: 'California' }] });
    });

    const lookup = await runIntegrationNode('app.zippopotam', { operation: 'lookupPostalCode', country: 'us', postalCode: '90210' }, fetchImpl);
    expect(lookup.status).toBe('success');
    expect(calls[0].url).toBe('https://api.zippopotam.us/us/90210');
    expect(stepOutput(lookup, 'app.zippopotam').output.main?.[0].json.places[0]['place name']).toBe('Beverly Hills');

    const city = await runIntegrationNode(
      'app.zippopotam',
      { operation: 'lookupPlace', country: 'us', state: 'ma', place: 'belmont' },
      fetchImpl,
    );
    expect(city.status).toBe('success');
    expect(calls[1].url).toBe('https://api.zippopotam.us/us/ma/belmont');
    expect(stepOutput(city, 'app.zippopotam').output.main?.[0].json.places[0]['post code']).toBe('02478');

    const nearby = await runIntegrationNode('app.zippopotam', { operation: 'nearby', country: 'us', postalCode: '90210' }, fetchImpl);
    expect(nearby.status).toBe('success');
    expect(calls[2].url).toBe('https://api.zippopotam.us/nearby/us/90210');
    expect(stepOutput(nearby, 'app.zippopotam').output.main?.[0].json.places[0]['place name']).toBe('Beverly Hills');
  });

  it('CloudConvert lists jobs, reads one job, and creates a conversion job', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'GET' && call.url.includes('/jobs?')) return jsonResponse({ data: [{ id: 'job-1', status: 'finished' }] });
      if (call.method === 'GET') return jsonResponse({ data: { id: 'job-1', status: 'finished', tasks: [] } });
      return jsonResponse({ data: { id: 'job-2', status: 'processing', tasks: {} } });
    });

    const list = await runIntegrationNode('app.cloudconvert', { operation: 'listJobs', token: 'cc-key', limit: 5 }, fetchImpl);
    expect(list.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe('https://api.cloudconvert.com/v2/jobs');
    expect(new URL(calls[0].url).searchParams.get('per_page')).toBe('5');
    expect(calls[0].headers.authorization).toBe('Bearer cc-key');
    expect(stepOutput(list, 'app.cloudconvert').output.main?.map((item) => item.json.id)).toEqual(['job-1']);

    const job = await runIntegrationNode('app.cloudconvert', { operation: 'getJob', token: 'cc-key', jobId: 'job-1' }, fetchImpl);
    expect(job.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v2/jobs/job-1');
    expect(stepOutput(job, 'app.cloudconvert').output.main?.[0].json.status).toBe('finished');

    const tasks = {
      'import-file': { operation: 'import/url', url: 'https://example.com/file.docx' },
      'convert-file': { operation: 'convert', input: 'import-file', output_format: 'pdf' },
      'export-file': { operation: 'export/url', input: 'convert-file' },
    };
    const created = await runIntegrationNode(
      'app.cloudconvert',
      { operation: 'createJob', token: 'cc-key', tasks: JSON.stringify(tasks) },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].headers.authorization).toBe('Bearer cc-key');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ tasks });
    expect(stepOutput(created, 'app.cloudconvert').output.main?.[0].json.id).toBe('job-2');
  });

  it('Cloudinary lists resources and tags with Basic auth and reads account usage', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/resources/')) {
        return jsonResponse({
          resources: [{ public_id: 'folder/a', format: 'jpg', width: 800 }],
        });
      }
      return jsonResponse({ plan: 'free', credits: { used: 10, limit: 25 } });
    });

    const base = {
      cloudName: 'demo',
      username: 'key',
      password: 'secret',
    };

    const images = await runIntegrationNode(
      'app.cloudinary',
      { ...base, operation: 'listResources', resourceType: 'image', type: 'upload', maxResults: 2, prefix: 'folder/' },
      fetchImpl,
    );
    expect(images.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    const imageUrl = new URL(calls[0].url);
    expect(imageUrl.origin + imageUrl.pathname).toBe('https://api.cloudinary.com/v1_1/demo/resources/image/upload');
    expect(imageUrl.searchParams.get('max_results')).toBe('2');
    expect(imageUrl.searchParams.get('prefix')).toBe('folder/');
    expect(calls[0].headers.authorization).toBe('Basic a2V5OnNlY3JldA==');
    expect(stepOutput(images, 'app.cloudinary').output.main?.[0].json.public_id).toBe('folder/a');

    const tagged = await runIntegrationNode(
      'app.cloudinary',
      { ...base, operation: 'listByTag', resourceType: 'video', tag: 'promo', maxResults: 5 },
      fetchImpl,
    );
    expect(tagged.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v1_1/demo/resources/video/tags/promo');
    expect(new URL(calls[1].url).searchParams.get('max_results')).toBe('5');
    expect(stepOutput(tagged, 'app.cloudinary').output.main?.[0].json.format).toBe('jpg');

    const usage = await runIntegrationNode('app.cloudinary', { ...base, operation: 'usage' }, fetchImpl);
    expect(usage.status).toBe('success');
    expect(calls[2].url).toBe('https://api.cloudinary.com/v1_1/demo/usage');
    expect(stepOutput(usage, 'app.cloudinary').output.main?.[0].json.credits.used).toBe(10);
  });
});
