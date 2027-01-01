import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { DEVOPS_INTEGRATIONS } from '../shared/integrations/devops';
import type { IntegrationOperation } from '../shared/integrations/base';
import { runWorkflow } from '../server/engine';

let sequence = 0;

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
    id: 'wf_devops_integration',
    name: 'DevOps integration test',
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
      for (const [key, value] of Object.entries(init.headers as Record<string, string>)) {
        headers[key.toLowerCase()] = value;
      }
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? 'OK' : 'Created',
    headers: { 'content-type': 'application/json' },
  });
}

function payloadFor(op: IntegrationOperation): unknown {
  if (op.emitArray) return [{ id: 'row-1', name: 'Sample' }];
  if (!op.resultKey) return { ok: true, id: 'ok-1' };
  const keys = op.resultKey.split('.');
  const root: Record<string, unknown> = {};
  let current = root;
  keys.forEach((key, index) => {
    if (index === keys.length - 1) {
      current[key] = [{ id: 'row-1', name: 'Sample' }];
    } else {
      const next: Record<string, unknown> = {};
      current[key] = next;
      current = next;
    }
  });
  return root;
}

async function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow([trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

const BASE_CONFIG: Record<string, Record<string, unknown>> = {
  sentry: { orgSlug: 'acme', projectSlug: 'web' },
  opsgenie: { opsgenieUrl: '' },
  pagerduty: { token: 'Token token=test-token' },
};

const SAMPLES: Record<string, Record<string, Record<string, unknown>>> = {
  sentry: {
    listIssues: { query: 'is:unresolved' },
    listProjects: {},
    listEvents: { issueId: '12345' },
  },
  pagerduty: {
    listIncidents: { statuses: 'triggered', limit: 10 },
    createIncident: { title: 'Checkout is down', serviceId: 'PSERVICE1', urgency: 'high' },
    listServices: { limit: 10 },
  },
  opsgenie: {
    listAlerts: { limit: 5, query: 'status:open' },
    createAlert: { message: 'Checkout is down', description: 'Errors are rising', alias: 'checkout-down' },
    getAlert: { identifier: 'alert-1' },
  },
  vercel: {
    listDeployments: { limit: 5, target: 'production' },
    listProjects: { limit: 5 },
    getDeployment: { deploymentId: 'dpl_123' },
  },
  netlify: {
    listSites: {},
    listDeploys: { siteId: 'site-1' },
    triggerBuild: { siteId: 'site-1', title: 'Automation build' },
  },
  cloudflare: {
    listZones: { name: 'example.com', perPage: 10 },
    listDnsRecords: { zoneId: 'zone-1', recordType: 'A', recordName: 'www.example.com', perPage: 10 },
    purgeCache: { zoneId: 'zone-1', purgeEverything: true },
  },
  render: {
    listServices: { limit: 5 },
    listDeploys: { serviceId: 'srv-1' },
    triggerDeploy: { serviceId: 'srv-1', clearCache: 'do_not_clear' },
  },
  digitalocean: {
    listDroplets: { perPage: 10, tag: 'web' },
    listApps: { perPage: 10 },
    listDomains: { perPage: 10 },
  },
};

const ORIGINS: Record<string, string> = {
  sentry: 'https://sentry.io',
  pagerduty: 'https://api.pagerduty.com',
  opsgenie: 'https://api.opsgenie.com/v2',
  vercel: 'https://api.vercel.com',
  netlify: 'https://api.netlify.com/api/v1',
  cloudflare: 'https://api.cloudflare.com/client/v4',
  render: 'https://api.render.com/v1',
  digitalocean: 'https://api.digitalocean.com/v2',
};

function rawTokenFor(id: string): string {
  switch (id) {
    case 'pagerduty':
      return 'Token token=test-token';
    case 'opsgenie':
      return 'GenieKey test-token';
    default:
      return 'test-token';
  }
}

function expectedAuthorization(id: string): string {
  switch (id) {
    case 'pagerduty':
    case 'opsgenie':
      return rawTokenFor(id);
    default:
      return 'Bearer test-token';
  }
}

function fillPath(path: string, config: Record<string, unknown>): string {
  return path.replace(/\{(\w+)\}/g, (_, key: string) => encodeURIComponent(String(config[key] ?? '')));
}

describe('devops integration definitions', () => {
  it('ships the eight devops services with unique ids', () => {
    expect(DEVOPS_INTEGRATIONS.map((def) => def.id)).toEqual([
      'sentry',
      'pagerduty',
      'opsgenie',
      'vercel',
      'netlify',
      'cloudflare',
      'render',
      'digitalocean',
    ]);
    for (const def of DEVOPS_INTEGRATIONS) {
      expect(def.description.length, def.id).toBeGreaterThan(25);
      expect(def.operations.length, def.id).toBeGreaterThanOrEqual(2);
      expect(def.baseUrl.startsWith('https://'), def.id).toBe(true);
      expect(SAMPLES[def.id], def.id).toBeDefined();
      for (const op of def.operations) {
        expect(SAMPLES[def.id][op.id], `${def.id}.${op.id}`).toBeDefined();
      }
    }
  });

  for (const integration of DEVOPS_INTEGRATIONS) {
    for (const op of integration.operations) {
      it(`${integration.id} ${op.id} sends the right request and shapes the result`, async () => {
        const config = {
          token: rawTokenFor(integration.id),
          ...(BASE_CONFIG[integration.id] ?? {}),
          ...SAMPLES[integration.id][op.id],
          operation: op.id,
        };
        const { calls, fetchImpl } = captureFetch(() => jsonResponse(payloadFor(op)));
        const execution = await runIntegrationNode(`app.${integration.id}`, config, fetchImpl);

        expect(execution.status, execution.error).toBe('success');
        expect(calls).toHaveLength(1);
        const call = calls[0];
        expect(call.method).toBe(op.method);
        const expectedUrl = `${ORIGINS[integration.id]}${fillPath(op.path, config)}`;
        expect(call.url.startsWith(expectedUrl), `${call.url} should start with ${expectedUrl}`).toBe(true);
        expect(call.headers.authorization, `${integration.id}.${op.id} authorization`).toBe(expectedAuthorization(integration.id));
        if (integration.id === 'pagerduty') {
          expect(call.headers.accept).toBe('application/vnd.pagerduty+json;version=2');
        }
        if (op.method !== 'GET') {
          expect(call.headers['content-type']).toContain('application/json');
          expect(call.body, `${integration.id}.${op.id} body`).toBeTruthy();
          JSON.parse(call.body ?? '{}');
        }
        const step = execution.steps.find((entry) => entry.nodeType === `app.${integration.id}`);
        expect(step, 'step record').toBeDefined();
        if (op.resultKey || op.emitArray) {
          expect(step?.output.main?.[0]?.json.id, `${integration.id}.${op.id} shaped item`).toBe('row-1');
        } else {
          expect(step?.output.main?.[0]?.json.ok, `${integration.id}.${op.id} object`).toBe(true);
        }
      });
    }
  }
});

describe('devops integration request details', () => {
  it('uses a custom Sentry URL and encodes issue event paths', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse([{ id: 'evt-1' }]));
    const execution = await runIntegrationNode(
      'app.sentry',
      {
        operation: 'listEvents',
        sentryUrl: 'https://sentry.example.com',
        token: 'sntrys_test',
        orgSlug: 'acme',
        projectSlug: 'web',
        issueId: '123 45',
      },
      fetchImpl,
    );
    expect(execution.status, execution.error).toBe('success');
    expect(calls[0].url).toBe('https://sentry.example.com/api/0/issues/123%2045/events/');
    expect(calls[0].headers.authorization).toBe('Bearer sntrys_test');
    expect(execution.steps.at(-1)?.output.main?.[0]?.json.id).toBe('evt-1');
  });

  it('creates PagerDuty incidents with the required body and Accept header', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ incident: { id: 'P1', status: 'triggered' } }, 201));
    const execution = await runIntegrationNode(
      'app.pagerduty',
      {
        operation: 'createIncident',
        token: 'Token token=pd-key',
        title: 'Checkout is down',
        serviceId: 'PSERVICE1',
        urgency: 'high',
      },
      fetchImpl,
    );
    expect(execution.status, execution.error).toBe('success');
    expect(calls[0].url).toBe('https://api.pagerduty.com/incidents');
    expect(calls[0].headers.authorization).toBe('Token token=pd-key');
    expect(calls[0].headers.accept).toBe('application/vnd.pagerduty+json;version=2');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      incident: {
        type: 'incident',
        title: 'Checkout is down',
        service: { type: 'service_reference', id: 'PSERVICE1' },
        urgency: 'high',
      },
    });
  });

  it('creates Opsgenie alerts with GenieKey auth and EU base URL support', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ result: 'Request will be processed', requestId: 'req-1' }, 202));
    const execution = await runIntegrationNode(
      'app.opsgenie',
      {
        operation: 'createAlert',
        opsgenieUrl: 'https://api.eu.opsgenie.com/v2',
        token: 'GenieKey og-key',
        message: 'Checkout is down',
        description: '',
        alias: 'checkout-down',
      },
      fetchImpl,
    );
    expect(execution.status, execution.error).toBe('success');
    expect(calls[0].url).toBe('https://api.eu.opsgenie.com/v2/alerts');
    expect(calls[0].headers.authorization).toBe('GenieKey og-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      message: 'Checkout is down',
      alias: 'checkout-down',
    });
  });

  it('builds Cloudflare list queries and purge cache bodies', async () => {
    const list = captureFetch(() => jsonResponse({ success: true, result: [{ id: 'zone-1', name: 'example.com' }] }));
    const first = await runIntegrationNode(
      'app.cloudflare',
      { operation: 'listZones', token: 'cf-token', name: 'example.com', perPage: 10 },
      list.fetchImpl,
    );
    expect(first.status, first.error).toBe('success');
    const url = new URL(list.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.cloudflare.com/client/v4/zones');
    expect(url.searchParams.get('name')).toBe('example.com');
    expect(url.searchParams.get('per_page')).toBe('10');
    expect(list.calls[0].headers.authorization).toBe('Bearer cf-token');

    const purge = captureFetch(() => jsonResponse({ success: true, result: { id: 'zone-1' } }));
    const second = await runIntegrationNode(
      'app.cloudflare',
      { operation: 'purgeCache', token: 'cf-token', zoneId: 'zone-1', purgeEverything: false },
      purge.fetchImpl,
    );
    expect(second.status, second.error).toBe('success');
    expect(purge.calls[0].method).toBe('POST');
    expect(purge.calls[0].url).toBe('https://api.cloudflare.com/client/v4/zones/zone-1/purge_cache');
    expect(JSON.parse(purge.calls[0].body ?? '{}')).toEqual({ purge_everything: false });
  });

  it('triggers Render deploys with cache choice and lists Netlify builds', async () => {
    const render = captureFetch(() => jsonResponse({ id: 'dep-1', status: 'created' }, 201));
    const first = await runIntegrationNode(
      'app.render',
      { operation: 'triggerDeploy', token: 'rnd_token', serviceId: 'srv-1', clearCache: 'clear' },
      render.fetchImpl,
    );
    expect(first.status, first.error).toBe('success');
    expect(render.calls[0].url).toBe('https://api.render.com/v1/services/srv-1/deploys');
    expect(JSON.parse(render.calls[0].body ?? '{}')).toEqual({ clearCache: 'clear' });

    const netlify = captureFetch(() => jsonResponse({ id: 'build-1', deploy_id: 'deploy-1' }));
    const second = await runIntegrationNode(
      'app.netlify',
      { operation: 'triggerBuild', token: 'nf-token', siteId: 'site-1', title: 'Nightly build' },
      netlify.fetchImpl,
    );
    expect(second.status, second.error).toBe('success');
    expect(netlify.calls[0].url).toBe('https://api.netlify.com/api/v1/sites/site-1/builds');
    expect(netlify.calls[0].headers.authorization).toBe('Bearer nf-token');
    expect(JSON.parse(netlify.calls[0].body ?? '{}')).toEqual({ title: 'Nightly build' });
  });

  it('lists DigitalOcean resources with per-page and tag query fields', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ droplets: [{ id: 1, name: 'web-1' }] }));
    const execution = await runIntegrationNode(
      'app.digitalocean',
      { operation: 'listDroplets', token: 'dop_token', perPage: 5, tag: 'web' },
      fetchImpl,
    );
    expect(execution.status, execution.error).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.digitalocean.com/v2/droplets');
    expect(url.searchParams.get('per_page')).toBe('5');
    expect(url.searchParams.get('tag_name')).toBe('web');
    expect(execution.steps.at(-1)?.output.main?.[0]?.json.name).toBe('web-1');
  });
});
