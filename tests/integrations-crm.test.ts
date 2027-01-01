import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { CRM_INTEGRATIONS } from '../shared/integrations/crm';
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
    id: 'wf_integration_crm',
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
  return step;
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const triggerData = { name: 'Ada' };
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('CRM integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

interface Case {
  name: string;
  type: string;
  config: Record<string, unknown>;
  response: unknown;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  verify?: (items: Record<string, unknown>[]) => void;
}

async function runCase(tc: Case) {
  const { calls, fetchImpl } = captureFetch(() => jsonResponse(tc.response));
  const execution = await runIntegrationNode(tc.type, tc.config, fetchImpl);
  expect(execution.status, String(execution.error ?? '')).toBe('success');
  expect(calls).toHaveLength(1);
  const call = calls[0];
  expect(call.method).toBe(tc.method);
  expect(call.url).toBe(tc.url);
  for (const [name, value] of Object.entries(tc.headers)) {
    expect(call.headers[name.toLowerCase()], `${tc.name} header ${name}`).toBe(value);
  }
  if (tc.body !== undefined) expect(JSON.parse(call.body ?? '{}')).toEqual(tc.body);
  const output = stepOutput(execution, tc.type).output.main ?? [];
  const items = output.map((item) => item.json as Record<string, unknown>);
  tc.verify?.(items);
}

const PIPEDRIVE_BASE = 'https://acme.pipedrive.com/api/v2';
const FRESHSALES_BASE = 'https://acme.myfreshworks.com/crm/sales/api';

const CASES: Case[] = [
  /* ------------------------------- Pipedrive ------------------------------ */
  {
    name: 'Pipedrive list deals',
    type: 'app.pipedrive',
    config: { operation: 'listDeals', token: 'pd-token', companyDomain: 'acme', limit: 5 },
    response: { success: true, data: [{ id: 1, title: 'A' }, { id: 2, title: 'B' }] },
    method: 'GET',
    url: `${PIPEDRIVE_BASE}/deals?limit=5`,
    headers: { 'x-api-token': 'pd-token' },
    verify: (items) => {
      expect(items).toHaveLength(2);
      expect(items.map((item) => item.title)).toEqual(['A', 'B']);
    },
  },
  {
    name: 'Pipedrive create deal',
    type: 'app.pipedrive',
    config: {
      operation: 'createDeal',
      token: 'pd-token',
      companyDomain: 'acme',
      title: 'Big deal',
      value: 1200,
      currency: 'EUR',
    },
    response: { success: true, data: { id: 9, title: 'Big deal' } },
    method: 'POST',
    url: `${PIPEDRIVE_BASE}/deals`,
    headers: { 'x-api-token': 'pd-token', 'content-type': 'application/json' },
    body: { title: 'Big deal', value: 1200, currency: 'EUR' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(9);
    },
  },
  {
    name: 'Pipedrive list people',
    type: 'app.pipedrive',
    config: { operation: 'listPersons', token: 'pd-token', companyDomain: 'acme', limit: 3 },
    response: { success: true, data: [{ id: 3, name: 'Ada' }] },
    method: 'GET',
    url: `${PIPEDRIVE_BASE}/persons?limit=3`,
    headers: { 'x-api-token': 'pd-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe('Ada');
    },
  },

  /* ------------------------------- Zoho CRM ------------------------------- */
  {
    name: 'Zoho CRM list leads',
    type: 'app.zoho-crm',
    config: {
      operation: 'listLeads',
      token: 'Zoho-oauthtoken zoho-token',
      perPage: 5,
      page: 2,
    },
    response: { data: [{ id: '1', Last_Name: 'Lovelace' }] },
    method: 'GET',
    url: 'https://www.zohoapis.com/crm/v2/Leads?per_page=5&page=2',
    headers: { authorization: 'Zoho-oauthtoken zoho-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].Last_Name).toBe('Lovelace');
    },
  },
  {
    name: 'Zoho CRM create lead',
    type: 'app.zoho-crm',
    config: {
      operation: 'createLead',
      token: 'Zoho-oauthtoken zoho-token',
      lastName: 'Lovelace',
      firstName: 'Ada',
      email: 'ada@example.com',
      phone: '+15550100',
    },
    response: { data: [{ code: 'SUCCESS', details: { id: '9' } }] },
    method: 'POST',
    url: 'https://www.zohoapis.com/crm/v2/Leads',
    headers: { authorization: 'Zoho-oauthtoken zoho-token', 'content-type': 'application/json' },
    body: {
      data: [{ Last_Name: 'Lovelace', First_Name: 'Ada', Email: 'ada@example.com', Phone: '+15550100' }],
    },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].code).toBe('SUCCESS');
    },
  },
  {
    name: 'Zoho CRM list contacts',
    type: 'app.zoho-crm',
    config: { operation: 'listContacts', token: 'Zoho-oauthtoken zoho-token', perPage: 5, page: 1 },
    response: { data: [{ id: 'c1', Last_Name: 'Hopper' }] },
    method: 'GET',
    url: 'https://www.zohoapis.com/crm/v2/Contacts?per_page=5&page=1',
    headers: { authorization: 'Zoho-oauthtoken zoho-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe('c1');
    },
  },
  {
    name: 'Zoho CRM create contact',
    type: 'app.zoho-crm',
    config: {
      operation: 'createContact',
      token: 'Zoho-oauthtoken zoho-token',
      lastName: 'Hopper',
      firstName: 'Grace',
      email: 'grace@example.com',
      phone: '',
    },
    response: { data: [{ code: 'SUCCESS', details: { id: 'c2' } }] },
    method: 'POST',
    url: 'https://www.zohoapis.com/crm/v2/Contacts',
    headers: { authorization: 'Zoho-oauthtoken zoho-token', 'content-type': 'application/json' },
    body: { data: [{ Last_Name: 'Hopper', First_Name: 'Grace', Email: 'grace@example.com' }] },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].code).toBe('SUCCESS');
    },
  },

  /* ------------------------------ Salesflare ------------------------------ */
  {
    name: 'Salesflare list contacts',
    type: 'app.salesflare',
    config: { operation: 'listContacts', token: 'sf-token', email: 'ada@example.com', search: 'Ada', limit: 5 },
    response: [{ id: 1, name: 'Ada' }],
    method: 'GET',
    url: 'https://api.salesflare.com/contacts?email=ada%40example.com&name=Ada&limit=5',
    headers: { authorization: 'Bearer sf-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe('Ada');
    },
  },
  {
    name: 'Salesflare create contact',
    type: 'app.salesflare',
    config: {
      operation: 'createContact',
      token: 'sf-token',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phoneNumber: '+15550100',
    },
    response: { id: 5, name: 'Ada Lovelace' },
    method: 'POST',
    url: 'https://api.salesflare.com/contacts',
    headers: { authorization: 'Bearer sf-token', 'content-type': 'application/json' },
    body: { name: 'Ada Lovelace', email: 'ada@example.com', phone_number: '+15550100' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(5);
    },
  },
  {
    name: 'Salesflare list opportunities',
    type: 'app.salesflare',
    config: { operation: 'listOpportunities', token: 'sf-token', limit: 2 },
    response: [{ id: 7, title: 'Deal' }],
    method: 'GET',
    url: 'https://api.salesflare.com/opportunities?limit=2',
    headers: { authorization: 'Bearer sf-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].title).toBe('Deal');
    },
  },
  {
    name: 'Salesflare list accounts',
    type: 'app.salesflare',
    config: { operation: 'listAccounts', token: 'sf-token', limit: 4 },
    response: [{ id: 8, name: 'Acme' }],
    method: 'GET',
    url: 'https://api.salesflare.com/accounts?limit=4',
    headers: { authorization: 'Bearer sf-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe('Acme');
    },
  },

  /* -------------------------------- Attio --------------------------------- */
  {
    name: 'Attio query records',
    type: 'app.attio',
    config: { operation: 'queryRecords', token: 'attio-token', object: 'people', limit: 10 },
    response: { data: [{ id: { record_id: 'r1' }, values: { name: 'Ada' } }] },
    method: 'POST',
    url: 'https://api.attio.com/v2/objects/people/records/query',
    headers: { authorization: 'Bearer attio-token', 'content-type': 'application/json' },
    body: { limit: 10 },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toEqual({ record_id: 'r1' });
    },
  },
  {
    name: 'Attio create record',
    type: 'app.attio',
    config: {
      operation: 'createRecord',
      token: 'attio-token',
      object: 'people',
      values: '{"name":"Ada"}',
    },
    response: { data: { id: { record_id: 'r2' } } },
    method: 'POST',
    url: 'https://api.attio.com/v2/objects/people/records',
    headers: { authorization: 'Bearer attio-token', 'content-type': 'application/json' },
    body: { data: { values: { name: 'Ada' } } },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toEqual({ record_id: 'r2' });
    },
  },
  {
    name: 'Attio list people',
    type: 'app.attio',
    config: { operation: 'listPeople', token: 'attio-token', limit: 5 },
    response: { data: [{ id: { record_id: 'p1' } }] },
    method: 'POST',
    url: 'https://api.attio.com/v2/objects/people/records/query',
    headers: { authorization: 'Bearer attio-token', 'content-type': 'application/json' },
    body: { limit: 5 },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toEqual({ record_id: 'p1' });
    },
  },
  {
    name: 'Attio list companies',
    type: 'app.attio',
    config: { operation: 'listCompanies', token: 'attio-token', limit: 5 },
    response: { data: [{ id: { record_id: 'c1' } }] },
    method: 'POST',
    url: 'https://api.attio.com/v2/objects/companies/records/query',
    headers: { authorization: 'Bearer attio-token', 'content-type': 'application/json' },
    body: { limit: 5 },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toEqual({ record_id: 'c1' });
    },
  },

  /* -------------------------------- Copper -------------------------------- */
  {
    name: 'Copper search people',
    type: 'app.copper',
    config: { operation: 'searchPeople', token: 'copper-token', pageSize: 10, pageNumber: 2 },
    response: [{ id: 1, name: 'Ada' }],
    method: 'POST',
    url: 'https://api.copper.com/developer_api/v1/people/search',
    headers: {
      'x-pw-accesstoken': 'copper-token',
      'x-pw-application': 'developer_api',
      'content-type': 'application/json',
    },
    body: { page_size: 10, page_number: 2 },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe('Ada');
    },
  },
  {
    name: 'Copper create person',
    type: 'app.copper',
    config: {
      operation: 'createPerson',
      token: 'copper-token',
      personName: 'Ada Lovelace',
      contactEmail: 'ada@example.com',
    },
    response: { id: 2, name: 'Ada Lovelace' },
    method: 'POST',
    url: 'https://api.copper.com/developer_api/v1/people',
    headers: { 'x-pw-accesstoken': 'copper-token', 'x-pw-application': 'developer_api' },
    body: { name: 'Ada Lovelace', emails: [{ email: 'ada@example.com', category: 'work' }] },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(2);
    },
  },
  {
    name: 'Copper search companies',
    type: 'app.copper',
    config: { operation: 'searchCompanies', token: 'copper-token', pageSize: 5, pageNumber: 1 },
    response: [{ id: 3, name: 'Acme' }],
    method: 'POST',
    url: 'https://api.copper.com/developer_api/v1/companies/search',
    headers: { 'x-pw-accesstoken': 'copper-token', 'x-pw-application': 'developer_api' },
    body: { page_size: 5, page_number: 1 },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe('Acme');
    },
  },
  {
    name: 'Copper create company',
    type: 'app.copper',
    config: { operation: 'createCompany', token: 'copper-token', companyName: 'Acme' },
    response: { id: 4, name: 'Acme' },
    method: 'POST',
    url: 'https://api.copper.com/developer_api/v1/companies',
    headers: { 'x-pw-accesstoken': 'copper-token', 'x-pw-application': 'developer_api' },
    body: { name: 'Acme' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(4);
    },
  },

  /* ------------------------------ Freshsales ------------------------------ */
  {
    name: 'Freshsales list contacts in view',
    type: 'app.freshsales',
    config: {
      operation: 'listContacts',
      token: 'Token token=fs-token',
      bundleUrl: FRESHSALES_BASE,
      viewId: '7',
    },
    response: { contacts: [{ id: 1, first_name: 'Ada' }], meta: { total: 1 } },
    method: 'GET',
    url: `${FRESHSALES_BASE}/contacts/view/7`,
    headers: { authorization: 'Token token=fs-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].first_name).toBe('Ada');
    },
  },
  {
    name: 'Freshsales list contact views',
    type: 'app.freshsales',
    config: {
      operation: 'listContactViews',
      token: 'Token token=fs-token',
      bundleUrl: FRESHSALES_BASE,
    },
    response: { filters: [{ id: 7, name: 'All contacts' }] },
    method: 'GET',
    url: `${FRESHSALES_BASE}/contacts/filters`,
    headers: { authorization: 'Token token=fs-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(7);
    },
  },
  {
    name: 'Freshsales get contact',
    type: 'app.freshsales',
    config: {
      operation: 'getContact',
      token: 'Token token=fs-token',
      bundleUrl: FRESHSALES_BASE,
      contactId: '42',
    },
    response: { contact: { id: 42, first_name: 'Ada' } },
    method: 'GET',
    url: `${FRESHSALES_BASE}/contacts/42`,
    headers: { authorization: 'Token token=fs-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect((items[0].contact as Record<string, unknown>).id).toBe(42);
    },
  },
  {
    name: 'Freshsales create contact',
    type: 'app.freshsales',
    config: {
      operation: 'createContact',
      token: 'Token token=fs-token',
      bundleUrl: FRESHSALES_BASE,
      firstName: 'Ada',
      lastName: 'Lovelace',
      mobileNumber: '+15550100',
    },
    response: { contact: { id: 9 } },
    method: 'POST',
    url: `${FRESHSALES_BASE}/contacts`,
    headers: { authorization: 'Token token=fs-token', 'content-type': 'application/json' },
    body: { contact: { first_name: 'Ada', last_name: 'Lovelace', mobile_number: '+15550100' } },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect((items[0].contact as Record<string, unknown>).id).toBe(9);
    },
  },

  /* ------------------------------ Teamleader ------------------------------ */
  {
    name: 'Teamleader list contacts',
    type: 'app.teamleader',
    config: { operation: 'listContacts', token: 'tl-token', pageSize: 10, pageNumber: 2 },
    response: { data: [{ id: 'c1', first_name: 'Ada' }] },
    method: 'POST',
    url: 'https://api.focus.teamleader.eu/contacts.list',
    headers: { authorization: 'Bearer tl-token', 'content-type': 'application/json' },
    body: { page: { size: 10, number: 2 } },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe('c1');
    },
  },
  {
    name: 'Teamleader list companies',
    type: 'app.teamleader',
    config: { operation: 'listCompanies', token: 'tl-token', pageSize: 20, pageNumber: 1 },
    response: { data: [{ id: 'co1', name: 'Acme' }] },
    method: 'POST',
    url: 'https://api.focus.teamleader.eu/companies.list',
    headers: { authorization: 'Bearer tl-token', 'content-type': 'application/json' },
    body: { page: { size: 20, number: 1 } },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe('Acme');
    },
  },
  {
    name: 'Teamleader list deals',
    type: 'app.teamleader',
    config: { operation: 'listDeals', token: 'tl-token', pageSize: 20, pageNumber: 1 },
    response: { data: [{ id: 'd1', title: 'Deal' }] },
    method: 'POST',
    url: 'https://api.focus.teamleader.eu/deals.list',
    headers: { authorization: 'Bearer tl-token', 'content-type': 'application/json' },
    body: { page: { size: 20, number: 1 } },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].title).toBe('Deal');
    },
  },

  /* ----------------------------- Capsule CRM ------------------------------ */
  {
    name: 'Capsule CRM list parties',
    type: 'app.capsule',
    config: { operation: 'listParties', token: 'cap-token', page: 1, perPage: 10 },
    response: { parties: [{ id: 1, firstName: 'Ada' }] },
    method: 'GET',
    url: 'https://api.capsulecrm.com/api/v2/parties?page=1&perPage=10',
    headers: { authorization: 'Bearer cap-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].firstName).toBe('Ada');
    },
  },
  {
    name: 'Capsule CRM search parties',
    type: 'app.capsule',
    config: { operation: 'searchParties', token: 'cap-token', query: 'Ada' },
    response: { parties: [{ id: 2, firstName: 'Ada' }] },
    method: 'GET',
    url: 'https://api.capsulecrm.com/api/v2/parties/search?q=Ada',
    headers: { authorization: 'Bearer cap-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(2);
    },
  },
  {
    name: 'Capsule CRM create party',
    type: 'app.capsule',
    config: {
      operation: 'createParty',
      token: 'cap-token',
      partyType: 'person',
      name: '',
      firstName: 'Ada',
      lastName: 'Lovelace',
    },
    response: { party: { id: 3, firstName: 'Ada', lastName: 'Lovelace' } },
    method: 'POST',
    url: 'https://api.capsulecrm.com/api/v2/parties',
    headers: { authorization: 'Bearer cap-token', 'content-type': 'application/json' },
    body: { party: { type: 'person', firstName: 'Ada', lastName: 'Lovelace' } },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect((items[0].party as Record<string, unknown>).id).toBe(3);
    },
  },
  {
    name: 'Capsule CRM list opportunities',
    type: 'app.capsule',
    config: { operation: 'listOpportunities', token: 'cap-token', page: 1, perPage: 10 },
    response: { opportunities: [{ id: 4, name: 'Deal' }] },
    method: 'GET',
    url: 'https://api.capsulecrm.com/api/v2/opportunities?page=1&perPage=10',
    headers: { authorization: 'Bearer cap-token' },
    verify: (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe('Deal');
    },
  },
];

describe('CRM integrations catalog', () => {
  it('exports eight CRM services with unique ids and valid operations', () => {
    expect(CRM_INTEGRATIONS).toHaveLength(8);
    expect(CRM_INTEGRATIONS.map((def) => def.id)).toEqual([
      'pipedrive',
      'zoho-crm',
      'salesflare',
      'attio',
      'copper',
      'freshsales',
      'teamleader',
      'capsule',
    ]);
    for (const def of CRM_INTEGRATIONS) {
      expect(def.description.length, def.id).toBeGreaterThan(25);
      expect(def.operations.length, def.id).toBeGreaterThanOrEqual(3);
      expect(getNodeType(`app.${def.id}`), def.id).toBeDefined();
    }
  });
});

describe('CRM integrations: every operation sends the right request', () => {
  for (const tc of CASES) {
    it(tc.name, async () => {
      await runCase(tc);
    });
  }
});
