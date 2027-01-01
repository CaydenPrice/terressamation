import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { FINANCE_INTEGRATIONS } from '../shared/integrations/finance';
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
    id: 'wf_finance',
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
  const workflow = makeWorkflow('Finance test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

describe('finance integration catalog', () => {
  it('ships the 8 finance integrations with defaults and operations', () => {
    expect(FINANCE_INTEGRATIONS.map((def) => def.id)).toEqual([
      'paypal',
      'square',
      'woocommerce',
      'bigcommerce',
      'paddle',
      'lemon-squeezy',
      'gumroad',
      'razorpay',
    ]);
    for (const integration of FINANCE_INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(def?.category, integration.id).toBe('action');
      for (const op of integration.operations) {
        for (const field of op.fields ?? []) {
          expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        }
      }
    }
  });
});

describe('executeIntegration: finance nodes', () => {
  it('runs every operation of every finance integration with mocked fetch', async () => {
    interface Case {
      type: string;
      operation: string;
      overrides: Record<string, unknown>;
      method: string;
      path: string;
      response: unknown;
      check?: (call: CapturedCall) => void;
      expectOutput?: (json: Record<string, unknown>) => void;
      noCall?: boolean;
    }

    const cases: Case[] = [
      {
        type: 'app.paypal',
        operation: 'listTransactions',
        overrides: {
          token: 'paypal-token',
          startDate: '2026-01-01T00:00:00Z',
          endDate: '2026-01-31T23:59:59Z',
          pageSize: 5,
        },
        method: 'GET',
        path: '/v1/reporting/transactions',
        response: { transaction_details: [{ transaction_info: { transaction_id: 'TX1' } }] },
        check: (call) => {
          const url = new URL(call.url);
          expect(call.url.startsWith('https://api-m.paypal.com/')).toBe(true);
          expect(call.headers.authorization).toBe('Bearer paypal-token');
          expect(url.searchParams.get('start_date')).toBe('2026-01-01T00:00:00Z');
          expect(url.searchParams.get('end_date')).toBe('2026-01-31T23:59:59Z');
          expect(url.searchParams.get('page_size')).toBe('5');
          expect(url.searchParams.get('fields')).toBe('all');
        },
        expectOutput: (json) => expect(json.transaction_info).toEqual({ transaction_id: 'TX1' }),
      },
      {
        type: 'app.paypal',
        operation: 'createOrder',
        overrides: { token: 'paypal-token', amount: '12.50', currency: 'USD', description: 'Test order' },
        method: 'POST',
        path: '/v2/checkout/orders',
        response: { id: 'ORDER1', status: 'CREATED' },
        check: (call) => {
          expect(call.headers.authorization).toBe('Bearer paypal-token');
          expect(JSON.parse(call.body ?? '{}')).toEqual({
            intent: 'CAPTURE',
            purchase_units: [{ description: 'Test order', amount: { currency_code: 'USD', value: '12.50' } }],
          });
        },
        expectOutput: (json) => expect(json.id).toBe('ORDER1'),
      },
      {
        type: 'app.paypal',
        operation: 'captureOrder',
        overrides: { token: 'paypal-token', orderId: 'ORDER1' },
        method: 'POST',
        path: '/v2/checkout/orders/ORDER1/capture',
        response: { id: 'ORDER1', status: 'COMPLETED' },
        expectOutput: (json) => expect(json.status).toBe('COMPLETED'),
      },
      {
        type: 'app.square',
        operation: 'listPayments',
        overrides: { token: 'sq-token', locationId: 'LOC1', limit: 5 },
        method: 'GET',
        path: '/v2/payments',
        response: { payments: [{ id: 'PAY1' }] },
        check: (call) => {
          const url = new URL(call.url);
          expect(call.url.startsWith('https://connect.squareup.com/')).toBe(true);
          expect(call.headers.authorization).toBe('Bearer sq-token');
          expect(call.headers['square-version']).toBeTruthy();
          expect(url.searchParams.get('location_id')).toBe('LOC1');
          expect(url.searchParams.get('limit')).toBe('5');
        },
        expectOutput: (json) => expect(json.id).toBe('PAY1'),
      },
      {
        type: 'app.square',
        operation: 'createPayment',
        overrides: {
          token: 'sq-token',
          idempotencyKey: 'idem-1',
          sourceId: 'EXTERNAL',
          amount: 1000,
          currency: 'USD',
          note: 'Cash sale',
        },
        method: 'POST',
        path: '/v2/payments',
        response: { payment: { id: 'PAY2' } },
        check: (call) => {
          expect(call.headers.authorization).toBe('Bearer sq-token');
          expect(JSON.parse(call.body ?? '{}')).toEqual({
            idempotency_key: 'idem-1',
            source_id: 'EXTERNAL',
            amount_money: { amount: 1000, currency: 'USD' },
            note: 'Cash sale',
          });
        },
        expectOutput: (json) => expect(json.payment).toEqual({ id: 'PAY2' }),
      },
      {
        type: 'app.square',
        operation: 'listCustomers',
        overrides: { token: 'sq-token', limit: 7 },
        method: 'GET',
        path: '/v2/customers',
        response: { customers: [{ id: 'CUS1' }] },
        check: (call) => expect(new URL(call.url).searchParams.get('limit')).toBe('7'),
        expectOutput: (json) => expect(json.id).toBe('CUS1'),
      },
      {
        type: 'app.woocommerce',
        operation: 'listOrders',
        overrides: {
          storeUrl: 'https://shop.example.com',
          username: 'ck_test',
          password: 'cs_test',
          status: 'processing',
          perPage: 2,
        },
        method: 'GET',
        path: '/wp-json/wc/v3/orders',
        response: [{ id: 101 }, { id: 102 }],
        check: (call) => {
          const url = new URL(call.url);
          expect(url.origin).toBe('https://shop.example.com');
          expect(call.headers.authorization).toBe(`Basic ${btoa('ck_test:cs_test')}`);
          expect(url.searchParams.get('status')).toBe('processing');
          expect(url.searchParams.get('per_page')).toBe('2');
        },
        expectOutput: (json) => expect([101, 102]).toContain(json.id),
      },
      {
        type: 'app.woocommerce',
        operation: 'getOrder',
        overrides: { storeUrl: 'https://shop.example.com', username: 'ck_test', password: 'cs_test', orderId: '101' },
        method: 'GET',
        path: '/wp-json/wc/v3/orders/101',
        response: { id: 101, status: 'processing' },
        expectOutput: (json) => expect(json.status).toBe('processing'),
      },
      {
        type: 'app.woocommerce',
        operation: 'createProduct',
        overrides: {
          storeUrl: 'https://shop.example.com',
          username: 'ck_test',
          password: 'cs_test',
          name: 'Widget',
          regularPrice: '9.99',
          description: 'Nice',
        },
        method: 'POST',
        path: '/wp-json/wc/v3/products',
        response: { id: 555, name: 'Widget' },
        check: (call) =>
          expect(JSON.parse(call.body ?? '{}')).toEqual({
            name: 'Widget',
            type: 'simple',
            regular_price: '9.99',
            description: 'Nice',
          }),
        expectOutput: (json) => expect(json.id).toBe(555),
      },
      {
        type: 'app.bigcommerce',
        operation: 'listOrders',
        overrides: { token: 'bc-token', storeHash: 'abc123', limit: 5, page: 2 },
        method: 'GET',
        path: '/stores/abc123/v3/orders',
        response: { data: [{ id: 1 }] },
        check: (call) => {
          const url = new URL(call.url);
          expect(url.origin).toBe('https://api.bigcommerce.com');
          expect(call.headers['x-auth-token']).toBe('bc-token');
          expect(url.searchParams.get('limit')).toBe('5');
          expect(url.searchParams.get('page')).toBe('2');
        },
        expectOutput: (json) => expect(json.id).toBe(1),
      },
      {
        type: 'app.bigcommerce',
        operation: 'listProducts',
        overrides: { token: 'bc-token', storeHash: 'abc123', limit: 3, page: 1 },
        method: 'GET',
        path: '/stores/abc123/v3/catalog/products',
        response: { data: [{ id: 2 }] },
        expectOutput: (json) => expect(json.id).toBe(2),
      },
      {
        type: 'app.bigcommerce',
        operation: 'createProduct',
        overrides: { token: 'bc-token', storeHash: 'abc123', name: 'Hat', price: 15.5, description: 'Warm' },
        method: 'POST',
        path: '/stores/abc123/v3/catalog/products',
        response: { data: { id: 3 } },
        check: (call) =>
          expect(JSON.parse(call.body ?? '{}')).toEqual({
            name: 'Hat',
            type: 'physical',
            price: 15.5,
            description: 'Warm',
          }),
        expectOutput: (json) => expect((json.data as { id: number }).id).toBe(3),
      },
      {
        type: 'app.paddle',
        operation: 'listTransactions',
        overrides: { token: 'pdl-token', perPage: 3 },
        method: 'GET',
        path: '/transactions',
        response: { data: [{ id: 'txn_1' }] },
        check: (call) => {
          expect(call.url.startsWith('https://api.paddle.com/')).toBe(true);
          expect(call.headers.authorization).toBe('Bearer pdl-token');
          expect(new URL(call.url).searchParams.get('per_page')).toBe('3');
        },
        expectOutput: (json) => expect(json.id).toBe('txn_1'),
      },
      {
        type: 'app.paddle',
        operation: 'listCustomers',
        overrides: { token: 'pdl-token', perPage: 4 },
        method: 'GET',
        path: '/customers',
        response: { data: [{ id: 'ctm_1' }] },
        expectOutput: (json) => expect(json.id).toBe('ctm_1'),
      },
      {
        type: 'app.paddle',
        operation: 'listSubscriptions',
        overrides: { token: 'pdl-token', perPage: 5 },
        method: 'GET',
        path: '/subscriptions',
        response: { data: [{ id: 'sub_1' }] },
        expectOutput: (json) => expect(json.id).toBe('sub_1'),
      },
      {
        type: 'app.lemon-squeezy',
        operation: 'listOrders',
        overrides: { token: 'ls-token' },
        method: 'GET',
        path: '/v1/orders',
        response: { data: [{ id: '1', type: 'orders' }] },
        check: (call) => {
          expect(call.url.startsWith('https://api.lemonsqueezy.com/v1/')).toBe(true);
          expect(call.headers.authorization).toBe('Bearer ls-token');
          expect(call.headers.accept).toBe('application/vnd.api+json');
        },
        expectOutput: (json) => expect(json.id).toBe('1'),
      },
      {
        type: 'app.lemon-squeezy',
        operation: 'listSubscriptions',
        overrides: { token: 'ls-token' },
        method: 'GET',
        path: '/v1/subscriptions',
        response: { data: [{ id: '2', type: 'subscriptions' }] },
        expectOutput: (json) => expect(json.id).toBe('2'),
      },
      {
        type: 'app.lemon-squeezy',
        operation: 'getSubscription',
        overrides: { token: 'ls-token', subscriptionId: '42' },
        method: 'GET',
        path: '/v1/subscriptions/42',
        response: { data: { id: '42', type: 'subscriptions' } },
        expectOutput: (json) => expect(json.id).toBe('42'),
      },
      {
        type: 'app.gumroad',
        operation: 'listSales',
        overrides: { token: 'gr-token', after: '2026-01-01', before: '2026-02-01' },
        method: 'GET',
        path: '/v2/sales',
        response: { sales: [{ id: 's1' }] },
        check: (call) => {
          const url = new URL(call.url);
          expect(call.url.startsWith('https://api.gumroad.com/v2/')).toBe(true);
          expect(call.headers.authorization).toBe('Bearer gr-token');
          expect(url.searchParams.get('after')).toBe('2026-01-01');
          expect(url.searchParams.get('before')).toBe('2026-02-01');
        },
        expectOutput: (json) => expect(json.id).toBe('s1'),
      },
      {
        type: 'app.gumroad',
        operation: 'getSale',
        overrides: { token: 'gr-token', saleId: 's1' },
        method: 'GET',
        path: '/v2/sales/s1',
        response: { sale: { id: 's1' } },
        expectOutput: (json) => expect(json.id).toBe('s1'),
      },
      {
        type: 'app.gumroad',
        operation: 'listProducts',
        overrides: { token: 'gr-token' },
        method: 'GET',
        path: '/v2/products',
        response: { products: [{ id: 'p1' }] },
        expectOutput: (json) => expect(json.id).toBe('p1'),
      },
      {
        type: 'app.razorpay',
        operation: 'listPayments',
        overrides: { username: 'rzp_test', password: 'secret', count: 5, status: 'captured' },
        method: 'GET',
        path: '/v1/payments',
        response: { items: [{ id: 'pay_1' }] },
        check: (call) => {
          const url = new URL(call.url);
          expect(call.url.startsWith('https://api.razorpay.com/v1/')).toBe(true);
          expect(call.headers.authorization).toBe(`Basic ${btoa('rzp_test:secret')}`);
          expect(url.searchParams.get('count')).toBe('5');
          expect(url.searchParams.get('status')).toBe('captured');
        },
        expectOutput: (json) => expect(json.id).toBe('pay_1'),
      },
      {
        type: 'app.razorpay',
        operation: 'listOrders',
        overrides: { username: 'rzp_test', password: 'secret', count: 5 },
        method: 'GET',
        path: '/v1/orders',
        response: { items: [{ id: 'order_1' }] },
        expectOutput: (json) => expect(json.id).toBe('order_1'),
      },
      {
        type: 'app.razorpay',
        operation: 'createPaymentLink',
        overrides: {
          username: 'rzp_test',
          password: 'secret',
          amount: 50000,
          currency: 'INR',
          description: 'Order',
          customerName: 'Ada',
          customerEmail: 'ada@example.com',
          customerContact: '+919876543210',
        },
        method: 'POST',
        path: '/v1/payment_links',
        response: { id: 'plink_1', short_url: 'https://rzp.io/x' },
        check: (call) =>
          expect(JSON.parse(call.body ?? '{}')).toEqual({
            amount: 50000,
            currency: 'INR',
            description: 'Order',
            customer: { name: 'Ada', email: 'ada@example.com', contact: '+919876543210' },
            notify: { sms: true, email: true },
          }),
        expectOutput: (json) => expect(json.short_url).toBe('https://rzp.io/x'),
      },
    ];

    // One case per operation in the catalog, so no operation goes untested.
    const catalogOps = FINANCE_INTEGRATIONS.flatMap((def) => def.operations.map((op) => `${def.id}.${op.id}`)).sort();
    const caseOps = cases.map((entry) => `${entry.type.slice(4)}.${entry.operation}`).sort();
    expect(caseOps).toEqual(catalogOps);

    for (const entry of cases) {
      const def = getNodeType(entry.type);
      expect(def, entry.type).toBeDefined();
      const { calls, fetchImpl } = captureFetch(() => jsonResponse(entry.response));
      const execution = await runIntegrationNode(
        entry.type,
        { ...entry.overrides, operation: entry.operation },
        fetchImpl,
      );
      expect(execution.status, `${entry.type}.${entry.operation}: ${execution.error ?? ''}`).toBe('success');
      expect(calls, `${entry.type}.${entry.operation} calls`).toHaveLength(1);
      const call = calls[0];
      const url = new URL(call.url);
      expect(call.method, `${entry.type}.${entry.operation} method`).toBe(entry.method);
      expect(url.pathname, `${entry.type}.${entry.operation} path`).toBe(entry.path);
      entry.check?.(call);
      const output = stepOutput(execution, entry.type).output.main;
      expect(output?.length, `${entry.type}.${entry.operation} output`).toBeGreaterThan(0);
      entry.expectOutput?.(output?.[0].json as Record<string, unknown>);
    }
  });

  it('reports a missing store URL before calling the network', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode(
      'app.woocommerce',
      { operation: 'listOrders', username: 'ck_test', password: 'cs_test' },
      fetchImpl,
    );
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Store URL/);
    expect(calls).toHaveLength(0);
  });

  it('requires the auth token for bearer services', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.paypal', { operation: 'captureOrder', orderId: 'ORDER1' }, fetchImpl);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/PayPal access token/);
    expect(calls).toHaveLength(0);
  });
});
