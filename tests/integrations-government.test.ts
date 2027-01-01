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
    id: 'wf_government',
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
}

function captureFetch(handler: () => unknown) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const raw = init.headers as Record<string, string>;
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = value;
    }
    calls.push({ url: String(input), method: (init?.method ?? 'GET').toUpperCase(), headers });
    const body = handler();
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Government integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

interface Case {
  type: string;
  operation: string;
  config?: Record<string, unknown>;
  url: string;
  query?: Record<string, string>;
  absentQuery?: string[];
  body: unknown;
}

const CASES: Case[] = [
  // Federal Register
  {
    type: 'app.federal-register',
    operation: 'documents',
    config: { searchTerm: 'privacy', perPage: 5, page: 2 },
    url: 'https://www.federalregister.gov/api/v1/documents.json',
    query: { 'conditions[term]': 'privacy', per_page: '5', page: '2' },
    body: { results: [{ title: 'Rule A' }, { title: 'Rule B' }] },
  },
  {
    type: 'app.federal-register',
    operation: 'agencies',
    url: 'https://www.federalregister.gov/api/v1/agencies.json',
    body: [{ name: 'EPA', slug: 'epa' }, { name: 'FCC', slug: 'fcc' }],
  },
  {
    type: 'app.federal-register',
    operation: 'publicInspection',
    url: 'https://www.federalregister.gov/api/v1/public-inspection-documents/current.json',
    body: { results: [{ document_number: '2026-1' }] },
  },
  // Regulations.gov
  {
    type: 'app.regulations-gov',
    operation: 'documents',
    config: { token: 'reg-key', searchTerm: 'water', agencyId: 'EPA', pageSize: 10 },
    url: 'https://api.regulations.gov/v4/documents',
    query: { api_key: 'reg-key', 'filter[searchTerm]': 'water', 'filter[agencyId]': 'EPA', 'page[size]': '10' },
    body: { data: [{ id: 'FDA-1' }] },
  },
  {
    type: 'app.regulations-gov',
    operation: 'document',
    config: { token: 'reg-key', documentId: 'FDA-2009-N-0501-0012' },
    url: 'https://api.regulations.gov/v4/documents/FDA-2009-N-0501-0012',
    query: { api_key: 'reg-key' },
    body: { data: { id: 'FDA-2009-N-0501-0012', title: 'Water rule' } },
  },
  {
    type: 'app.regulations-gov',
    operation: 'comments',
    config: { token: 'reg-key', searchTerm: 'water', pageSize: 5 },
    url: 'https://api.regulations.gov/v4/comments',
    query: { api_key: 'reg-key', 'filter[searchTerm]': 'water', 'page[size]': '5' },
    body: { data: [{ id: 'c1' }] },
  },
  // World Bank
  {
    type: 'app.world-bank',
    operation: 'indicator',
    config: { country: 'USA', indicator: 'NY.GDP.MKTP.CD', date: '2020:2022', perPage: 5 },
    url: 'https://api.worldbank.org/v2/country/USA/indicator/NY.GDP.MKTP.CD',
    query: { format: 'json', date: '2020:2022', per_page: '5' },
    body: [{ page: 1 }, [{ value: 100 }]],
  },
  {
    type: 'app.world-bank',
    operation: 'countries',
    config: { perPage: 10 },
    url: 'https://api.worldbank.org/v2/country',
    query: { format: 'json', per_page: '10' },
    body: [{ page: 1 }, []],
  },
  {
    type: 'app.world-bank',
    operation: 'indicators',
    config: { perPage: 10 },
    url: 'https://api.worldbank.org/v2/indicator',
    query: { format: 'json', per_page: '10' },
    body: [{ page: 1 }, []],
  },
  // UK Police
  {
    type: 'app.uk-police',
    operation: 'streetCrimes',
    config: { lat: '52.629729', lng: '-1.131592', date: '2025-01' },
    url: 'https://data.police.uk/api/crimes-street/all-crime',
    query: { lat: '52.629729', lng: '-1.131592', date: '2025-01' },
    body: [{ category: 'burglary', id: 1 }],
  },
  {
    type: 'app.uk-police',
    operation: 'forces',
    url: 'https://data.police.uk/api/forces',
    body: [{ id: 'leicestershire', name: 'Leicestershire' }],
  },
  {
    type: 'app.uk-police',
    operation: 'neighbourhoods',
    config: { forceId: 'leicestershire' },
    url: 'https://data.police.uk/api/forces/leicestershire/neighbourhoods',
    body: [{ id: 'x1' }],
  },
  // Census
  {
    type: 'app.census',
    operation: 'acs5',
    config: { acsGet: 'NAME,B01003_001E', acsFor: 'state:*', token: 'census-key' },
    url: 'https://api.census.gov/data/2023/acs/acs5',
    query: { get: 'NAME,B01003_001E', for: 'state:*', key: 'census-key' },
    body: [['NAME', 'B01003_001E', 'state'], ['Alabama', '5108468', '01']],
  },
  {
    type: 'app.census',
    operation: 'variables',
    url: 'https://api.census.gov/data/2023/acs/acs5/variables.json',
    body: { variables: { B01003_001E: { label: 'Total' } } },
  },
  {
    type: 'app.census',
    operation: 'decennial',
    config: { decGet: 'NAME,P1_001N', decFor: 'state:*', token: '' },
    url: 'https://api.census.gov/data/2020/dec/pl',
    query: { get: 'NAME,P1_001N', for: 'state:*' },
    absentQuery: ['key'],
    body: [['NAME', 'P1_001N', 'state'], ['Alabama', '5024279', '01']],
  },
  // Congress.gov
  {
    type: 'app.congress-gov',
    operation: 'bills',
    config: { token: 'cg-key', limit: 5, offset: 10 },
    url: 'https://api.congress.gov/v3/bill',
    query: { api_key: 'cg-key', limit: '5', offset: '10', format: 'json' },
    body: { bills: [{ number: '1' }] },
  },
  {
    type: 'app.congress-gov',
    operation: 'members',
    config: { token: 'cg-key', limit: 5, offset: 0 },
    url: 'https://api.congress.gov/v3/member',
    query: { api_key: 'cg-key', limit: '5', offset: '0', format: 'json' },
    body: { members: [{ bioguideId: 'A000001' }] },
  },
  {
    type: 'app.congress-gov',
    operation: 'bill',
    config: { token: 'cg-key', congress: '118', billType: 'hr', billNumber: '1' },
    url: 'https://api.congress.gov/v3/bill/118/hr/1',
    query: { api_key: 'cg-key', format: 'json' },
    body: { bill: { title: 'Test bill' } },
  },
  // OpenFEC
  {
    type: 'app.open-fec',
    operation: 'candidates',
    config: { token: 'DEMO_KEY', name: 'Smith', perPage: 5 },
    url: 'https://api.open.fec.gov/v1/candidates/',
    query: { api_key: 'DEMO_KEY', q: 'Smith', per_page: '5' },
    body: { results: [{ candidate_id: 'P1' }] },
  },
  {
    type: 'app.open-fec',
    operation: 'committees',
    config: { token: 'DEMO_KEY', name: 'ActBlue', perPage: 5 },
    url: 'https://api.open.fec.gov/v1/committees/',
    query: { api_key: 'DEMO_KEY', q: 'ActBlue', per_page: '5' },
    body: { results: [{ committee_id: 'C1' }] },
  },
  {
    type: 'app.open-fec',
    operation: 'filings',
    config: { token: 'DEMO_KEY', perPage: 10, committeeId: 'C00000001' },
    url: 'https://api.open.fec.gov/v1/filings/',
    query: { api_key: 'DEMO_KEY', per_page: '10', committee_id: 'C00000001' },
    body: { results: [{ filing_id: 1 }] },
  },
  // GDELT
  {
    type: 'app.gdelt',
    operation: 'docSearch',
    config: { query: '"climate"', maxRecords: 10, timespan: '24h' },
    url: 'https://api.gdeltproject.org/api/v2/doc/doc',
    query: { query: '"climate"', maxrecords: '10', timespan: '24h', mode: 'ArtList', format: 'json' },
    body: { articles: [{ title: 'A', url: 'https://example.test/a' }] },
  },
  {
    type: 'app.gdelt',
    operation: 'geoSearch',
    config: { query: 'flood', maxPoints: 25 },
    url: 'https://api.gdeltproject.org/api/v2/geo/geo',
    query: { query: 'flood', maxpoints: '25', mode: 'PointData', format: 'geojson' },
    body: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'X' } }] },
  },
];

describe('government integrations', () => {
  it('covers every operation of every service', () => {
    const covered = new Set(CASES.map((entry) => `${entry.type}.${entry.operation}`));
    for (const type of [
      'app.federal-register',
      'app.regulations-gov',
      'app.world-bank',
      'app.uk-police',
      'app.census',
      'app.congress-gov',
      'app.open-fec',
      'app.gdelt',
    ]) {
      const def = getNodeType(type);
      expect(def, type).toBeDefined();
      for (const field of def?.fields ?? []) {
        expect(Object.prototype.hasOwnProperty.call(def?.defaults ?? {}, field.key), `${type}.${field.key} default`).toBe(true);
      }
      // Every operation is exercised below; the catalog carries the list.
      const operationKeys = def?.fields.find((field) => field.key === 'operation')?.options?.map((option) => option.value) ?? [];
      expect(operationKeys.length, `${type} operations`).toBeGreaterThanOrEqual(2);
      const testedOps = CASES.filter((entry) => entry.type === type).map((entry) => entry.operation).sort();
      expect(testedOps, `${type} tested operations`).toEqual([...operationKeys].sort());
    }
    for (const entry of CASES) expect(covered.has(`${entry.type}.${entry.operation}`)).toBe(true);
    expect(covered.size).toBe(CASES.length);
  });

  it.each(CASES)('$type $operation sends the right request', async (entry) => {
    const { calls, fetchImpl } = captureFetch(() => entry.body);
    const execution = await runIntegrationNode(
      entry.type,
      { operation: entry.operation, ...entry.config },
      fetchImpl,
    );
    expect(execution.status, execution.error).toBe('success');
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call.method).toBe('GET');
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe(entry.url);
    for (const [name, value] of Object.entries(entry.query ?? {})) {
      expect(url.searchParams.get(name), `${entry.type}.${entry.operation} query ${name}`).toBe(value);
    }
    for (const name of entry.absentQuery ?? []) {
      expect(url.searchParams.has(name), `${entry.type}.${entry.operation} should not send ${name}`).toBe(false);
    }
    expect(call.headers.accept).toBe('application/json');
    expect(stepOutput(execution, entry.type).status).toBe('success');
  });

  it('shapes list and detail responses into one item per record', async () => {
    const federal = captureFetch(() => ({ results: [{ title: 'Rule A' }, { title: 'Rule B' }] }));
    const docs = await runIntegrationNode('app.federal-register', { operation: 'documents' }, federal.fetchImpl);
    expect(stepOutput(docs, 'app.federal-register').output.main?.map((item) => item.json.title)).toEqual(['Rule A', 'Rule B']);

    const agencies = captureFetch(() => [{ name: 'EPA' }, { name: 'FCC' }]);
    const agencyRun = await runIntegrationNode('app.federal-register', { operation: 'agencies' }, agencies.fetchImpl);
    expect(stepOutput(agencyRun, 'app.federal-register').output.main?.map((item) => item.json.name)).toEqual(['EPA', 'FCC']);

    const regs = captureFetch(() => ({ data: { id: 'FDA-1', title: 'Water rule' } }));
    const detail = await runIntegrationNode(
      'app.regulations-gov',
      { operation: 'document', token: 'reg-key', documentId: 'FDA-1' },
      regs.fetchImpl,
    );
    expect(stepOutput(detail, 'app.regulations-gov').output.main?.[0].json).toMatchObject({
      id: 'FDA-1',
      title: 'Water rule',
      _http: { statusCode: 200 },
    });

    const crimes = captureFetch(() => [{ category: 'burglary' }, { category: 'theft' }]);
    const crimeRun = await runIntegrationNode('app.uk-police', { operation: 'streetCrimes' }, crimes.fetchImpl);
    expect(stepOutput(crimeRun, 'app.uk-police').output.main?.map((item) => item.json.category)).toEqual([
      'burglary',
      'theft',
    ]);

    const fec = captureFetch(() => ({ results: [{ candidate_id: 'P1' }, { candidate_id: 'P2' }] }));
    const fecRun = await runIntegrationNode('app.open-fec', { operation: 'candidates', token: 'DEMO_KEY' }, fec.fetchImpl);
    expect(stepOutput(fecRun, 'app.open-fec').output.main?.map((item) => item.json.candidate_id)).toEqual(['P1', 'P2']);

    const gdelt = captureFetch(() => ({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { name: 'A' } }, { type: 'Feature', properties: { name: 'B' } }],
    }));
    const gdeltRun = await runIntegrationNode('app.gdelt', { operation: 'geoSearch' }, gdelt.fetchImpl);
    expect(stepOutput(gdeltRun, 'app.gdelt').output.main?.map((item) => item.json.properties)).toEqual([
      { name: 'A' },
      { name: 'B' },
    ]);
  });
});
