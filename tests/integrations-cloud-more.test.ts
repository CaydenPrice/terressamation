import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { CLOUD_MORE_INTEGRATIONS } from '../shared/integrations/cloud-more';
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
    id: 'wf_cloud_more_integration',
    name: 'Cloud integration test',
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

const BASES: Record<string, string> = {
  koyeb: 'https://app.koyeb.com/v1',
  heroku: 'https://api.heroku.com',
  scaleway: 'https://api.scaleway.com',
  linode: 'https://api.linode.com/v4',
  vultr: 'https://api.vultr.com/v2',
  hetzner: 'https://api.hetzner.cloud/v1',
  upcloud: 'https://api.upcloud.com/1.3',
  northflank: 'https://api.northflank.com/v1',
};

const BASE_CONFIG: Record<string, Record<string, unknown>> = {
  scaleway: { zone: 'fr-par-1' },
};

const SAMPLES: Record<string, Record<string, Record<string, unknown>>> = {
  koyeb: {
    listApps: { limit: 10, offset: 20 },
    listServices: { limit: 10, offset: 0 },
    listDeployments: { limit: 5, offset: 5 },
  },
  heroku: {
    listApps: {},
    listDynos: { appId: 'my-app' },
    listReleases: { appId: 'my-app' },
  },
  scaleway: {
    listServers: { page: 2, perPage: 10 },
    getServer: { serverId: 'srv-abc' },
    listVolumes: { page: 1, perPage: 5 },
  },
  linode: {
    listInstances: { page: 2, pageSize: 10 },
    listDomains: { page: 1, pageSize: 25 },
    listImages: { page: 3, pageSize: 50 },
  },
  vultr: {
    listInstances: { perPage: 10, cursor: 'next-1' },
    listRegions: { perPage: 5 },
    listPlans: { perPage: 5 },
  },
  hetzner: {
    listServers: { page: 2, perPage: 10 },
    listNetworks: { page: 1, perPage: 25 },
    listFloatingIps: { page: 1, perPage: 25 },
  },
  upcloud: {
    listServers: { label: 'env=prod' },
    getServer: { serverId: 'uuid-1' },
    listZones: {},
  },
  northflank: {
    listProjects: { perPage: 10, page: 2 },
    listServices: { projectId: 'proj-1', perPage: 10, page: 2 },
    listSecrets: { projectId: 'proj-1', perPage: 50, page: 1 },
  },
};

const EXPECTED_QUERY: Record<string, Record<string, Record<string, string>>> = {
  koyeb: {
    listApps: { limit: '10', offset: '20' },
    listServices: { limit: '10', offset: '0' },
    listDeployments: { limit: '5', offset: '5' },
  },
  scaleway: {
    listServers: { page: '2', per_page: '10' },
    listVolumes: { page: '1', per_page: '5' },
  },
  linode: {
    listInstances: { page: '2', page_size: '10' },
    listDomains: { page: '1', page_size: '25' },
    listImages: { page: '3', page_size: '50' },
  },
  vultr: {
    listInstances: { per_page: '10', cursor: 'next-1' },
    listRegions: { per_page: '5' },
    listPlans: { per_page: '5' },
  },
  hetzner: {
    listServers: { page: '2', per_page: '10' },
    listNetworks: { page: '1', per_page: '25' },
    listFloatingIps: { page: '1', per_page: '25' },
  },
  upcloud: {
    listServers: { label: 'env=prod' },
  },
  northflank: {
    listProjects: { per_page: '10', page: '2' },
    listServices: { per_page: '10', page: '2' },
    listSecrets: { per_page: '50', page: '1' },
  },
};

function fillPath(path: string, config: Record<string, unknown>): string {
  return path.replace(/\{(\w+)\}/g, (_, key: string) => encodeURIComponent(String(config[key] ?? '')));
}

describe('cloud hosting integration definitions', () => {
  it('ships the eight cloud services with unique ids', () => {
    expect(CLOUD_MORE_INTEGRATIONS.map((def) => def.id)).toEqual([
      'koyeb',
      'heroku',
      'scaleway',
      'linode',
      'vultr',
      'hetzner',
      'upcloud',
      'northflank',
    ]);
    for (const def of CLOUD_MORE_INTEGRATIONS) {
      expect(def.description.length, def.id).toBeGreaterThan(25);
      expect(def.operations.length, def.id).toBeGreaterThanOrEqual(2);
      expect(def.baseUrl.startsWith('https://'), def.id).toBe(true);
      expect(SAMPLES[def.id], def.id).toBeDefined();
      for (const op of def.operations) {
        expect(SAMPLES[def.id][op.id], `${def.id}.${op.id}`).toBeDefined();
      }
    }
  });

  for (const integration of CLOUD_MORE_INTEGRATIONS) {
    for (const op of integration.operations) {
      it(`${integration.id} ${op.id} sends the right request and shapes the result`, async () => {
        const config = {
          token: 'test-token',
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
        const expectedUrl = `${BASES[integration.id]}${fillPath(op.path, config)}`;
        const actual = new URL(call.url);
        expect(actual.origin + actual.pathname).toBe(expectedUrl);

        for (const [name, value] of Object.entries(EXPECTED_QUERY[integration.id]?.[op.id] ?? {})) {
          expect(actual.searchParams.get(name), `${integration.id}.${op.id} query ${name}`).toBe(value);
        }

        if (integration.id === 'scaleway') {
          expect(call.headers['x-auth-token'], 'scaleway auth header').toBe('test-token');
          expect(call.headers.authorization).toBeUndefined();
        } else {
          expect(call.headers.authorization, `${integration.id}.${op.id} authorization`).toBe('Bearer test-token');
        }
        if (integration.id === 'heroku') {
          expect(call.headers.accept).toBe('application/vnd.heroku+json; version=3');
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

describe('cloud hosting request details', () => {
  it('uses a custom Scaleway zone and encodes server IDs', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ server: { id: 'srv-1', state: 'running' } }));
    const execution = await runIntegrationNode(
      'app.scaleway',
      { operation: 'getServer', token: 'scw-secret', zone: 'nl-ams-1', serverId: '123 45' },
      fetchImpl,
    );
    expect(execution.status, execution.error).toBe('success');
    expect(calls[0].url).toBe('https://api.scaleway.com/instance/v1/zones/nl-ams-1/servers/123%2045');
    expect(calls[0].headers['x-auth-token']).toBe('scw-secret');
    expect(execution.steps.at(-1)?.output.main?.[0]?.json.state).toBe('running');
  });

  it('shapes UpCloud object responses and zone lists', async () => {
    const detail = captureFetch(() =>
      jsonResponse({ server: { uuid: 'uuid-1', title: 'Helsinki server', state: 'started' } }),
    );
    const one = await runIntegrationNode(
      'app.upcloud',
      { operation: 'getServer', token: 'uc-token', serverId: 'uuid-1' },
      detail.fetchImpl,
    );
    expect(one.status, one.error).toBe('success');
    expect(detail.calls[0].url).toBe('https://api.upcloud.com/1.3/server/uuid-1');
    expect(detail.calls[0].headers.authorization).toBe('Bearer uc-token');
    expect(one.steps.at(-1)?.output.main?.[0]?.json.title).toBe('Helsinki server');

    const zones = captureFetch(() =>
      jsonResponse({ zones: { zone: [{ id: 'fi-hel1', description: 'Helsinki #1' }] } }),
    );
    const list = await runIntegrationNode(
      'app.upcloud',
      { operation: 'listZones', token: 'uc-token' },
      zones.fetchImpl,
    );
    expect(list.status, list.error).toBe('success');
    expect(list.steps.at(-1)?.output.main?.[0]?.json.id).toBe('fi-hel1');
  });

  it('shapes Northflank data envelopes and lists services by project', async () => {
    const projects = captureFetch(() =>
      jsonResponse({ data: { projects: [{ id: 'default-project', name: 'Default Project' }] }, pagination: { count: 1 } }),
    );
    const first = await runIntegrationNode(
      'app.northflank',
      { operation: 'listProjects', token: 'nf-token', perPage: 50, page: 1 },
      projects.fetchImpl,
    );
    expect(first.status, first.error).toBe('success');
    expect(first.steps.at(-1)?.output.main?.[0]?.json.name).toBe('Default Project');

    const services = captureFetch(() =>
      jsonResponse({ data: { services: [{ id: 'svc-1', name: 'api' }] }, pagination: { count: 1 } }),
    );
    const second = await runIntegrationNode(
      'app.northflank',
      { operation: 'listServices', token: 'nf-token', projectId: 'proj-1', perPage: 10, page: 2 },
      services.fetchImpl,
    );
    expect(second.status, second.error).toBe('success');
    expect(services.calls[0].url).toBe('https://api.northflank.com/v1/projects/proj-1/services?per_page=10&page=2');
    expect(second.steps.at(-1)?.output.main?.[0]?.json.name).toBe('api');
  });

  it('requires a token before calling the cloud API', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ apps: [] }));
    const execution = await runIntegrationNode(
      'app.koyeb',
      { operation: 'listApps', token: '', limit: 5, offset: 0 },
      fetchImpl,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Koyeb needs Koyeb API token/);
    expect(calls).toHaveLength(0);
  });
});
