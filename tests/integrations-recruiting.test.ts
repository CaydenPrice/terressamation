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

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  settings: WorkflowSettings = {},
): Workflow {
  return {
    id: 'wf_recruiting',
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

function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Recruiting integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

function stepJson(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string, index = 0) {
  const step = execution.steps.find((entry) => entry.nodeType === type);
  if (!step) throw new Error(`Missing step for ${type}`);
  return step.output.main?.[index]?.json as Record<string, unknown>;
}

describe('executeIntegration: recruiting and HR apps', () => {
  it('lists and reads Greenhouse board jobs without auth', async () => {
    const listed = captureFetch(() =>
      jsonResponse({ jobs: [{ id: 8172510, title: 'Abuse Investigator', location: { name: 'Seattle' } }], meta: { total: 1 } }),
    );
    const listRun = await runIntegrationNode(
      'app.greenhouse',
      { operation: 'listJobs', boardToken: 'stripe', content: true },
      listed.fetchImpl,
    );
    expect(listRun.status).toBe('success');
    const listUrl = new URL(listed.calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe(
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
    );
    expect(listUrl.searchParams.get('content')).toBe('true');
    expect(listed.calls[0].method).toBe('GET');
    expect(listed.calls[0].headers.authorization).toBeUndefined();
    expect(stepJson(listRun, 'app.greenhouse').title).toBe('Abuse Investigator');

    const got = captureFetch(() =>
      jsonResponse({ id: 8172510, title: 'Abuse Investigator', absolute_url: 'https://boards.greenhouse.io/' }),
    );
    const getRun = await runIntegrationNode(
      'app.greenhouse',
      { operation: 'getJob', boardToken: 'stripe', jobId: '8172510' },
      got.fetchImpl,
    );
    expect(getRun.status).toBe('success');
    expect(got.calls[0].url).toBe('https://boards-api.greenhouse.io/v1/boards/stripe/jobs/8172510');
    expect(stepJson(getRun, 'app.greenhouse').title).toBe('Abuse Investigator');
  });

  it('lists and reads Lever postings in JSON mode without auth', async () => {
    const listed = captureFetch(() => jsonResponse([{ id: 'p1', text: 'Administrative Business Partner' }]));
    const listRun = await runIntegrationNode(
      'app.lever',
      { operation: 'listPostings', company: 'palantir', limit: 2, skip: 0 },
      listed.fetchImpl,
    );
    expect(listRun.status).toBe('success');
    const url = new URL(listed.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.lever.co/v0/postings/palantir');
    expect(url.searchParams.get('mode')).toBe('json');
    expect(url.searchParams.get('limit')).toBe('2');
    expect(url.searchParams.get('skip')).toBe('0');
    expect(listed.calls[0].headers.authorization).toBeUndefined();
    expect(stepJson(listRun, 'app.lever').text).toBe('Administrative Business Partner');

    const got = captureFetch(() => jsonResponse({ id: 'p1', text: 'Administrative Business Partner' }));
    const getRun = await runIntegrationNode(
      'app.lever',
      { operation: 'getPosting', company: 'palantir', postingId: 'p1' },
      got.fetchImpl,
    );
    expect(getRun.status).toBe('success');
    expect(got.calls[0].url).toBe('https://api.lever.co/v0/postings/palantir/p1');
    expect(stepJson(getRun, 'app.lever').text).toBe('Administrative Business Partner');
  });

  it('runs Workable jobs and candidates with bearer auth and the account subdomain', async () => {
    const listed = captureFetch(() => jsonResponse({ jobs: [{ shortcode: 'ABC123', title: 'Designer' }] }));
    const listRun = await runIntegrationNode(
      'app.workable',
      { operation: 'listJobs', subdomain: 'acme', token: 'wk-token', state: 'published', limit: 5 },
      listed.fetchImpl,
    );
    expect(listRun.status).toBe('success');
    const url = new URL(listed.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://acme.workable.com/spi/v3/jobs');
    expect(url.searchParams.get('state')).toBe('published');
    expect(url.searchParams.get('limit')).toBe('5');
    expect(listed.calls[0].headers.authorization).toBe('Bearer wk-token');
    expect(stepJson(listRun, 'app.workable').title).toBe('Designer');

    const got = captureFetch(() => jsonResponse({ shortcode: 'ABC123', title: 'Designer' }));
    const getRun = await runIntegrationNode(
      'app.workable',
      { operation: 'getJob', subdomain: 'acme', token: 'wk-token', shortcode: 'ABC123' },
      got.fetchImpl,
    );
    expect(getRun.status).toBe('success');
    expect(got.calls[0].url).toBe('https://acme.workable.com/spi/v3/jobs/ABC123');
    expect(stepJson(getRun, 'app.workable').title).toBe('Designer');

    const candidates = captureFetch(() =>
      jsonResponse({ candidates: [{ id: 'c1', name: 'Ada Lovelace', email: 'ada@example.com' }] }),
    );
    const candidateRun = await runIntegrationNode(
      'app.workable',
      {
        operation: 'listCandidates',
        subdomain: 'acme',
        token: 'wk-token',
        shortcode: 'ABC123',
        limit: 10,
        email: 'ada@example.com',
      },
      candidates.fetchImpl,
    );
    expect(candidateRun.status).toBe('success');
    const candidateUrl = new URL(candidates.calls[0].url);
    expect(candidateUrl.origin + candidateUrl.pathname).toBe(
      'https://acme.workable.com/spi/v3/jobs/ABC123/candidates',
    );
    expect(candidateUrl.searchParams.get('limit')).toBe('10');
    expect(candidateUrl.searchParams.get('email')).toBe('ada@example.com');
    expect(candidates.calls[0].headers.authorization).toBe('Bearer wk-token');
    expect(stepJson(candidateRun, 'app.workable').name).toBe('Ada Lovelace');
  });

  it('rejects Workable requests when the account subdomain is still the placeholder', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({ jobs: [] }));
    const execution = await runIntegrationNode(
      'app.workable',
      { operation: 'listJobs', subdomain: 'your-subdomain', token: 'wk-token' },
      fetchImpl,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/placeholder URL|Account subdomain/i);
  });

  it('runs Recruitee offers and candidates with bearer auth', async () => {
    const offers = captureFetch(() =>
      jsonResponse({ offers: [{ id: 1853589, title: 'Example offer', status: 'published' }] }),
    );
    const offersRun = await runIntegrationNode(
      'app.recruitee',
      { operation: 'listOffers', companyId: 'acme', token: 'rt-token' },
      offers.fetchImpl,
    );
    expect(offersRun.status).toBe('success');
    expect(offers.calls[0].url).toBe('https://api.recruitee.com/c/acme/offers');
    expect(offers.calls[0].headers.authorization).toBe('Bearer rt-token');
    expect(stepJson(offersRun, 'app.recruitee').title).toBe('Example offer');

    const offer = captureFetch(() => jsonResponse({ offer: { id: 1853589, title: 'Example offer' } }));
    const offerRun = await runIntegrationNode(
      'app.recruitee',
      { operation: 'getOffer', companyId: 'acme', token: 'rt-token', offerId: '1853589' },
      offer.fetchImpl,
    );
    expect(offerRun.status).toBe('success');
    expect(offer.calls[0].url).toBe('https://api.recruitee.com/c/acme/offers/1853589');
    expect((stepJson(offerRun, 'app.recruitee').offer as { title?: string }).title).toBe('Example offer');

    const candidates = captureFetch(() =>
      jsonResponse({ candidates: [{ id: 28057517, name: 'Jane Smith', emails: ['jane@example.com'] }] }),
    );
    const candidateRun = await runIntegrationNode(
      'app.recruitee',
      { operation: 'listCandidates', companyId: 'acme', token: 'rt-token', limit: 25, offset: 0 },
      candidates.fetchImpl,
    );
    expect(candidateRun.status).toBe('success');
    const candidateUrl = new URL(candidates.calls[0].url);
    expect(candidateUrl.origin + candidateUrl.pathname).toBe('https://api.recruitee.com/c/acme/candidates');
    expect(candidateUrl.searchParams.get('limit')).toBe('25');
    expect(candidateUrl.searchParams.get('offset')).toBe('0');
    expect(stepJson(candidateRun, 'app.recruitee').name).toBe('Jane Smith');
  });

  it('runs BambooHR directory, employee, and time off calls with basic auth', async () => {
    const base = {
      companyUrl: 'https://acme.bamboohr.com',
      username: 'bamboo-api-key',
      password: 'x',
    };
    const directory = captureFetch(() =>
      jsonResponse({ fields: [{ id: 'displayName' }], employees: [{ id: '1', displayName: 'Ada Lovelace' }] }),
    );
    const directoryRun = await runIntegrationNode(
      'app.bamboohr',
      { ...base, operation: 'employeeDirectory' },
      directory.fetchImpl,
    );
    expect(directoryRun.status).toBe('success');
    expect(directory.calls[0].url).toBe('https://acme.bamboohr.com/api/v1/employees/directory');
    expect(directory.calls[0].headers.authorization).toBe(
      `Basic ${Buffer.from('bamboo-api-key:x').toString('base64')}`,
    );
    expect(stepJson(directoryRun, 'app.bamboohr').displayName).toBe('Ada Lovelace');

    const employee = captureFetch(() => jsonResponse({ id: '5', displayName: 'Grace Hopper' }));
    const employeeRun = await runIntegrationNode(
      'app.bamboohr',
      { ...base, operation: 'getEmployee', employeeId: '5' },
      employee.fetchImpl,
    );
    expect(employeeRun.status).toBe('success');
    expect(employee.calls[0].url).toBe('https://acme.bamboohr.com/api/v1/employees/5');
    expect(stepJson(employeeRun, 'app.bamboohr').displayName).toBe('Grace Hopper');

    const requests = captureFetch(() => jsonResponse([{ id: '9', employeeId: '5', status: 'approved' }]));
    const requestRun = await runIntegrationNode(
      'app.bamboohr',
      { ...base, operation: 'listTimeOffRequests', start: '2026-01-01', end: '2026-12-31' },
      requests.fetchImpl,
    );
    expect(requestRun.status).toBe('success');
    const requestUrl = new URL(requests.calls[0].url);
    expect(requestUrl.origin + requestUrl.pathname).toBe('https://acme.bamboohr.com/api/v1/time_off/requests');
    expect(requestUrl.searchParams.get('start')).toBe('2026-01-01');
    expect(requestUrl.searchParams.get('end')).toBe('2026-12-31');
    expect(stepJson(requestRun, 'app.bamboohr').status).toBe('approved');
  });

  it('requires the BambooHR company URL before it sends a request', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode(
      'app.bamboohr',
      { operation: 'employeeDirectory', companyUrl: '', username: 'key', password: 'x' },
      fetchImpl,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Company URL/i);
    expect(calls).toHaveLength(0);
  });

  it('runs Personio employees, time offs, and time off types with bearer auth', async () => {
    const employees = captureFetch(() =>
      jsonResponse({ success: true, data: [{ type: 'Employee', attributes: { id: { value: 1 } } }] }),
    );
    const employeesRun = await runIntegrationNode(
      'app.personio',
      { operation: 'listEmployees', token: 'p-token', limit: 25, offset: 0 },
      employees.fetchImpl,
    );
    expect(employeesRun.status).toBe('success');
    const employeeUrl = new URL(employees.calls[0].url);
    expect(employeeUrl.origin + employeeUrl.pathname).toBe('https://api.personio.de/v1/company/employees');
    expect(employeeUrl.searchParams.get('limit')).toBe('25');
    expect(employeeUrl.searchParams.get('offset')).toBe('0');
    expect(employees.calls[0].headers.authorization).toBe('Bearer p-token');
    expect(stepJson(employeesRun, 'app.personio').type).toBe('Employee');

    const timeOffs = captureFetch(() =>
      jsonResponse({ success: true, data: [{ id: 1, employee_id: 123, type: 'Vacation' }] }),
    );
    const timeOffsRun = await runIntegrationNode(
      'app.personio',
      {
        operation: 'listTimeOffs',
        token: 'p-token',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        limit: 10,
        offset: 0,
      },
      timeOffs.fetchImpl,
    );
    expect(timeOffsRun.status).toBe('success');
    const timeOffUrl = new URL(timeOffs.calls[0].url);
    expect(timeOffUrl.origin + timeOffUrl.pathname).toBe('https://api.personio.de/v1/company/time-offs');
    expect(timeOffUrl.searchParams.get('start_date')).toBe('2026-01-01');
    expect(timeOffUrl.searchParams.get('end_date')).toBe('2026-12-31');
    expect(timeOffUrl.searchParams.get('limit')).toBe('10');
    expect(stepJson(timeOffsRun, 'app.personio').type).toBe('Vacation');

    const types = captureFetch(() => jsonResponse({ success: true, data: [{ id: 1, name: 'Vacation' }] }));
    const typesRun = await runIntegrationNode(
      'app.personio',
      { operation: 'listTimeOffTypes', token: 'p-token' },
      types.fetchImpl,
    );
    expect(typesRun.status).toBe('success');
    expect(types.calls[0].url).toBe('https://api.personio.de/v1/company/time-off-types');
    expect(stepJson(typesRun, 'app.personio').name).toBe('Vacation');
  });

  it('runs Factorial employees and leaves with the x-api-key header', async () => {
    const employees = captureFetch(() =>
      jsonResponse({ data: [{ id: 1, full_name: 'Ada Lovelace' }], meta: { total: 1 } }),
    );
    const employeesRun = await runIntegrationNode(
      'app.factorial',
      { operation: 'listEmployees', token: 'f-key', limit: 10, page: 1, onlyActive: true },
      employees.fetchImpl,
    );
    expect(employeesRun.status).toBe('success');
    const employeeUrl = new URL(employees.calls[0].url);
    expect(employeeUrl.origin + employeeUrl.pathname).toBe(
      'https://api.factorialhr.com/api/2026-10-01/resources/employees/employees',
    );
    expect(employeeUrl.searchParams.get('limit')).toBe('10');
    expect(employeeUrl.searchParams.get('page')).toBe('1');
    expect(employeeUrl.searchParams.get('only_active')).toBe('true');
    expect(employees.calls[0].headers['x-api-key']).toBe('f-key');
    expect(stepJson(employeesRun, 'app.factorial').full_name).toBe('Ada Lovelace');

    const employee = captureFetch(() => jsonResponse({ data: { id: 42, full_name: 'Grace Hopper' } }));
    const employeeRun = await runIntegrationNode(
      'app.factorial',
      { operation: 'getEmployee', token: 'f-key', employeeId: '42' },
      employee.fetchImpl,
    );
    expect(employeeRun.status).toBe('success');
    expect(employee.calls[0].url).toBe(
      'https://api.factorialhr.com/api/2026-10-01/resources/employees/employees/42',
    );
    expect((stepJson(employeeRun, 'app.factorial').data as { full_name?: string }).full_name).toBe('Grace Hopper');

    const leaves = captureFetch(() => jsonResponse({ data: [{ id: 9, status: 'approved' }] }));
    const leavesRun = await runIntegrationNode(
      'app.factorial',
      { operation: 'listLeaves', token: 'f-key', limit: 5, page: 1 },
      leaves.fetchImpl,
    );
    expect(leavesRun.status).toBe('success');
    const leavesUrl = new URL(leaves.calls[0].url);
    expect(leavesUrl.origin + leavesUrl.pathname).toBe(
      'https://api.factorialhr.com/api/2026-10-01/resources/timeoff/leaves',
    );
    expect(leavesUrl.searchParams.get('limit')).toBe('5');
    expect(stepJson(leavesRun, 'app.factorial').status).toBe('approved');
  });

  it('lists and reads SmartRecruiters postings without auth', async () => {
    const listed = captureFetch(() =>
      jsonResponse({ offset: 0, limit: 20, totalFound: 1, content: [{ id: '75551135', name: 'Director' }] }),
    );
    const listRun = await runIntegrationNode(
      'app.smartrecruiters',
      {
        operation: 'listPostings',
        companyIdentifier: 'acme',
        query: 'director',
        limit: 2,
        offset: 0,
        country: 'us',
        city: 'Austin',
      },
      listed.fetchImpl,
    );
    expect(listRun.status).toBe('success');
    const url = new URL(listed.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.smartrecruiters.com/v1/companies/acme/postings');
    expect(url.searchParams.get('q')).toBe('director');
    expect(url.searchParams.get('limit')).toBe('2');
    expect(url.searchParams.get('offset')).toBe('0');
    expect(url.searchParams.get('country')).toBe('us');
    expect(url.searchParams.get('city')).toBe('Austin');
    expect(listed.calls[0].headers.authorization).toBeUndefined();
    expect(stepJson(listRun, 'app.smartrecruiters').name).toBe('Director');

    const got = captureFetch(() => jsonResponse({ id: '75551135', name: 'Director' }));
    const getRun = await runIntegrationNode(
      'app.smartrecruiters',
      { operation: 'getPosting', companyIdentifier: 'acme', postingId: '75551135' },
      got.fetchImpl,
    );
    expect(getRun.status).toBe('success');
    expect(got.calls[0].url).toBe('https://api.smartrecruiters.com/v1/companies/acme/postings/75551135');
    expect(stepJson(getRun, 'app.smartrecruiters').name).toBe('Director');
  });
});
