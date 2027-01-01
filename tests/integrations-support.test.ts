import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { INTEGRATIONS } from '../shared/integrations/index';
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
    id: 'wf_support',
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
  const workflow = makeWorkflow('Support integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

/** A response body that satisfies every list resultKey used by these support services. */
const RICH_RESPONSE = {
  id: 'created_1',
  data: [{ id: 'row_1' }, { id: 'row_2' }],
  conversations: [{ id: 'conv_1' }],
  payload: [{ id: 1 }, { id: 2 }],
  _embedded: {
    conversations: [{ id: 11 }],
    customers: [{ id: 22 }],
  },
  _results: [{ id: 'cnv_1' }, { id: 'cnv_2' }],
};

interface OpCase {
  operation: string;
  config: Record<string, unknown>;
  method: string;
  url: string;
  body?: Record<string, unknown>;
  response?: unknown;
}

async function checkCases(type: string, baseConfig: Record<string, unknown>, cases: OpCase[], response: unknown = RICH_RESPONSE) {
  for (const c of cases) {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse(c.response ?? response));
    const execution = await runIntegrationNode(type, { ...baseConfig, ...c.config, operation: c.operation }, fetchImpl);
    expect(execution.status, `${type}.${c.operation} failed: ${execution.error ?? ''}`).toBe('success');
    expect(calls, `${type}.${c.operation} call count`).toHaveLength(1);
    expect(calls[0].method, `${type}.${c.operation} method`).toBe(c.method);
    expect(calls[0].url, `${type}.${c.operation} url`).toBe(c.url);
    if (c.body) {
      expect(JSON.parse(calls[0].body ?? '{}'), `${type}.${c.operation} body`).toMatchObject(c.body);
    }
    const step = stepOutput(execution, type);
    expect(step.output.main?.length ?? 0, `${type}.${c.operation} output`).toBeGreaterThan(0);
  }
}

describe('support integration catalog', () => {
  it('ships the eight support integrations with valid metadata and defaults', () => {
    const expected = ['intercom', 'help-scout', 'freshdesk', 'gorgias', 'crisp', 'zoho-desk', 'front', 'chatwoot'];
    for (const id of expected) {
      const def = getNodeType(`app.${id}`);
      expect(def, id).toBeDefined();
      expect(def?.category).toBe('action');
      expect(def?.description.length ?? 0).toBeGreaterThan(25);
    }
    const ids = new Set<string>();
    for (const integration of INTEGRATIONS) {
      expect(ids.has(integration.id), `duplicate integration id ${integration.id}`).toBe(false);
      ids.add(integration.id);
      expect(integration.operations.length, `${integration.id} operations`).toBeGreaterThanOrEqual(1);
    }
    for (const id of expected) expect(ids.has(id), `missing ${id}`).toBe(true);
  });
});

describe('executeIntegration: support services', () => {
  it('intercom: contacts, conversations, and replies with bearer auth and version header', async () => {
    const base = { token: 'intercom-token' };
    await checkCases('app.intercom', base, [
      { operation: 'listContacts', config: { perPage: 5 }, method: 'GET', url: 'https://api.intercom.io/contacts?per_page=5' },
      {
        operation: 'createContact',
        config: { role: 'lead', email: 'ada@example.com', name: 'Ada' },
        method: 'POST',
        url: 'https://api.intercom.io/contacts',
        body: { role: 'lead', email: 'ada@example.com', name: 'Ada' },
      },
      { operation: 'listConversations', config: { perPage: 10 }, method: 'GET', url: 'https://api.intercom.io/conversations?per_page=10' },
      {
        operation: 'reply',
        config: { conversationId: '123', adminId: '42', body: 'Hello Ada' },
        method: 'POST',
        url: 'https://api.intercom.io/conversations/123/reply',
        body: { message_type: 'comment', type: 'admin', admin_id: '42', body: 'Hello Ada' },
      },
    ]);
    // The last test call used its own mock; check auth headers with a fresh call.
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    await runIntegrationNode('app.intercom', { ...base, operation: 'listContacts', perPage: 5 }, captured.fetchImpl);
    expect(captured.calls[0].headers.authorization).toBe('Bearer intercom-token');
    expect(captured.calls[0].headers['intercom-version']).toBe('2.14');
  });

  it('help-scout: v3 list conversations, create conversation, and list customers', async () => {
    await checkCases('app.help-scout', { token: 'hs-token' }, [
      { operation: 'listConversations', config: {}, method: 'GET', url: 'https://api.helpscout.net/v3/conversations' },
      {
        operation: 'createConversation',
        config: { subject: 'Need help', mailboxId: 85, customerEmail: 'ada@example.com', text: 'Hello there' },
        method: 'POST',
        url: 'https://api.helpscout.net/v2/conversations',
        body: {
          subject: 'Need help',
          mailboxId: 85,
          type: 'email',
          status: 'active',
          customer: { email: 'ada@example.com' },
          threads: [{ type: 'customer', customer: { email: 'ada@example.com' }, text: 'Hello there' }],
        },
      },
      { operation: 'listCustomers', config: {}, method: 'GET', url: 'https://api.helpscout.net/v2/customers' },
    ]);
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    await runIntegrationNode('app.help-scout', { token: 'hs-token', operation: 'listCustomers' }, captured.fetchImpl);
    expect(captured.calls[0].headers.authorization).toBe('Bearer hs-token');
  });

  it('freshdesk: basic auth, list tickets, create ticket, and list contacts', async () => {
    const base = { domainUrl: 'https://acme.freshdesk.com', username: 'fd-api-key', password: 'X' };
    const ticketList = [{ id: 'row_1' }, { id: 'row_2' }];
    await checkCases('app.freshdesk', base, [
      {
        operation: 'listTickets',
        config: { perPage: 30 },
        method: 'GET',
        url: 'https://acme.freshdesk.com/api/v2/tickets?per_page=30',
        response: ticketList,
      },
      {
        operation: 'createTicket',
        config: { subject: 'Printer issue', description: 'Paper jam', email: 'ada@example.com', priority: '3', status: '2' },
        method: 'POST',
        url: 'https://acme.freshdesk.com/api/v2/tickets',
        body: { subject: 'Printer issue', description: 'Paper jam', email: 'ada@example.com', priority: 3, status: 2 },
      },
      {
        operation: 'listContacts',
        config: { perPage: 30 },
        method: 'GET',
        url: 'https://acme.freshdesk.com/api/v2/contacts?per_page=30',
        response: ticketList,
      },
    ]);
    const captured = captureFetch(() => jsonResponse(ticketList));
    const execution = await runIntegrationNode(
      'app.freshdesk',
      { ...base, operation: 'listTickets', perPage: 30 },
      captured.fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(captured.calls[0].headers.authorization).toBe(`Basic ${Buffer.from('fd-api-key:X').toString('base64')}`);
    expect(stepOutput(execution, 'app.freshdesk').output.main.map((item) => item.json.id)).toEqual(['row_1', 'row_2']);
  });

  it('freshdesk: rejects a missing portal URL before making a request', async () => {
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    const execution = await runIntegrationNode(
      'app.freshdesk',
      { operation: 'listTickets', username: 'fd-api-key', password: 'X' },
      captured.fetchImpl,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toContain('Freshdesk URL');
    expect(captured.calls).toHaveLength(0);
  });

  it('gorgias: basic auth, list tickets, create ticket, and list customers', async () => {
    const base = { domainUrl: 'https://acme.gorgias.com', username: 'you@example.com', password: 'gorgias-key' };
    await checkCases('app.gorgias', base, [
      { operation: 'listTickets', config: {}, method: 'GET', url: 'https://acme.gorgias.com/api/tickets' },
      {
        operation: 'createTicket',
        config: { customerEmail: 'ada@example.com', subject: 'Where is my order?', message: 'Still waiting', channel: 'api' },
        method: 'POST',
        url: 'https://acme.gorgias.com/api/tickets',
        body: {
          channel: 'api',
          customer: { email: 'ada@example.com' },
          messages: [
            {
              channel: 'api',
              via: 'api',
              from_agent: false,
              sender: { email: 'ada@example.com' },
              subject: 'Where is my order?',
              body_text: 'Still waiting',
            },
          ],
        },
      },
      { operation: 'listCustomers', config: {}, method: 'GET', url: 'https://acme.gorgias.com/api/customers' },
    ]);
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    await runIntegrationNode('app.gorgias', { ...base, operation: 'listCustomers' }, captured.fetchImpl);
    expect(captured.calls[0].headers.authorization).toBe(`Basic ${Buffer.from('you@example.com:gorgias-key').toString('base64')}`);
  });

  it('crisp: website tier header, basic auth, list conversations, and send message', async () => {
    const base = { websiteId: 'site-1', username: 'token-id', password: 'token-key' };
    await checkCases('app.crisp', base, [
      {
        operation: 'listConversations',
        config: { page: 1, perPage: 20 },
        method: 'GET',
        url: 'https://api.crisp.chat/v1/website/site-1/conversations/1?per_page=20',
      },
      {
        operation: 'sendMessage',
        config: { sessionId: 'session-9', message: 'Hello Ada' },
        method: 'POST',
        url: 'https://api.crisp.chat/v1/website/site-1/conversation/session-9/message',
        body: { type: 'text', from: 'operator', origin: 'chat', content: 'Hello Ada' },
      },
    ]);
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    await runIntegrationNode(
      'app.crisp',
      { ...base, operation: 'sendMessage', sessionId: 'session-9', message: 'Hello Ada' },
      captured.fetchImpl,
    );
    expect(captured.calls[0].headers.authorization).toBe(`Basic ${Buffer.from('token-id:token-key').toString('base64')}`);
    expect(captured.calls[0].headers['x-crisp-tier']).toBe('website');
  });

  it('zoho-desk: bearer auth, orgId parameter, list tickets, create ticket, and list contacts', async () => {
    const base = { token: 'zoho-token', orgId: 'org-1' };
    await checkCases('app.zoho-desk', base, [
      {
        operation: 'listTickets',
        config: { limit: 20 },
        method: 'GET',
        url: 'https://desk.zoho.com/api/v1/tickets?orgId=org-1&limit=20',
      },
      {
        operation: 'createTicket',
        config: { subject: 'Cannot sign in', description: 'Password reset fails', email: 'ada@example.com', priority: 'High' },
        method: 'POST',
        url: 'https://desk.zoho.com/api/v1/tickets?orgId=org-1',
        body: { subject: 'Cannot sign in', description: 'Password reset fails', email: 'ada@example.com', priority: 'High' },
      },
      {
        operation: 'listContacts',
        config: { limit: 20 },
        method: 'GET',
        url: 'https://desk.zoho.com/api/v1/contacts?orgId=org-1&limit=20',
      },
    ]);
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    await runIntegrationNode('app.zoho-desk', { ...base, operation: 'listTickets' }, captured.fetchImpl);
    expect(captured.calls[0].headers.authorization).toBe('Bearer zoho-token');
  });

  it('zoho-desk: supports a regional API base URL', async () => {
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    const execution = await runIntegrationNode(
      'app.zoho-desk',
      {
        operation: 'listTickets',
        token: 'zoho-token',
        orgId: 'org-1',
        apiBaseUrl: 'https://desk.zoho.eu/api/v1',
      },
      captured.fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(captured.calls[0].url).toBe('https://desk.zoho.eu/api/v1/tickets?orgId=org-1&limit=20');
  });

  it('front: bearer auth, list conversations, list contacts, and send message', async () => {
    const base = { token: 'front-token' };
    await checkCases('app.front', base, [
      { operation: 'listConversations', config: { limit: 50 }, method: 'GET', url: 'https://api2.frontapp.com/conversations?limit=50' },
      { operation: 'listContacts', config: { limit: 50 }, method: 'GET', url: 'https://api2.frontapp.com/contacts?limit=50' },
      {
        operation: 'sendMessage',
        config: { channelId: 'cha_1', to: 'ada@example.com', subject: 'Order update', body: 'Your order shipped.', authorId: 'tea_1' },
        method: 'POST',
        url: 'https://api2.frontapp.com/channels/cha_1/messages',
        body: { to: ['ada@example.com'], subject: 'Order update', body: 'Your order shipped.', author_id: 'tea_1' },
      },
    ]);
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    await runIntegrationNode('app.front', { ...base, operation: 'listConversations' }, captured.fetchImpl);
    expect(captured.calls[0].headers.authorization).toBe('Bearer front-token');
  });

  it('chatwoot: api_access_token header, list conversations, send message, and list contacts', async () => {
    const base = { token: 'cw-token', accountId: '3' };
    await checkCases('app.chatwoot', base, [
      {
        operation: 'listConversations',
        config: { status: 'open' },
        method: 'GET',
        url: 'https://app.chatwoot.com/api/v1/accounts/3/conversations?status=open',
      },
      {
        operation: 'sendMessage',
        config: { conversationId: '9', message: 'Hi Ada', messageType: 'outgoing', private: false },
        method: 'POST',
        url: 'https://app.chatwoot.com/api/v1/accounts/3/conversations/9/messages',
        body: { content: 'Hi Ada', message_type: 'outgoing', private: false },
      },
      {
        operation: 'listContacts',
        config: {},
        method: 'GET',
        url: 'https://app.chatwoot.com/api/v1/accounts/3/contacts',
      },
    ]);
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    await runIntegrationNode('app.chatwoot', { ...base, operation: 'listContacts' }, captured.fetchImpl);
    expect(captured.calls[0].headers.api_access_token).toBe('cw-token');
  });

  it('chatwoot: supports a self-hosted instance URL', async () => {
    const captured = captureFetch(() => jsonResponse(RICH_RESPONSE));
    const execution = await runIntegrationNode(
      'app.chatwoot',
      { operation: 'listContacts', token: 'cw-token', accountId: '4', instanceUrl: 'https://chat.example.com' },
      captured.fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(captured.calls[0].url).toBe('https://chat.example.com/api/v1/accounts/4/contacts');
  });

  it('surfaces provider errors with the service name and HTTP status', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({ message: 'Invalid API key' }, 401, 'Unauthorized'));
    const execution = await runIntegrationNode(
      'app.intercom',
      { operation: 'listContacts', token: 'bad', perPage: 10 },
      fetchImpl,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toContain('Intercom');
    expect(execution.error).toContain('HTTP 401');
  });
});
