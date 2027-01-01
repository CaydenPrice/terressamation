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
    id: 'wf_accounting',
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step as typeof step & { output: { main?: { json: Record<string, any> }[] } };
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ id: 'INV-1' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { id: 'INV-1' } });
}

describe('accounting integrations', () => {
  it('QuickBooks Online queries and reads invoices and customers with the realm ID', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/query')) {
        return jsonResponse({ QueryResponse: { Invoice: [{ Id: '55', TotalAmt: 120 }] } });
      }
      if (call.url.includes('/invoice/')) return jsonResponse({ Invoice: { Id: '55', DocNumber: '1001' } });
      return jsonResponse({ Customer: { Id: '77', DisplayName: 'Acme' } });
    });

    const qb = { token: 'qb-token', realmId: '123' };
    const query = await runIntegrationNode(
      'app.quickbooks',
      { ...qb, operation: 'query', query: "select * from Invoice where Balance > '0'" },
      fetchImpl,
    );
    expect(query.status).toBe('success');
    const queryUrl = new URL(calls[0].url);
    expect(queryUrl.origin + queryUrl.pathname).toBe('https://quickbooks.api.intuit.com/v3/company/123/query');
    expect(queryUrl.searchParams.get('query')).toBe("select * from Invoice where Balance > '0'");
    expect(calls[0].headers.authorization).toBe('Bearer qb-token');
    expect(stepOutput(query, 'app.quickbooks').output.main?.[0].json.QueryResponse.Invoice[0].Id).toBe('55');

    const invoice = await runIntegrationNode('app.quickbooks', { ...qb, operation: 'getInvoice', invoiceId: '55' }, fetchImpl);
    expect(invoice.status).toBe('success');
    expect(calls[1].url).toBe('https://quickbooks.api.intuit.com/v3/company/123/invoice/55');
    expect(stepOutput(invoice, 'app.quickbooks').output.main?.[0].json.Invoice.DocNumber).toBe('1001');

    const customer = await runIntegrationNode('app.quickbooks', { ...qb, operation: 'getCustomer', customerId: '77' }, fetchImpl);
    expect(customer.status).toBe('success');
    expect(calls[2].url).toBe('https://quickbooks.api.intuit.com/v3/company/123/customer/77');
    expect(stepOutput(customer, 'app.quickbooks').output.main?.[0].json.Customer.DisplayName).toBe('Acme');

    const missingRealm = await runIntegrationNode('app.quickbooks', { token: 'qb-token', operation: 'query' }, fetchImpl);
    expect(missingRealm.status).toBe('error');
    expect(missingRealm.error).toMatch(/Company ID/);
  });

  it('FreshBooks lists invoices, clients, and expenses under the account ID', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({
        response: {
          result: {
            invoices: [{ id: 1, invoice_number: '0001' }],
            clients: [{ id: 2, organization: 'Acme' }],
            expenses: [{ id: 3, amount: { amount: '12.00' } }],
          },
        },
      }),
    );

    const base = { token: 'fb-token', accountId: 'acct1' };
    const invoices = await runIntegrationNode('app.freshbooks', { ...base, operation: 'listInvoices', perPage: 10 }, fetchImpl);
    expect(invoices.status).toBe('success');
    const invoiceUrl = new URL(calls[0].url);
    expect(invoiceUrl.origin + invoiceUrl.pathname).toBe(
      'https://api.freshbooks.com/accounting/account/acct1/invoices/invoices',
    );
    expect(invoiceUrl.searchParams.get('per_page')).toBe('10');
    expect(calls[0].headers.authorization).toBe('Bearer fb-token');
    expect(stepOutput(invoices, 'app.freshbooks').output.main?.[0].json.invoice_number).toBe('0001');

    const clients = await runIntegrationNode('app.freshbooks', { ...base, operation: 'listClients' }, fetchImpl);
    expect(clients.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/accounting/account/acct1/users/clients');
    expect(new URL(calls[1].url).searchParams.get('per_page')).toBe('25');
    expect(stepOutput(clients, 'app.freshbooks').output.main?.[0].json.organization).toBe('Acme');

    const expenses = await runIntegrationNode('app.freshbooks', { ...base, operation: 'listExpenses' }, fetchImpl);
    expect(expenses.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/accounting/account/acct1/expenses/expenses');
    expect(stepOutput(expenses, 'app.freshbooks').output.main?.[0].json.id).toBe(3);
  });

  it('Zoho Books sends the Zoho-oauthtoken header and organization_id query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/contacts')) return jsonResponse({ contacts: [{ contact_id: 'c1', contact_name: 'Acme' }] });
      if (call.url.includes('/expenses')) return jsonResponse({ expenses: [{ expense_id: 'e1' }] });
      return jsonResponse({ invoices: [{ invoice_id: 'i1', invoice_number: 'INV-001' }] });
    });

    const base = { token: 'Zoho-oauthtoken 1000.abc', organizationId: 'org1' };
    const invoices = await runIntegrationNode('app.zoho-books', { ...base, operation: 'listInvoices' }, fetchImpl);
    expect(invoices.status).toBe('success');
    const invoiceUrl = new URL(calls[0].url);
    expect(invoiceUrl.origin + invoiceUrl.pathname).toBe('https://zohoapis.com/books/v3/invoices');
    expect(invoiceUrl.searchParams.get('organization_id')).toBe('org1');
    expect(invoiceUrl.searchParams.get('per_page')).toBe('25');
    expect(calls[0].headers.authorization).toBe('Zoho-oauthtoken 1000.abc');
    expect(stepOutput(invoices, 'app.zoho-books').output.main?.[0].json.invoice_number).toBe('INV-001');

    const contacts = await runIntegrationNode('app.zoho-books', { ...base, operation: 'listContacts' }, fetchImpl);
    expect(contacts.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/books/v3/contacts');
    expect(stepOutput(contacts, 'app.zoho-books').output.main?.[0].json.contact_name).toBe('Acme');

    const expenses = await runIntegrationNode(
      'app.zoho-books',
      { ...base, operation: 'listExpenses', apiUrl: 'https://zohoapis.eu/books/v3' },
      fetchImpl,
    );
    expect(expenses.status).toBe('success');
    expect(new URL(calls[2].url).origin).toBe('https://zohoapis.eu');
    expect(stepOutput(expenses, 'app.zoho-books').output.main?.[0].json.expense_id).toBe('e1');
  });

  it('Invoice Ninja lists invoices, clients, and payments with the required headers', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ data: [{ id: 'inv1', number: 'INV-1' }] }),
    );

    const base = { token: 'ninja-token' };
    const invoices = await runIntegrationNode('app.invoice-ninja', { ...base, operation: 'listInvoices', perPage: 15 }, fetchImpl);
    expect(invoices.status).toBe('success');
    const invoiceUrl = new URL(calls[0].url);
    expect(invoiceUrl.origin + invoiceUrl.pathname).toBe('https://invoicing.co/api/v1/invoices');
    expect(invoiceUrl.searchParams.get('per_page')).toBe('15');
    expect(calls[0].headers['x-api-token']).toBe('ninja-token');
    expect(calls[0].headers['x-requested-with']).toBe('XMLHttpRequest');
    expect(stepOutput(invoices, 'app.invoice-ninja').output.main?.[0].json.id).toBe('inv1');

    const clients = await runIntegrationNode(
      'app.invoice-ninja',
      { ...base, operation: 'listClients', serverUrl: 'https://billing.example.com' },
      fetchImpl,
    );
    expect(clients.status).toBe('success');
    expect(calls[1].url).toBe('https://billing.example.com/api/v1/clients?per_page=25');

    const payments = await runIntegrationNode('app.invoice-ninja', { ...base, operation: 'listPayments' }, fetchImpl);
    expect(payments.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/api/v1/payments');
  });

  it('FreeAgent lists invoices, contacts, and expenses with bearer auth and a User-Agent', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/contacts')) return jsonResponse({ contacts: [{ url: 'x', first_name: 'Ada' }] });
      if (call.url.includes('/expenses')) return jsonResponse({ expenses: [{ url: 'y', description: 'Train' }] });
      return jsonResponse({ invoices: [{ url: 'z', reference: '001' }] });
    });

    const base = { token: 'fa-token' };
    const invoices = await runIntegrationNode('app.freeagent', { ...base, operation: 'listInvoices', perPage: 5 }, fetchImpl);
    expect(invoices.status).toBe('success');
    const invoiceUrl = new URL(calls[0].url);
    expect(invoiceUrl.origin + invoiceUrl.pathname).toBe('https://api.freeagent.com/v2/invoices');
    expect(invoiceUrl.searchParams.get('per_page')).toBe('5');
    expect(calls[0].headers.authorization).toBe('Bearer fa-token');
    expect(calls[0].headers['user-agent']).toContain('Terressamation');
    expect(stepOutput(invoices, 'app.freeagent').output.main?.[0].json.reference).toBe('001');

    const contacts = await runIntegrationNode('app.freeagent', { ...base, operation: 'listContacts' }, fetchImpl);
    expect(contacts.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v2/contacts');
    expect(stepOutput(contacts, 'app.freeagent').output.main?.[0].json.first_name).toBe('Ada');

    const expenses = await runIntegrationNode('app.freeagent', { ...base, operation: 'listExpenses' }, fetchImpl);
    expect(expenses.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v2/expenses');
    expect(stepOutput(expenses, 'app.freeagent').output.main?.[0].json.description).toBe('Train');
  });

  it('sevDesk sends the raw token and lists invoices and contacts', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/Contact')) return jsonResponse({ objects: [{ id: '2', name: 'Acme' }] });
      if (call.url.includes('/Invoice/')) return jsonResponse({ objects: { id: '9', invoiceNumber: 'RE-1000' } });
      return jsonResponse({ objects: [{ id: '9', invoiceNumber: 'RE-1000' }] });
    });

    const base = { operation: 'listInvoices', token: 'sev-raw-token', limit: 10 };
    const invoices = await runIntegrationNode('app.sevdesk', base, fetchImpl);
    expect(invoices.status).toBe('success');
    const invoiceUrl = new URL(calls[0].url);
    expect(invoiceUrl.origin + invoiceUrl.pathname).toBe('https://my.sevdesk.de/api/v1/Invoice');
    expect(invoiceUrl.searchParams.get('limit')).toBe('10');
    expect(calls[0].headers.authorization).toBe('sev-raw-token');
    expect(stepOutput(invoices, 'app.sevdesk').output.main?.[0].json.invoiceNumber).toBe('RE-1000');

    const single = await runIntegrationNode('app.sevdesk', { token: 'sev-raw-token', operation: 'getInvoice', invoiceId: '9' }, fetchImpl);
    expect(single.status).toBe('success');
    expect(calls[1].url).toBe('https://my.sevdesk.de/api/v1/Invoice/9');

    const contacts = await runIntegrationNode('app.sevdesk', { token: 'sev-raw-token', operation: 'listContacts' }, fetchImpl);
    expect(contacts.status).toBe('success');
    expect(calls[2].url).toBe('https://my.sevdesk.de/api/v1/Contact?limit=50');
    expect(stepOutput(contacts, 'app.sevdesk').output.main?.[0].json.name).toBe('Acme');
  });

  it('Holded lists and reads invoices and contacts with bearer auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/contacts')) return jsonResponse({ items: [{ id: 'c1', name: 'Acme' }] });
      if (call.url.includes('/invoices/inv1')) return jsonResponse({ id: 'inv1', total: '121.00' });
      return jsonResponse({ items: [{ id: 'inv1', document_number: 'INV-0001' }], cursor: 'next', has_more: true });
    });

    const base = { token: 'holded-token' };
    const invoices = await runIntegrationNode(
      'app.holded',
      { ...base, operation: 'listInvoices', limit: 50, cursor: 'abc' },
      fetchImpl,
    );
    expect(invoices.status).toBe('success');
    const invoiceUrl = new URL(calls[0].url);
    expect(invoiceUrl.origin + invoiceUrl.pathname).toBe('https://api.holded.com/api/v2/invoices');
    expect(invoiceUrl.searchParams.get('limit')).toBe('50');
    expect(invoiceUrl.searchParams.get('cursor')).toBe('abc');
    expect(calls[0].headers.authorization).toBe('Bearer holded-token');
    expect(stepOutput(invoices, 'app.holded').output.main?.[0].json.document_number).toBe('INV-0001');

    const single = await runIntegrationNode('app.holded', { ...base, operation: 'getInvoice', invoiceId: 'inv1' }, fetchImpl);
    expect(single.status).toBe('success');
    expect(calls[1].url).toBe('https://api.holded.com/api/v2/invoices/inv1');
    expect(stepOutput(single, 'app.holded').output.main?.[0].json.total).toBe('121.00');

    const contacts = await runIntegrationNode('app.holded', { ...base, operation: 'listContacts' }, fetchImpl);
    expect(contacts.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/api/v2/contacts');
    expect(stepOutput(contacts, 'app.holded').output.main?.[0].json.name).toBe('Acme');
  });

  it('Clio lists matters, contacts, and time entries with a regional base URL', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/contacts')) return jsonResponse({ data: [{ id: 2, name: 'Acme' }] });
      if (call.url.includes('/activities')) return jsonResponse({ data: [{ id: 3, type: 'TimeEntry', quantity: 60 }] });
      return jsonResponse({ data: [{ id: 1, description: 'Merger' }] });
    });

    const base = { token: 'clio-token' };
    const matters = await runIntegrationNode('app.clio', { ...base, operation: 'listMatters', limit: 10 }, fetchImpl);
    expect(matters.status).toBe('success');
    const matterUrl = new URL(calls[0].url);
    expect(matterUrl.origin + matterUrl.pathname).toBe('https://app.clio.com/api/v4/matters.json');
    expect(matterUrl.searchParams.get('limit')).toBe('10');
    expect(calls[0].headers.authorization).toBe('Bearer clio-token');
    expect(stepOutput(matters, 'app.clio').output.main?.[0].json.description).toBe('Merger');

    const contacts = await runIntegrationNode(
      'app.clio',
      { ...base, operation: 'listContacts', regionUrl: 'https://eu.app.clio.com/api/v4' },
      fetchImpl,
    );
    expect(contacts.status).toBe('success');
    expect(new URL(calls[1].url).origin).toBe('https://eu.app.clio.com');
    expect(new URL(calls[1].url).pathname).toBe('/api/v4/contacts.json');

    const time = await runIntegrationNode('app.clio', { ...base, operation: 'listTimeEntries' }, fetchImpl);
    expect(time.status).toBe('success');
    const timeUrl = new URL(calls[2].url);
    expect(timeUrl.pathname).toBe('/api/v4/activities.json');
    expect(timeUrl.searchParams.get('type')).toBe('TimeEntry');
    expect(timeUrl.searchParams.get('limit')).toBe('25');
    expect(stepOutput(time, 'app.clio').output.main?.[0].json.quantity).toBe(60);
  });
});
