import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { OBSERVABILITY_INTEGRATIONS } from '../shared/integrations/observability';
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

function makeWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_observability',
    name: 'Observability integration test',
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

async function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow([trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string) {
  const step = execution.steps.find((entry) => entry.nodeType === type);
  if (!step) throw new Error(`Missing step for ${type}`);
  return step;
}

describe('observability integrations catalog', () => {
  it('ships 8 integrations with operation pickers and valid defaults', () => {
    expect(OBSERVABILITY_INTEGRATIONS).toHaveLength(8);
    for (const integration of OBSERVABILITY_INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(def?.fields.some((field) => field.key === 'operation')).toBe(true);
      expect(integration.operations.length).toBeGreaterThanOrEqual(2);
      for (const op of integration.operations) {
        for (const field of op.fields ?? []) {
          expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        }
      }
    }
  });
});

describe('observability integrations', () => {
  it('Better Stack: lists monitors, incidents, and on-call schedules with bearer auth', async () => {
    const configs = [
      {
        operation: 'listMonitors',
        perPage: 10,
        path: '/api/v2/monitors',
        query: 'per_page=10',
        payload: { data: [{ id: 'mon-1', type: 'monitor', attributes: { pronounceable_name: 'API' } }], pagination: {} },
      },
      {
        operation: 'listIncidents',
        perPage: 10,
        path: '/api/v3/incidents',
        query: 'per_page=10',
        payload: { data: [{ id: 'inc-1', type: 'incident', attributes: { name: 'Outage' } }], pagination: {} },
      },
      {
        operation: 'listOnCalls',
        path: '/api/v2/on-calls',
        query: '',
        payload: { data: [{ id: 'oc-1', type: 'on_call', attributes: { name: 'Primary' } }], pagination: {} },
      },
    ];
    for (const entry of configs) {
      const { calls, fetchImpl } = captureFetch(() => jsonResponse(entry.payload));
      const execution = await runIntegrationNode(
        'app.betterstack',
        { token: 'bs-token', operation: entry.operation, perPage: entry.perPage },
        fetchImpl,
      );
      expect(execution.status, entry.operation).toBe('success');
      const url = new URL(calls[0].url);
      expect(calls[0].method).toBe('GET');
      expect(url.origin + url.pathname).toBe(`https://uptime.betterstack.com${entry.path}`);
      expect(url.search).toBe(entry.query ? `?${entry.query}` : '');
      expect(calls[0].headers.authorization).toBe('Bearer bs-token');
      expect(stepOutput(execution, 'app.betterstack').output.main[0].json.id).toBe(
        entry.payload.data[0].id,
      );
      expect(stepOutput(execution, 'app.betterstack').output.main).toHaveLength(1);
    }
  });

  it('UptimeRobot: posts form bodies with api_key and shapes lists and account details', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/getMonitors')) return jsonResponse({ stat: 'ok', monitors: [{ id: 1, friendly_name: 'Site' }] });
      if (call.url.endsWith('/getAlertContacts')) {
        return jsonResponse({ stat: 'ok', alert_contacts: [{ id: '99', friendly_name: 'Ada', value: 'ada@example.com' }] });
      }
      return jsonResponse({ stat: 'ok', account: { email: 'ada@example.com', monitor_limit: 50 } });
    });

    const monitors = await runIntegrationNode(
      'app.uptimerobot',
      { token: 'ur-key', operation: 'getMonitors', limit: 25 },
      fetchImpl,
    );
    expect(monitors.status).toBe('success');
    const call = calls[0];
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.uptimerobot.com/v2/getMonitors');
    expect(call.headers['content-type']).toContain('application/x-www-form-urlencoded');
    expect(call.headers.authorization).toBeUndefined();
    const body = new URLSearchParams(call.body ?? '');
    expect(body.get('api_key')).toBe('ur-key');
    expect(body.get('format')).toBe('json');
    expect(body.get('limit')).toBe('25');
    expect(stepOutput(monitors, 'app.uptimerobot').output.main[0].json.friendly_name).toBe('Site');

    const contacts = await runIntegrationNode(
      'app.uptimerobot',
      { token: 'ur-key', operation: 'getAlertContacts' },
      fetchImpl,
    );
    expect(contacts.status).toBe('success');
    expect(stepOutput(contacts, 'app.uptimerobot').output.main[0].json.value).toBe('ada@example.com');

    const account = await runIntegrationNode(
      'app.uptimerobot',
      { token: 'ur-key', operation: 'getAccountDetails' },
      fetchImpl,
    );
    expect(account.status).toBe('success');
    expect(stepOutput(account, 'app.uptimerobot').output.main[0].json.email).toBe('ada@example.com');
    expect(stepOutput(account, 'app.uptimerobot').output.main[0].json._http).toEqual({ statusCode: 200 });
    expect(calls).toHaveLength(3);
  });

  it('Statuspage: lists pages and incidents, and creates an incident with the OAuth header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/pages')) return jsonResponse([{ id: 'pg1', name: 'Acme Status' }]);
      if (call.method === 'GET') return jsonResponse([{ id: 'inc1', name: 'API outage' }]);
      return jsonResponse({ id: 'inc2', name: 'Checkout slow' }, 201);
    });

    const pages = await runIntegrationNode(
      'app.statuspage',
      { token: 'OAuth sp-key', operation: 'listPages' },
      fetchImpl,
    );
    expect(pages.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('OAuth sp-key');
    expect(calls[0].url).toBe('https://api.statuspage.io/v1/pages');
    expect(stepOutput(pages, 'app.statuspage').output.main[0].json.id).toBe('pg1');

    const incidents = await runIntegrationNode(
      'app.statuspage',
      { token: 'OAuth sp-key', operation: 'listIncidents', pageId: 'pg1', q: 'outage' },
      fetchImpl,
    );
    expect(incidents.status).toBe('success');
    expect(calls[1].url).toBe('https://api.statuspage.io/v1/pages/pg1/incidents?q=outage');
    expect(stepOutput(incidents, 'app.statuspage').output.main[0].json.name).toBe('API outage');

    const created = await runIntegrationNode(
      'app.statuspage',
      {
        token: 'OAuth sp-key',
        operation: 'createIncident',
        pageId: 'pg1',
        name: 'Checkout slow',
        status: 'investigating',
        impact: 'major',
        body: 'We are checking the payment service.',
      },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].url).toBe('https://api.statuspage.io/v1/pages/pg1/incidents');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({
      incident: {
        name: 'Checkout slow',
        status: 'investigating',
        impact: 'major',
        body: 'We are checking the payment service.',
      },
    });
    expect(stepOutput(created, 'app.statuspage').output.main[0].json.id).toBe('inc2');
  });

  it('Healthchecks.io: lists checks and pings, and gets a single check with X-Api-Key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/checks/')) return jsonResponse({ checks: [{ uuid: 'u-1', name: 'Nightly backup' }] });
      if (call.url.endsWith('/pings/')) return jsonResponse({ pings: [{ n: 7, type: 'success' }] });
      return jsonResponse({ uuid: 'u-1', name: 'Nightly backup', status: 'up' });
    });

    const checks = await runIntegrationNode(
      'app.healthchecks-io',
      { token: 'hc-key', operation: 'listChecks' },
      fetchImpl,
    );
    expect(checks.status).toBe('success');
    expect(calls[0].url).toBe('https://healthchecks.io/api/v3/checks/');
    expect(calls[0].headers['x-api-key']).toBe('hc-key');
    expect(stepOutput(checks, 'app.healthchecks-io').output.main[0].json.uuid).toBe('u-1');

    const check = await runIntegrationNode(
      'app.healthchecks-io',
      { token: 'hc-key', operation: 'getCheck', checkId: 'u-1' },
      fetchImpl,
    );
    expect(check.status).toBe('success');
    expect(calls[1].url).toBe('https://healthchecks.io/api/v3/checks/u-1');
    expect(stepOutput(check, 'app.healthchecks-io').output.main[0].json.status).toBe('up');

    const pings = await runIntegrationNode(
      'app.healthchecks-io',
      { token: 'hc-key', operation: 'listPings', checkId: 'u-1' },
      fetchImpl,
    );
    expect(pings.status).toBe('success');
    expect(calls[2].url).toBe('https://healthchecks.io/api/v3/checks/u-1/pings/');
    expect(stepOutput(pings, 'app.healthchecks-io').output.main[0].json.n).toBe(7);
  });

  it('Cronitor: lists monitors, gets a monitor, and lists issues with Basic auth header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/issues')) {
        return jsonResponse({
          page: 1,
          page_count: 1,
          data: [{ key: 'timeout-issue', name: 'Nightly job timeout' }],
        });
      }
      if (call.url.includes('/monitors?')) {
        return jsonResponse({
          page: 2,
          page_size: 10,
          monitors: [{ key: 'daily-backup', name: 'Daily backup', type: 'job' }],
        });
      }
      return jsonResponse({ key: 'daily-backup', name: 'Daily backup', type: 'job' });
    });

    const monitors = await runIntegrationNode(
      'app.cronitor',
      { token: 'Basic dGVzdA==', operation: 'listMonitors', page: 2, pageSize: 10 },
      fetchImpl,
    );
    expect(monitors.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://cronitor.io/api/monitors');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('pageSize')).toBe('10');
    expect(calls[0].headers.authorization).toBe('Basic dGVzdA==');
    expect(stepOutput(monitors, 'app.cronitor').output.main[0].json.key).toBe('daily-backup');

    const monitor = await runIntegrationNode(
      'app.cronitor',
      { token: 'Basic dGVzdA==', operation: 'getMonitor', monitorKey: 'daily-backup' },
      fetchImpl,
    );
    expect(monitor.status).toBe('success');
    expect(calls[1].url).toBe('https://cronitor.io/api/monitors/daily-backup');
    expect(stepOutput(monitor, 'app.cronitor').output.main[0].json.type).toBe('job');

    const issues = await runIntegrationNode(
      'app.cronitor',
      { token: 'Basic dGVzdA==', operation: 'listIssues', state: 'unresolved', search: 'timeout', page: 1 },
      fetchImpl,
    );
    expect(issues.status).toBe('success');
    const issueUrl = new URL(calls[2].url);
    expect(issueUrl.origin + issueUrl.pathname).toBe('https://cronitor.io/api/issues');
    expect(issueUrl.searchParams.get('state')).toBe('unresolved');
    expect(issueUrl.searchParams.get('search')).toBe('timeout');
    expect(stepOutput(issues, 'app.cronitor').output.main[0].json.key).toBe('timeout-issue');
  });

  it('Rollbar: lists items, projects, and deploys with X-Rollbar-Access-Token', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/items/')) {
        return jsonResponse({ err: 0, result: { page: 1, items: [{ id: 1001, title: 'TypeError: boom' }] } });
      }
      if (call.url.endsWith('/projects')) {
        return jsonResponse({ err: 0, result: [{ id: 42, name: 'Web app' }] });
      }
      return jsonResponse({ err: 0, result: { page: 1, deploys: [{ id: 987, environment: 'production' }] } });
    });

    const items = await runIntegrationNode(
      'app.rollbar',
      { token: 'rb-token', operation: 'listItems', status: 'active', level: 'error', environment: 'production', page: 1 },
      fetchImpl,
    );
    expect(items.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.rollbar.com/api/1/items/');
    expect(url.searchParams.get('status')).toBe('active');
    expect(url.searchParams.get('level')).toBe('error');
    expect(url.searchParams.get('environment')).toBe('production');
    expect(calls[0].headers['x-rollbar-access-token']).toBe('rb-token');
    expect(stepOutput(items, 'app.rollbar').output.main[0].json.title).toBe('TypeError: boom');

    const projects = await runIntegrationNode(
      'app.rollbar',
      { token: 'rb-token', operation: 'listProjects' },
      fetchImpl,
    );
    expect(projects.status).toBe('success');
    expect(calls[1].url).toBe('https://api.rollbar.com/api/1/projects');
    expect(stepOutput(projects, 'app.rollbar').output.main[0].json.name).toBe('Web app');

    const deploys = await runIntegrationNode(
      'app.rollbar',
      { token: 'rb-token', operation: 'listDeploys', environment: 'production' },
      fetchImpl,
    );
    expect(deploys.status).toBe('success');
    expect(calls[2].url).toBe('https://api.rollbar.com/api/1/deploys?environment=production');
    expect(stepOutput(deploys, 'app.rollbar').output.main[0].json.id).toBe(987);
  });

  it('Bugsnag: lists organizations, projects, and errors with token auth and version header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/user/organizations')) {
        return jsonResponse([{ id: 'org-1', name: 'Acme' }]);
      }
      if (call.url.includes('/projects?') || call.url.endsWith('/projects')) {
        return jsonResponse([{ id: 'proj-1', name: 'Web' }]);
      }
      return jsonResponse([{ id: 'err-1', error_class: 'TypeError', status: 'open' }]);
    });

    const orgs = await runIntegrationNode(
      'app.bugsnag',
      { token: 'token bg-key', operation: 'listOrganizations', perPage: 30 },
      fetchImpl,
    );
    expect(orgs.status).toBe('success');
    expect(calls[0].url).toBe('https://api.bugsnag.com/user/organizations?per_page=30');
    expect(calls[0].headers.authorization).toBe('token bg-key');
    expect(calls[0].headers['x-version']).toBe('2');
    expect(stepOutput(orgs, 'app.bugsnag').output.main[0].json.id).toBe('org-1');

    const projects = await runIntegrationNode(
      'app.bugsnag',
      { token: 'token bg-key', operation: 'listProjects', organizationId: 'org-1', perPage: 30 },
      fetchImpl,
    );
    expect(projects.status).toBe('success');
    expect(calls[1].url).toBe('https://api.bugsnag.com/organizations/org-1/projects?per_page=30');
    expect(stepOutput(projects, 'app.bugsnag').output.main[0].json.id).toBe('proj-1');

    const errors = await runIntegrationNode(
      'app.bugsnag',
      { token: 'token bg-key', operation: 'listErrors', projectId: 'proj-1', status: 'open' },
      fetchImpl,
    );
    expect(errors.status).toBe('success');
    expect(calls[2].url).toBe('https://api.bugsnag.com/projects/proj-1/errors?status=open');
    expect(stepOutput(errors, 'app.bugsnag').output.main[0].json.error_class).toBe('TypeError');
  });

  it('updown.io: lists checks, gets a check, and lists downtimes with X-API-Key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/checks')) return jsonResponse([{ token: 'abc123', url: 'https://example.com' }]);
      if (call.url.includes('/downtimes')) {
        return jsonResponse([{ id: 'd-1', duration: 51, error: 'Connection timeout' }]);
      }
      return jsonResponse({ token: 'abc123', url: 'https://example.com', uptime: 99.5 });
    });

    const checks = await runIntegrationNode(
      'app.updown',
      { token: 'ud-key', operation: 'listChecks' },
      fetchImpl,
    );
    expect(checks.status).toBe('success');
    expect(calls[0].url).toBe('https://updown.io/api/checks');
    expect(calls[0].headers['x-api-key']).toBe('ud-key');
    expect(stepOutput(checks, 'app.updown').output.main[0].json.token).toBe('abc123');

    const getWithToken = await runIntegrationNode(
      'app.updown',
      { token: 'ud-key', operation: 'getCheck', checkToken: 'abc123', metrics: true, results: false },
      fetchImpl,
    );
    expect(getWithToken.status).toBe('success');
    const getCall = calls[1];
    const url = new URL(getCall.url);
    expect(url.origin + url.pathname).toBe('https://updown.io/api/checks/abc123');
    expect(url.searchParams.get('metrics')).toBe('true');
    expect(url.searchParams.get('results')).toBe('false');
    expect(getCall.headers['x-api-key']).toBe('ud-key');
    expect(stepOutput(getWithToken, 'app.updown').output.main[0].json.uptime).toBe(99.5);

    const downtimes = await runIntegrationNode(
      'app.updown',
      { token: 'ud-key', operation: 'listDowntimes', checkToken: 'abc123', page: 2 },
      fetchImpl,
    );
    expect(downtimes.status).toBe('success');
    expect(calls[2].url).toBe('https://updown.io/api/checks/abc123/downtimes?page=2');
    expect(stepOutput(downtimes, 'app.updown').output.main[0].json.id).toBe('d-1');
    expect(calls[2].headers['x-api-key']).toBe('ud-key');
  });

  it('reports a clear error when a required secret is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({}));
    const missing = await runIntegrationNode('app.betterstack', { token: '', operation: 'listMonitors' }, fetchImpl);
    expect(missing.status).toBe('error');
    expect(missing.error).toMatch(/Better Stack needs Better Stack API token/);
  });
});
