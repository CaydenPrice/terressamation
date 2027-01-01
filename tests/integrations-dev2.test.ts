import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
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

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_dev2',
    name,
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

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json' },
  });
}

interface OpCase {
  operation: string;
  config: Record<string, unknown>;
  response: unknown;
  method: string;
  path: string;
  host?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
  output?: (items: { json: Record<string, unknown> }[]) => void;
}

async function runCase(type: string, testCase: OpCase) {
  const { calls, fetchImpl } = captureFetch(() => jsonResponse(testCase.response));
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', { operation: testCase.operation, ...testCase.config });
  const workflow = makeWorkflow('Dev2 test', [trigger, action], [link(trigger, action)]);
  const execution = await runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
  expect(execution.status, `${type}.${testCase.operation} failed: ${execution.error ?? ''}`).toBe('success');
  expect(calls).toHaveLength(1);
  const call = calls[0];
  const url = new URL(call.url);
  expect(call.method).toBe(testCase.method);
  expect(url.pathname).toBe(testCase.path);
  if (testCase.host) expect(url.host).toBe(testCase.host);
  for (const [key, value] of Object.entries(testCase.query ?? {})) {
    expect(url.searchParams.get(key), `query ${key}`).toBe(value);
  }
  for (const [key, value] of Object.entries(testCase.headers ?? {})) {
    expect(call.headers[key.toLowerCase()], `header ${key}`).toBe(value);
  }
  if (testCase.body !== undefined) {
    expect(call.body, 'request body').toBeDefined();
    expect(JSON.parse(call.body ?? 'null')).toEqual(testCase.body);
  }
  const step = execution.steps.find((entry) => entry.nodeType === type);
  expect(step, `missing step for ${type}`).toBeDefined();
  const items = step?.output.main ?? [];
  testCase.output?.(items as { json: Record<string, unknown> }[]);
  return items;
}

describe('dev2 integrations', () => {
  it('runs Bitbucket operations with basic auth', async () => {
    const auth = `Basic ${Buffer.from('ada:app-pass').toString('base64')}`;
    const config = { username: 'ada', password: 'app-pass', workspace: 'acme', repoSlug: 'web', perPage: 5 };

    await runCase('app.bitbucket', {
      operation: 'listRepositories',
      config,
      response: { values: [{ slug: 'web' }] },
      method: 'GET',
      path: '/2.0/repositories/acme',
      headers: { authorization: auth },
      query: { pagelen: '5', page: '1' },
      output: (items) => expect(items.map((item) => item.json.slug)).toEqual(['web']),
    });

    await runCase('app.bitbucket', {
      operation: 'listPullRequests',
      config: { ...config, state: 'MERGED' },
      response: { values: [{ id: 7 }] },
      method: 'GET',
      path: '/2.0/repositories/acme/web/pullrequests',
      headers: { authorization: auth },
      query: { state: 'MERGED', pagelen: '5' },
      output: (items) => expect(items.map((item) => item.json.id)).toEqual([7]),
    });

    await runCase('app.bitbucket', {
      operation: 'listIssues',
      config: { ...config, query: 'state="new"' },
      response: { values: [{ id: 9 }] },
      method: 'GET',
      path: '/2.0/repositories/acme/web/issues',
      headers: { authorization: auth },
      query: { q: 'state="new"', pagelen: '5' },
      output: (items) => expect(items.map((item) => item.json.id)).toEqual([9]),
    });
  });

  it('runs Docker Hub operations with bearer auth', async () => {
    const config = { token: 'dckr_pat_test', namespace: 'acme', repository: 'web' };

    await runCase('app.dockerhub', {
      operation: 'listRepositories',
      config,
      response: { results: [{ name: 'web' }] },
      method: 'GET',
      path: '/v2/namespaces/acme/repositories',
      headers: { authorization: 'Bearer dckr_pat_test' },
      query: { page: '1', page_size: '10' },
      output: (items) => expect(items.map((item) => item.json.name)).toEqual(['web']),
    });

    await runCase('app.dockerhub', {
      operation: 'getRepository',
      config,
      response: { name: 'web', namespace: 'acme' },
      method: 'GET',
      path: '/v2/namespaces/acme/repositories/web',
      headers: { authorization: 'Bearer dckr_pat_test' },
      output: (items) => expect(items[0].json).toMatchObject({ name: 'web', _http: { statusCode: 200 } }),
    });

    await runCase('app.dockerhub', {
      operation: 'listTags',
      config: { ...config, page: 2, pageSize: 25 },
      response: { results: [{ name: 'latest' }] },
      method: 'GET',
      path: '/v2/namespaces/acme/repositories/web/tags',
      headers: { authorization: 'Bearer dckr_pat_test' },
      query: { page: '2', page_size: '25' },
      output: (items) => expect(items.map((item) => item.json.name)).toEqual(['latest']),
    });
  });

  it('runs npm Registry operations without auth', async () => {
    await runCase('app.npm', {
      operation: 'searchPackages',
      config: { query: 'react router', size: 5 },
      response: { objects: [{ package: { name: 'react-router' } }] },
      method: 'GET',
      path: '/-/v1/search',
      query: { text: 'react router', size: '5', from: '0' },
      output: (items) => expect(items.map((item) => item.json.package)).toEqual([{ name: 'react-router' }]),
    });

    await runCase('app.npm', {
      operation: 'getPackage',
      config: { packageName: 'react' },
      response: { name: 'react', 'dist-tags': { latest: '19.0.0' } },
      method: 'GET',
      path: '/react',
      output: (items) => expect(items[0].json).toMatchObject({ name: 'react' }),
    });

    await runCase('app.npm', {
      operation: 'getVersion',
      config: { packageName: 'react', version: 'latest' },
      response: { name: 'react', version: '19.0.0' },
      method: 'GET',
      path: '/react/latest',
      output: (items) => expect(items[0].json).toMatchObject({ version: '19.0.0' }),
    });
  });

  it('encodes scoped npm package names in the URL path', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ name: '@types/node' }));
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const action = makeNode('app.npm', 'Action', { operation: 'getPackage', packageName: '@types/node' });
    const execution = await runWorkflow(makeWorkflow('Npm scope', [trigger, action], [link(trigger, action)]), {
      fetchImpl,
      triggerData: {},
    });
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://registry.npmjs.org/%40types%2Fnode');
  });

  it('runs CircleCI operations with the Circle-Token header', async () => {
    const config = { token: 'circle-token', projectSlug: 'gh/acme/web' };
    const headers = { 'circle-token': 'circle-token' };
    const projectPath = '/api/v2/project/gh%2Facme%2Fweb/pipeline';

    await runCase('app.circleci', {
      operation: 'listPipelines',
      config: { ...config, branch: 'main' },
      response: { items: [{ id: 'p1' }] },
      method: 'GET',
      path: projectPath,
      query: { branch: 'main' },
      headers,
      output: (items) => expect(items.map((item) => item.json.id)).toEqual(['p1']),
    });

    await runCase('app.circleci', {
      operation: 'getPipelineWorkflows',
      config: { ...config, pipelineId: 'p1' },
      response: { items: [{ id: 'w1' }] },
      method: 'GET',
      path: '/api/v2/pipeline/p1/workflow',
      headers,
      output: (items) => expect(items.map((item) => item.json.id)).toEqual(['w1']),
    });

    await runCase('app.circleci', {
      operation: 'getWorkflow',
      config: { ...config, workflowId: 'w1' },
      response: { id: 'w1', status: 'success' },
      method: 'GET',
      path: '/api/v2/workflow/w1',
      headers,
      output: (items) => expect(items[0].json).toMatchObject({ id: 'w1', status: 'success' }),
    });

    await runCase('app.circleci', {
      operation: 'triggerPipeline',
      config: { ...config, branch: 'main', parameters: '{"deploy_prod":true}' },
      response: { id: 'p2', state: 'created' },
      method: 'POST',
      path: projectPath,
      headers,
      body: { branch: 'main', parameters: { deploy_prod: true } },
      output: (items) => expect(items[0].json).toMatchObject({ id: 'p2' }),
    });
  });

  it('runs Buildkite operations with bearer auth', async () => {
    const config = { token: 'bkua_test', orgSlug: 'acme', pipelineSlug: 'web' };
    const headers = { authorization: 'Bearer bkua_test' };

    await runCase('app.buildkite', {
      operation: 'listPipelines',
      config,
      response: [{ slug: 'web' }],
      method: 'GET',
      path: '/v2/organizations/acme/pipelines',
      headers,
      query: { page: '1', per_page: '10' },
      output: (items) => expect(items.map((item) => item.json.slug)).toEqual(['web']),
    });

    await runCase('app.buildkite', {
      operation: 'listBuilds',
      config: { ...config, branch: 'main' },
      response: [{ number: 1 }],
      method: 'GET',
      path: '/v2/organizations/acme/pipelines/web/builds',
      headers,
      query: { branch: 'main', page: '1', per_page: '10' },
      output: (items) => expect(items.map((item) => item.json.number)).toEqual([1]),
    });

    await runCase('app.buildkite', {
      operation: 'createBuild',
      config: { ...config, commit: 'abc123', branch: 'main', message: 'Deploy' },
      response: { number: 2, state: 'scheduled' },
      method: 'POST',
      path: '/v2/organizations/acme/pipelines/web/builds',
      headers,
      body: { commit: 'abc123', branch: 'main', message: 'Deploy' },
      output: (items) => expect(items[0].json).toMatchObject({ number: 2, state: 'scheduled' }),
    });
  });

  it('runs Grafana operations with a custom base URL', async () => {
    const config = { token: 'glsa_test', grafanaUrl: 'https://grafana.acme.test' };
    const headers = { authorization: 'Bearer glsa_test' };

    await runCase('app.grafana', {
      operation: 'listDashboards',
      config: { ...config, query: 'cpu' },
      response: [{ uid: 'abc', title: 'CPU' }],
      method: 'GET',
      path: '/api/search',
      host: 'grafana.acme.test',
      query: { type: 'dash-db', query: 'cpu' },
      headers,
      output: (items) => expect(items.map((item) => item.json.uid)).toEqual(['abc']),
    });

    await runCase('app.grafana', {
      operation: 'getDashboard',
      config: { ...config, dashboardUid: 'abc' },
      response: { dashboard: { uid: 'abc', title: 'CPU' } },
      method: 'GET',
      path: '/api/dashboards/uid/abc',
      host: 'grafana.acme.test',
      headers,
      output: (items) => expect(items[0].json).toMatchObject({ uid: 'abc', title: 'CPU' }),
    });

    await runCase('app.grafana', {
      operation: 'listDatasources',
      config,
      response: [{ uid: 'prom', type: 'prometheus' }],
      method: 'GET',
      path: '/api/datasources',
      host: 'grafana.acme.test',
      headers,
      output: (items) => expect(items.map((item) => item.json.uid)).toEqual(['prom']),
    });
  });

  it('asks for the Grafana URL when it is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse([]));
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const action = makeNode('app.grafana', 'Action', { operation: 'listDatasources', token: 'glsa_test' });
    const execution = await runWorkflow(makeWorkflow('Grafana URL', [trigger, action], [link(trigger, action)]), {
      fetchImpl,
      triggerData: {},
    });
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Grafana URL/);
  });

  it('runs Datadog operations with the API key header', async () => {
    const config = { token: 'dd-api-key' };
    const headers = { 'dd-api-key': 'dd-api-key' };

    await runCase('app.datadog', {
      operation: 'listMonitors',
      config,
      response: [{ id: 1, name: 'CPU' }],
      method: 'GET',
      path: '/api/v1/monitor',
      headers,
      output: (items) => expect(items.map((item) => item.json.name)).toEqual(['CPU']),
    });

    await runCase('app.datadog', {
      operation: 'listEvents',
      config: { ...config, start: '1767225600', end: '1767312000' },
      response: { events: [{ id: 'e1' }] },
      method: 'GET',
      path: '/api/v1/events',
      query: { start: '1767225600', end: '1767312000' },
      headers,
      output: (items) => expect(items.map((item) => item.json.id)).toEqual(['e1']),
    });

    await runCase('app.datadog', {
      operation: 'listHosts',
      config: { ...config, filter: 'web' },
      response: { host_list: [{ name: 'web-1' }] },
      method: 'GET',
      path: '/api/v1/hosts',
      query: { filter: 'web' },
      headers,
      output: (items) => expect(items.map((item) => item.json.name)).toEqual(['web-1']),
    });
  });

  it('runs SonarCloud operations with bearer auth', async () => {
    const config = { token: 'sqa_test', organization: 'acme', componentKey: 'acme_web' };
    const headers = { authorization: 'Bearer sqa_test' };

    await runCase('app.sonarcloud', {
      operation: 'searchComponents',
      config: { ...config, query: 'web' },
      response: { components: [{ key: 'acme_web' }] },
      method: 'GET',
      path: '/api/components/search',
      query: { organization: 'acme', q: 'web' },
      headers,
      output: (items) => expect(items.map((item) => item.json.key)).toEqual(['acme_web']),
    });

    await runCase('app.sonarcloud', {
      operation: 'getMeasures',
      config,
      response: { component: { key: 'acme_web', measures: [{ metric: 'coverage', value: '81.0' }] } },
      method: 'GET',
      path: '/api/measures/component',
      query: { component: 'acme_web', metricKeys: 'bugs,coverage,code_smells' },
      headers,
      output: (items) => expect(items[0].json).toMatchObject({ key: 'acme_web' }),
    });

    await runCase('app.sonarcloud', {
      operation: 'searchIssues',
      config: { ...config, severities: 'BLOCKER,CRITICAL' },
      response: { issues: [{ key: 'ISSUE-1' }] },
      method: 'GET',
      path: '/api/issues/search',
      query: { organization: 'acme', componentKeys: 'acme_web', severities: 'BLOCKER,CRITICAL' },
      headers,
      output: (items) => expect(items.map((item) => item.json.key)).toEqual(['ISSUE-1']),
    });

    await runCase('app.sonarcloud', {
      operation: 'getQualityGate',
      config,
      response: { projectStatus: { status: 'OK' } },
      method: 'GET',
      path: '/api/qualitygates/project_status',
      query: { projectKey: 'acme_web' },
      headers,
      output: (items) => expect(items[0].json).toMatchObject({ status: 'OK' }),
    });
  });
});
