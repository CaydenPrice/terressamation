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
    id: 'wf_ecommerce_more',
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
  return step as typeof step & { output: { main?: { json: Record<string, any> }[] } };
}

function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

describe('ecommerce and fulfillment integrations', () => {
  it('Printful lists products and orders, and calculates shipping rates', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/shipping/rates')) return jsonResponse({ code: 200, result: { standard: { rate: '5.00' } } });
      if (call.url.includes('/orders')) return jsonResponse({ code: 200, result: [{ id: 42, status: 'pending' }] });
      return jsonResponse({ code: 200, result: [{ id: 1, model: 'T-Shirt' }] });
    });

    const products = await runIntegrationNode(
      'app.printful',
      { operation: 'listProducts', token: 'pf-token', categoryId: '24' },
      fetchImpl,
    );
    expect(products.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.authorization).toBe('Bearer pf-token');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe('https://api.printful.com/products');
    expect(stepOutput(products, 'app.printful').output.main?.map((item) => item.json.model)).toEqual(['T-Shirt']);

    const orders = await runIntegrationNode(
      'app.printful',
      { operation: 'listOrders', token: 'pf-token', status: 'pending' },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('status')).toBe('pending');
    expect(stepOutput(orders, 'app.printful').output.main?.[0].json.id).toBe(42);

    const rates = await runIntegrationNode(
      'app.printful',
      {
        operation: 'calculateShippingRates',
        token: 'pf-token',
        recipientCountryCode: 'US',
        recipientZip: '91311',
        items: '[{"variant_id": 4011, "quantity": 2}]',
      },
      fetchImpl,
    );
    expect(rates.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({
      recipient: { country_code: 'US', zip: '91311' },
      items: [{ variant_id: 4011, quantity: 2 }],
    });
    expect(stepOutput(rates, 'app.printful').output.main?.[0].json.standard.rate).toBe('5.00');
  });

  it('Printify lists shops, shop products, and shop orders with the required user agent', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/shops.json')) return jsonResponse([{ id: 123, title: 'My Shop' }]);
      if (call.url.includes('/products.json')) return jsonResponse({ data: [{ id: 'p1', title: 'Hoodie' }], current_page: 1 });
      return jsonResponse({ data: [{ id: 'o1', status: 'pending' }], current_page: 1 });
    });

    const shops = await runIntegrationNode('app.printify', { operation: 'listShops', token: 'pr-token' }, fetchImpl);
    expect(shops.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('Bearer pr-token');
    expect(calls[0].headers['user-agent']).toBe('Terressamation');
    expect(new URL(calls[0].url).pathname).toBe('/v1/shops.json');
    expect(stepOutput(shops, 'app.printify').output.main?.[0].json.title).toBe('My Shop');

    const products = await runIntegrationNode(
      'app.printify',
      { operation: 'listProducts', token: 'pr-token', shopId: '123', limit: 10, page: 2 },
      fetchImpl,
    );
    expect(products.status).toBe('success');
    const productsUrl = new URL(calls[1].url);
    expect(productsUrl.pathname).toBe('/v1/shops/123/products.json');
    expect(productsUrl.searchParams.get('limit')).toBe('10');
    expect(productsUrl.searchParams.get('page')).toBe('2');
    expect(stepOutput(products, 'app.printify').output.main?.[0].json.title).toBe('Hoodie');

    const orders = await runIntegrationNode(
      'app.printify',
      { operation: 'listOrders', token: 'pr-token', shopId: '123', status: 'fulfilled' },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    const ordersUrl = new URL(calls[2].url);
    expect(ordersUrl.pathname).toBe('/v1/shops/123/orders.json');
    expect(ordersUrl.searchParams.get('status')).toBe('fulfilled');
    expect(stepOutput(orders, 'app.printify').output.main?.[0].json.id).toBe('o1');
  });

  it('Recharge lists subscriptions, customers, and orders with its token and version headers', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/subscriptions')) return jsonResponse({ subscriptions: [{ id: 1, status: 'active' }], next_cursor: 'abc' });
      if (call.url.includes('/customers')) return jsonResponse({ customers: [{ id: 2, email: 'ada@example.com' }] });
      return jsonResponse({ orders: [{ id: 3, status: 'processed' }] });
    });

    const subs = await runIntegrationNode(
      'app.recharge',
      { operation: 'listSubscriptions', token: 'rc-token', limit: 10, status: 'active' },
      fetchImpl,
    );
    expect(subs.status).toBe('success');
    expect(calls[0].headers['x-recharge-access-token']).toBe('rc-token');
    expect(calls[0].headers['x-recharge-version']).toBe('v2');
    const subsUrl = new URL(calls[0].url);
    expect(subsUrl.origin + subsUrl.pathname).toBe('https://api.rechargeapps.com/subscriptions');
    expect(subsUrl.searchParams.get('limit')).toBe('10');
    expect(subsUrl.searchParams.get('status')).toBe('active');
    expect(stepOutput(subs, 'app.recharge').output.main?.[0].json.status).toBe('active');

    const customers = await runIntegrationNode(
      'app.recharge',
      { operation: 'listCustomers', token: 'rc-token', email: 'ada@example.com' },
      fetchImpl,
    );
    expect(customers.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/customers');
    expect(new URL(calls[1].url).searchParams.get('email')).toBe('ada@example.com');
    expect(stepOutput(customers, 'app.recharge').output.main?.[0].json.email).toBe('ada@example.com');

    const orders = await runIntegrationNode(
      'app.recharge',
      { operation: 'listOrders', token: 'rc-token', cursor: 'abc' },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/orders');
    expect(new URL(calls[2].url).searchParams.get('cursor')).toBe('abc');
    expect(stepOutput(orders, 'app.recharge').output.main?.[0].json.status).toBe('processed');
  });

  it('Medusa reads products, orders, and customers from the configured site URL', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/admin/products')) return jsonResponse({ products: [{ id: 'prod_1', title: 'Mug' }], count: 1 });
      if (call.url.includes('/admin/orders')) return jsonResponse({ orders: [{ id: 'order_1', status: 'pending' }], count: 1 });
      return jsonResponse({ customers: [{ id: 'cus_1', email: 'ada@example.com' }], count: 1 });
    });

    const base = { medusaUrl: 'https://shop.example.com', token: 'Basic sk_test_123' };
    const products = await runIntegrationNode(
      'app.medusa',
      { ...base, operation: 'listProducts', limit: 5, offset: 0 },
      fetchImpl,
    );
    expect(products.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('Basic sk_test_123');
    const productsUrl = new URL(calls[0].url);
    expect(productsUrl.origin + productsUrl.pathname).toBe('https://shop.example.com/admin/products');
    expect(productsUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(products, 'app.medusa').output.main?.[0].json.title).toBe('Mug');

    const orders = await runIntegrationNode(
      'app.medusa',
      { ...base, operation: 'listOrders', limit: 10, offset: 5 },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    expect(new URL(calls[1].url).origin + new URL(calls[1].url).pathname).toBe('https://shop.example.com/admin/orders');
    expect(new URL(calls[1].url).searchParams.get('offset')).toBe('5');
    expect(stepOutput(orders, 'app.medusa').output.main?.[0].json.status).toBe('pending');

    const customers = await runIntegrationNode('app.medusa', { ...base, operation: 'listCustomers' }, fetchImpl);
    expect(customers.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/admin/customers');
    expect(stepOutput(customers, 'app.medusa').output.main?.[0].json.email).toBe('ada@example.com');

    const missingUrl = await runIntegrationNode(
      'app.medusa',
      { token: 'Basic sk_test_123', operation: 'listProducts' },
      fetchImpl,
    );
    expect(missingUrl.status).toBe('error');
    expect(missingUrl.error).toMatch(/Medusa site URL/);
  });

  it('ShipStation lists orders, shipments, and carriers with basic auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/shipments')) return jsonResponse({ shipments: [{ shipmentId: 9, trackingNumber: '1Z' }] });
      if (call.url.includes('/carriers')) return jsonResponse([{ name: 'FedEx', code: 'fedex' }]);
      return jsonResponse({ orders: [{ orderId: 7, orderNumber: 'A-100' }] });
    });

    const orders = await runIntegrationNode(
      'app.shipstation',
      { operation: 'listOrders', username: 'ss-key', password: 'ss-secret', orderStatus: 'awaiting_shipment', page: 2, pageSize: 25 },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    const auth = calls[0].headers.authorization;
    expect(auth.startsWith('Basic ')).toBe(true);
    expect(Buffer.from(auth.slice(6), 'base64').toString()).toBe('ss-key:ss-secret');
    const ordersUrl = new URL(calls[0].url);
    expect(ordersUrl.origin + ordersUrl.pathname).toBe('https://ssapi.shipstation.com/orders');
    expect(ordersUrl.searchParams.get('orderStatus')).toBe('awaiting_shipment');
    expect(ordersUrl.searchParams.get('page')).toBe('2');
    expect(ordersUrl.searchParams.get('pageSize')).toBe('25');
    expect(stepOutput(orders, 'app.shipstation').output.main?.[0].json.orderNumber).toBe('A-100');

    const shipments = await runIntegrationNode(
      'app.shipstation',
      { operation: 'listShipments', username: 'ss-key', password: 'ss-secret', trackingNumber: '1Z' },
      fetchImpl,
    );
    expect(shipments.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/shipments');
    expect(new URL(calls[1].url).searchParams.get('trackingNumber')).toBe('1Z');
    expect(stepOutput(shipments, 'app.shipstation').output.main?.[0].json.trackingNumber).toBe('1Z');

    const carriers = await runIntegrationNode('app.shipstation', { operation: 'listCarriers', username: 'ss-key', password: 'ss-secret' }, fetchImpl);
    expect(carriers.status).toBe('success');
    expect(stepOutput(carriers, 'app.shipstation').output.main?.[0].json.code).toBe('fedex');
  });

  it('Channable lists projects and orders, and gets one order with the company and project IDs', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/projects/456/orders/ord-1')) return jsonResponse({ id: 'ord-1', status: 'shipped' });
      if (call.url.includes('/projects/456/orders')) return jsonResponse({ orders: [{ id: 'ord-1', status: 'waiting' }], total: 1 });
      return jsonResponse({ projects: [{ id: 456, name: 'Webshop' }] });
    });

    const projects = await runIntegrationNode(
      'app.channable',
      { operation: 'listProjects', token: 'ch-token', companyId: '123' },
      fetchImpl,
    );
    expect(projects.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('Bearer ch-token');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe(
      'https://api.channable.com/v1/companies/123/projects',
    );
    expect(stepOutput(projects, 'app.channable').output.main?.[0].json.name).toBe('Webshop');

    const orders = await runIntegrationNode(
      'app.channable',
      { operation: 'listOrders', token: 'ch-token', companyId: '123', projectId: '456', status: 'waiting', limit: 20, offset: 0 },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    const ordersUrl = new URL(calls[1].url);
    expect(ordersUrl.pathname).toBe('/v1/companies/123/projects/456/orders');
    expect(ordersUrl.searchParams.get('status')).toBe('waiting');
    expect(ordersUrl.searchParams.get('limit')).toBe('20');
    expect(stepOutput(orders, 'app.channable').output.main?.[0].json.id).toBe('ord-1');

    const order = await runIntegrationNode(
      'app.channable',
      { operation: 'getOrder', token: 'ch-token', companyId: '123', projectId: '456', orderId: 'ord-1' },
      fetchImpl,
    );
    expect(order.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v1/companies/123/projects/456/orders/ord-1');
    expect(stepOutput(order, 'app.channable').output.main?.[0].json.status).toBe('shipped');

    const missing = await runIntegrationNode(
      'app.channable',
      { operation: 'listProjects', token: 'ch-token', companyId: '' },
      fetchImpl,
    );
    expect(missing.status).toBe('error');
    expect(missing.error).toMatch(/Company ID/);
  });

  it('Faire lists orders and products, and gets one order or product with its access token', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/orders/ord-9')) return jsonResponse({ id: 'ord-9', state: 'PROCESSING' });
      if (call.url.includes('/orders')) return jsonResponse({ orders: [{ id: 'ord-9', state: 'NEW' }], cursor: 'next-1' });
      if (call.url.includes('/products/p-1')) return jsonResponse({ id: 'p-1', name: 'Candle' });
      return jsonResponse({ products: [{ id: 'p-1', name: 'Candle' }], cursor: '' });
    });

    const orders = await runIntegrationNode(
      'app.faire',
      { operation: 'listOrders', token: 'faire-token', limit: 25, cursor: 'abc' },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    expect(calls[0].headers['x-faire-access-token']).toBe('faire-token');
    const ordersUrl = new URL(calls[0].url);
    expect(ordersUrl.origin + ordersUrl.pathname).toBe('https://faire.com/external-api/v2/orders');
    expect(ordersUrl.searchParams.get('limit')).toBe('25');
    expect(ordersUrl.searchParams.get('cursor')).toBe('abc');
    expect(stepOutput(orders, 'app.faire').output.main?.[0].json.state).toBe('NEW');

    const order = await runIntegrationNode(
      'app.faire',
      { operation: 'getOrder', token: 'faire-token', orderId: 'ord-9' },
      fetchImpl,
    );
    expect(order.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/external-api/v2/orders/ord-9');
    expect(stepOutput(order, 'app.faire').output.main?.[0].json.state).toBe('PROCESSING');

    const products = await runIntegrationNode(
      'app.faire',
      { operation: 'listProducts', token: 'faire-token', limit: 10, page: 2 },
      fetchImpl,
    );
    expect(products.status).toBe('success');
    const productsUrl = new URL(calls[2].url);
    expect(productsUrl.pathname).toBe('/external-api/v2/products');
    expect(productsUrl.searchParams.get('limit')).toBe('10');
    expect(productsUrl.searchParams.get('page')).toBe('2');
    expect(stepOutput(products, 'app.faire').output.main?.[0].json.name).toBe('Candle');

    const product = await runIntegrationNode(
      'app.faire',
      { operation: 'getProduct', token: 'faire-token', productId: 'p-1' },
      fetchImpl,
    );
    expect(product.status).toBe('success');
    expect(new URL(calls[3].url).pathname).toBe('/external-api/v2/products/p-1');
    expect(stepOutput(product, 'app.faire').output.main?.[0].json.name).toBe('Candle');
  });

  it('Zoho Inventory lists items, sales orders, and contacts with an organization ID', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/items')) return jsonResponse({ code: 0, items: [{ item_id: '1', name: 'Widget' }] });
      if (call.url.includes('/salesorders')) return jsonResponse({ code: 0, salesorders: [{ salesorder_id: '2', status: 'open' }] });
      return jsonResponse({ code: 0, contacts: [{ contact_id: '3', contact_name: 'Ada' }] });
    });

    const base = { token: 'Zoho-oauthtoken tok-123', organizationId: '10234695' };
    const items = await runIntegrationNode(
      'app.zoho-inventory',
      { ...base, operation: 'listItems', searchText: 'widget' },
      fetchImpl,
    );
    expect(items.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('Zoho-oauthtoken tok-123');
    const itemsUrl = new URL(calls[0].url);
    expect(itemsUrl.origin + itemsUrl.pathname).toBe('https://zohoapis.com/inventory/v1/items');
    expect(itemsUrl.searchParams.get('organization_id')).toBe('10234695');
    expect(itemsUrl.searchParams.get('search_text')).toBe('widget');
    expect(stepOutput(items, 'app.zoho-inventory').output.main?.[0].json.name).toBe('Widget');

    const orders = await runIntegrationNode(
      'app.zoho-inventory',
      { ...base, operation: 'listSalesOrders', status: 'open' },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/inventory/v1/salesorders');
    expect(new URL(calls[1].url).searchParams.get('status')).toBe('open');
    expect(stepOutput(orders, 'app.zoho-inventory').output.main?.[0].json.salesorder_id).toBe('2');

    const contacts = await runIntegrationNode('app.zoho-inventory', { ...base, operation: 'listContacts' }, fetchImpl);
    expect(contacts.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/inventory/v1/contacts');
    expect(stepOutput(contacts, 'app.zoho-inventory').output.main?.[0].json.contact_name).toBe('Ada');

    const customUrl = await runIntegrationNode(
      'app.zoho-inventory',
      { ...base, operation: 'listItems', zohoUrl: 'https://zohoapis.eu/inventory/v1' },
      fetchImpl,
    );
    expect(customUrl.status).toBe('success');
    expect(new URL(calls[3].url).origin).toBe('https://zohoapis.eu');
  });
});
