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
    id: 'wf_email2',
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
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
  output?: (items: { json: Record<string, unknown> }[]) => void;
}

async function runCase(type: string, testCase: OpCase) {
  const { calls, fetchImpl } = captureFetch(() => jsonResponse(testCase.response));
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', { operation: testCase.operation, ...testCase.config });
  const workflow = makeWorkflow('Email2 test', [trigger, action], [link(trigger, action)]);
  const execution = await runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
  expect(execution.status, `${type}.${testCase.operation} failed: ${execution.error ?? ''}`).toBe('success');
  expect(calls).toHaveLength(1);
  const call = calls[0];
  const url = new URL(call.url);
  expect(call.method).toBe(testCase.method);
  expect(url.pathname).toBe(testCase.path);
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

describe('email2 integrations', () => {
  it('runs Customer.io operations', async () => {
    const config = { token: 'cio-key', customerId: '42', email: 'ada@example.com', name: 'Ada' };
    await runCase('app.customerio', {
      operation: 'identifyCustomer',
      config,
      response: { ok: true },
      method: 'PUT',
      path: '/api/v1/customers/42',
      headers: { authorization: 'Bearer cio-key' },
      body: { email: 'ada@example.com', name: 'Ada' },
    });
    await runCase('app.customerio', {
      operation: 'trackEvent',
      config: { token: 'cio-key', customerId: '42', eventName: 'signed_up', data: '{"plan":"pro"}' },
      response: { ok: true },
      method: 'POST',
      path: '/api/v1/customers/42/events',
      headers: { authorization: 'Bearer cio-key' },
      body: { name: 'signed_up', data: { plan: 'pro' } },
    });
    await runCase('app.customerio', {
      operation: 'getCustomer',
      config: { token: 'cio-key', customerId: '42' },
      response: { id: '42', email: 'ada@example.com' },
      method: 'GET',
      path: '/api/v1/customers/42',
      headers: { authorization: 'Bearer cio-key' },
      output: (items) => expect(items[0].json.email).toBe('ada@example.com'),
    });
  });

  it('runs ActiveCampaign operations', async () => {
    const base = { accountUrl: 'https://acme.api-us1.com', token: 'ac-token' };
    await runCase('app.activecampaign', {
      operation: 'listContacts',
      config: { ...base, limit: 5 },
      response: { contacts: [{ id: '1', email: 'a@b.com' }, { id: '2', email: 'c@d.com' }] },
      method: 'GET',
      path: '/api/3/contacts',
      query: { limit: '5' },
      headers: { 'api-token': 'ac-token' },
      output: (items) => expect(items.map((item) => item.json.id)).toEqual(['1', '2']),
    });
    await runCase('app.activecampaign', {
      operation: 'createContact',
      config: { ...base, email: 'ada@example.com', firstName: 'Ada' },
      response: { contact: { id: '9' } },
      method: 'POST',
      path: '/api/3/contacts',
      headers: { 'api-token': 'ac-token' },
      body: { contact: { email: 'ada@example.com', firstName: 'Ada' } },
    });
    await runCase('app.activecampaign', {
      operation: 'listTags',
      config: base,
      response: { tags: [{ id: '3', tag: 'vip' }] },
      method: 'GET',
      path: '/api/3/tags',
      query: { limit: '20' },
      headers: { 'api-token': 'ac-token' },
      output: (items) => expect(items[0].json.tag).toBe('vip'),
    });
  });

  it('runs Buttondown operations', async () => {
    const base = { token: 'Token bd-key' };
    await runCase('app.buttondown', {
      operation: 'listSubscribers',
      config: base,
      response: { results: [{ email_address: 'a@b.com' }] },
      method: 'GET',
      path: '/v1/subscribers',
      query: { limit: '20', status: 'active' },
      headers: { authorization: 'Token bd-key' },
      output: (items) => expect(items[0].json.email_address).toBe('a@b.com'),
    });
    await runCase('app.buttondown', {
      operation: 'createSubscriber',
      config: { ...base, email: 'ada@example.com' },
      response: { id: 'sub_1' },
      method: 'POST',
      path: '/v1/subscribers',
      headers: { authorization: 'Token bd-key' },
      body: { email_address: 'ada@example.com' },
    });
    await runCase('app.buttondown', {
      operation: 'sendEmail',
      config: { ...base, subject: 'Hello', body: 'Hi Ada' },
      response: { id: 'em_1' },
      method: 'POST',
      path: '/v1/emails',
      headers: { authorization: 'Token bd-key' },
      body: { subject: 'Hello', body: 'Hi Ada' },
    });
  });

  it('runs MailerLite operations', async () => {
    const base = { token: 'ml-key' };
    await runCase('app.mailerlite', {
      operation: 'listSubscribers',
      config: base,
      response: { data: [{ id: '1', email: 'a@b.com' }] },
      method: 'GET',
      path: '/api/subscribers',
      query: { limit: '25', status: 'active' },
      headers: { authorization: 'Bearer ml-key' },
      output: (items) => expect(items[0].json.email).toBe('a@b.com'),
    });
    await runCase('app.mailerlite', {
      operation: 'createSubscriber',
      config: { ...base, email: 'ada@example.com' },
      response: { data: { id: '1' } },
      method: 'POST',
      path: '/api/subscribers',
      headers: { authorization: 'Bearer ml-key' },
      body: { email: 'ada@example.com', fields: { name: 'Ada' } },
    });
    await runCase('app.mailerlite', {
      operation: 'listGroups',
      config: base,
      response: { data: [{ id: 'g1', name: 'Newsletter' }] },
      method: 'GET',
      path: '/api/groups',
      query: { limit: '25' },
      headers: { authorization: 'Bearer ml-key' },
      output: (items) => expect(items[0].json.name).toBe('Newsletter'),
    });
  });

  it('runs Mailjet operations', async () => {
    const base = { username: 'mj-key', password: 'mj-secret' };
    const authorization = `Basic ${Buffer.from('mj-key:mj-secret').toString('base64')}`;
    await runCase('app.mailjet', {
      operation: 'sendEmail',
      config: {
        ...base,
        fromEmail: 'from@example.com',
        toEmail: 'ada@example.com',
        subject: 'Hello',
        text: 'Hi Ada',
      },
      response: { Messages: [{ Status: 'success' }] },
      method: 'POST',
      path: '/v3.1/send',
      headers: { authorization },
      body: {
        Messages: [
          {
            From: { Email: 'from@example.com' },
            To: [{ Email: 'ada@example.com' }],
            Subject: 'Hello',
            TextPart: 'Hi Ada',
          },
        ],
      },
    });
    await runCase('app.mailjet', {
      operation: 'listContacts',
      config: base,
      response: { Data: [{ ID: '1', Email: 'a@b.com' }], Count: 1 },
      method: 'GET',
      path: '/v3/REST/contact',
      query: { Limit: '10' },
      headers: { authorization },
      output: (items) => expect(items[0].json.Email).toBe('a@b.com'),
    });
  });

  it('runs SparkPost operations', async () => {
    const base = { token: 'sp-key' };
    await runCase('app.sparkpost', {
      operation: 'listTemplates',
      config: base,
      response: { results: [{ id: 't1', name: 'Welcome' }] },
      method: 'GET',
      path: '/api/v1/templates',
      headers: { authorization: 'sp-key' },
      output: (items) => expect(items[0].json.name).toBe('Welcome'),
    });
    await runCase('app.sparkpost', {
      operation: 'sendEmail',
      config: { ...base, to: 'ada@example.com', from: 'from@example.com', subject: 'Hi', text: 'Hello' },
      response: { results: { id: 'tx1' } },
      method: 'POST',
      path: '/api/v1/transmissions',
      headers: { authorization: 'sp-key' },
      body: {
        recipients: [{ address: 'ada@example.com' }],
        content: { from: 'from@example.com', subject: 'Hi', text: 'Hello' },
      },
    });
  });

  it('runs Elastic Email operations', async () => {
    const base = { token: 'ee-key' };
    await runCase('app.elasticemail', {
      operation: 'sendEmail',
      config: { ...base, to: 'ada@example.com', from: 'from@example.com', subject: 'Hi', body: 'Hello' },
      response: { transactionID: 'tx1' },
      method: 'POST',
      path: '/v4/emails',
      headers: { 'x-elasticemail-apikey': 'ee-key' },
      body: {
        Recipients: [{ Email: 'ada@example.com' }],
        Content: {
          From: 'from@example.com',
          Subject: 'Hi',
          Body: [{ ContentType: 'PlainText', Content: 'Hello' }],
        },
      },
    });
    await runCase('app.elasticemail', {
      operation: 'listContacts',
      config: base,
      response: { contacts: [{ Email: 'a@b.com' }] },
      method: 'GET',
      path: '/v4/contacts',
      query: { limit: '20' },
      headers: { 'x-elasticemail-apikey': 'ee-key' },
      output: (items) => expect(items[0].json.Email).toBe('a@b.com'),
    });
  });

  it('runs Loops operations', async () => {
    const base = { token: 'loops-key' };
    await runCase('app.loops', {
      operation: 'createContact',
      config: { ...base, email: 'ada@example.com' },
      response: { success: true, id: 'c1' },
      method: 'POST',
      path: '/api/v1/contacts/create',
      headers: { authorization: 'Bearer loops-key' },
      body: { email: 'ada@example.com' },
    });
    await runCase('app.loops', {
      operation: 'findContact',
      config: { ...base, email: 'ada@example.com' },
      response: { id: 'c1', email: 'ada@example.com' },
      method: 'GET',
      path: '/api/v1/contacts/find',
      query: { email: 'ada@example.com' },
      headers: { authorization: 'Bearer loops-key' },
      output: (items) => expect(items[0].json.id).toBe('c1'),
    });
    await runCase('app.loops', {
      operation: 'listLists',
      config: base,
      response: [{ id: 'l1', name: 'Newsletter' }],
      method: 'GET',
      path: '/api/v1/lists',
      headers: { authorization: 'Bearer loops-key' },
      output: (items) => expect(items[0].json.name).toBe('Newsletter'),
    });
  });
});
