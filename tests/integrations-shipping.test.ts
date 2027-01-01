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
    id: 'wf_shipping',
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

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ orderId: 'ORD-1' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { orderId: 'ORD-1' } });
}

describe('shipping integrations catalog', () => {
  it('includes all eight shipping services with an operation picker', () => {
    for (const id of [
      'shipengine',
      'shippo',
      'aftership',
      '17track',
      'ship24',
      'trackingmore',
      'delhivery',
      'shiprocket',
    ]) {
      expect(INTEGRATIONS.some((entry) => entry.id === id), id).toBe(true);
      const def = getNodeType(`app.${id}`);
      expect(def, id).toBeDefined();
      expect(def?.fields.some((field) => field.key === 'operation')).toBe(true);
    }
  });
});

describe('ShipEngine', () => {
  it('lists shipments, carriers, labels with an API-Key header and tracks a package', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/tracking')) return jsonResponse({ tracking_number: '1Z999', status_code: 'DE' });
      if (call.url.includes('/carriers')) return jsonResponse({ carriers: [{ carrier_id: 'se-1', carrier_code: 'usps' }] });
      if (call.url.includes('/labels')) return jsonResponse({ labels: [{ label_id: 'lbl-1' }, { label_id: 'lbl-2' }] });
      return jsonResponse({ shipments: [{ shipment_id: 'se-1' }, { shipment_id: 'se-2' }] });
    });

    const shipments = await runIntegrationNode(
      'app.shipengine',
      { operation: 'listShipments', token: 'se_test_key', page: 2, pageSize: 10 },
      fetchImpl,
    );
    expect(shipments.status).toBe('success');
    const shipmentUrl = new URL(calls[0].url);
    expect(shipmentUrl.origin + shipmentUrl.pathname).toBe('https://api.shipengine.com/v1/shipments');
    expect(shipmentUrl.searchParams.get('page')).toBe('2');
    expect(shipmentUrl.searchParams.get('page_size')).toBe('10');
    expect(calls[0].headers['api-key']).toBe('se_test_key');
    expect(stepOutput(shipments, 'app.shipengine').output.main?.map((item) => item.json.shipment_id)).toEqual([
      'se-1',
      'se-2',
    ]);

    const carriers = await runIntegrationNode(
      'app.shipengine',
      { operation: 'listCarriers', token: 'se_test_key', page: 1, pageSize: 25 },
      fetchImpl,
    );
    expect(carriers.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v1/carriers');
    expect(calls[1].headers['api-key']).toBe('se_test_key');
    expect(stepOutput(carriers, 'app.shipengine').output.main?.[0].json.carrier_code).toBe('usps');

    const labels = await runIntegrationNode(
      'app.shipengine',
      { operation: 'listLabels', token: 'se_test_key', labelStatus: 'completed', page: 1, pageSize: 25 },
      fetchImpl,
    );
    expect(labels.status).toBe('success');
    const labelUrl = new URL(calls[2].url);
    expect(labelUrl.pathname).toBe('/v1/labels');
    expect(labelUrl.searchParams.get('label_status')).toBe('completed');
    expect(stepOutput(labels, 'app.shipengine').output.main).toHaveLength(2);

    const tracked = await runIntegrationNode(
      'app.shipengine',
      { operation: 'track', token: 'se_test_key', carrierCode: 'usps', trackingNumber: '1Z999' },
      fetchImpl,
    );
    expect(tracked.status).toBe('success');
    const trackUrl = new URL(calls[3].url);
    expect(trackUrl.pathname).toBe('/v1/tracking');
    expect(trackUrl.searchParams.get('carrier_code')).toBe('usps');
    expect(trackUrl.searchParams.get('tracking_number')).toBe('1Z999');
    expect(stepOutput(tracked, 'app.shipengine').output.main?.[0].json.status_code).toBe('DE');
  });

  it('fails with a clear message when the API key is missing', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.shipengine', { operation: 'listCarriers', token: '' }, fetchImpl);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/needs ShipEngine API key/);
    expect(calls).toHaveLength(0);
  });
});

describe('Shippo', () => {
  it('lists shipments, gets a shipment, lists label transactions, and creates a shipment', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ object_id: 'ship-new', rates: [{ amount: '5.20' }] });
      if (call.url.includes('/transactions/')) return jsonResponse({ results: [{ object_id: 'txn-1' }] });
      if (call.url.match(/\/shipments\/[^/?]+\//)) return jsonResponse({ object_id: 'ship-1', status: 'SUCCESS' });
      return jsonResponse({ results: [{ object_id: 'ship-1' }, { object_id: 'ship-2' }] });
    });

    const shipments = await runIntegrationNode(
      'app.shippo',
      { operation: 'listShipments', token: 'ShippoToken shippo_test_123', page: 1 },
      fetchImpl,
    );
    expect(shipments.status).toBe('success');
    expect(new URL(calls[0].url).pathname).toBe('/shipments/');
    expect(new URL(calls[0].url).searchParams.get('page')).toBe('1');
    expect(calls[0].headers.authorization).toBe('ShippoToken shippo_test_123');
    expect(calls[0].headers['shippo-api-version']).toBe('2018-02-08');
    expect(stepOutput(shipments, 'app.shippo').output.main?.map((item) => item.json.object_id)).toEqual([
      'ship-1',
      'ship-2',
    ]);

    const one = await runIntegrationNode(
      'app.shippo',
      { operation: 'getShipment', token: 'ShippoToken shippo_test_123', shipmentId: 'ship-1' },
      fetchImpl,
    );
    expect(one.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/shipments/ship-1/');
    expect(stepOutput(one, 'app.shippo').output.main?.[0].json.status).toBe('SUCCESS');

    const transactions = await runIntegrationNode(
      'app.shippo',
      { operation: 'listTransactions', token: 'ShippoToken shippo_test_123', page: 1 },
      fetchImpl,
    );
    expect(transactions.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/transactions/');
    expect(stepOutput(transactions, 'app.shippo').output.main?.[0].json.object_id).toBe('txn-1');

    const created = await runIntegrationNode(
      'app.shippo',
      {
        operation: 'createShipment',
        token: 'ShippoToken shippo_test_123',
        addressFrom: '{"name":"Ada","city":"San Francisco","country":"US"}',
        addressTo: '{"name":"Grace","city":"Seattle","country":"US"}',
        parcels: '[{"length":"5","width":"5","height":"5","distance_unit":"in","weight":"2","mass_unit":"lb"}]',
      },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[3].method).toBe('POST');
    expect(new URL(calls[3].url).pathname).toBe('/shipments/');
    expect(JSON.parse(calls[3].body ?? '{}')).toEqual({
      address_from: { name: 'Ada', city: 'San Francisco', country: 'US' },
      address_to: { name: 'Grace', city: 'Seattle', country: 'US' },
      parcels: [{ length: '5', width: '5', height: '5', distance_unit: 'in', weight: '2', mass_unit: 'lb' }],
      async: false,
    });
    expect(stepOutput(created, 'app.shippo').output.main?.[0].json.object_id).toBe('ship-new');
  });
});

describe('AfterShip', () => {
  it('lists trackings, creates a tracking, and lists couriers with as-api-key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ data: { tracking: { id: 'trk-1', tag: 'Pending' } } });
      if (call.url.includes('/couriers')) {
        return jsonResponse({ data: { total: 1, couriers: [{ slug: 'usps', name: 'USPS' }] } });
      }
      return jsonResponse({ data: { trackings: [{ id: 'trk-1', tracking_number: '9400' }, { id: 'trk-2' }] } });
    });

    const trackings = await runIntegrationNode(
      'app.aftership',
      { operation: 'listTrackings', token: 'asat_key', limit: 5, keyword: '9400' },
      fetchImpl,
    );
    expect(trackings.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.aftership.com/tracking/2026-07/trackings');
    expect(listUrl.searchParams.get('limit')).toBe('5');
    expect(listUrl.searchParams.get('keyword')).toBe('9400');
    expect(calls[0].headers['as-api-key']).toBe('asat_key');
    expect(stepOutput(trackings, 'app.aftership').output.main?.map((item) => item.json.id)).toEqual([
      'trk-1',
      'trk-2',
    ]);

    const created = await runIntegrationNode(
      'app.aftership',
      { operation: 'createTracking', token: 'asat_key', trackingNumber: '9405511202575421535949', slug: '' },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[1].method).toBe('POST');
    expect(new URL(calls[1].url).pathname).toBe('/tracking/2026-07/trackings');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ tracking_number: '9405511202575421535949' });
    expect(stepOutput(created, 'app.aftership').output.main?.[0].json.data.tracking.id).toBe('trk-1');

    const couriers = await runIntegrationNode(
      'app.aftership',
      { operation: 'listCouriers', token: 'asat_key', active: 'true' },
      fetchImpl,
    );
    expect(couriers.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/tracking/2026-07/couriers');
    expect(new URL(calls[2].url).searchParams.get('active')).toBe('true');
    expect(stepOutput(couriers, 'app.aftership').output.main?.[0].json.slug).toBe('usps');
  });
});

describe('17TRACK', () => {
  it('registers, reads details, searches trackings, and reads quota with 17token', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/register')) return jsonResponse({ code: 0, data: { accepted: [{ number: 'RR123456789CN' }] } });
      if (call.url.endsWith('/gettrackinfo')) {
        return jsonResponse({ code: 0, data: { accepted: [{ number: 'RR123456789CN', track_info: {} }] } });
      }
      if (call.url.endsWith('/gettracklist')) return jsonResponse({ code: 0, data: { accepted: [] } });
      return jsonResponse({ code: 0, data: { quota_total: 100, quota_remain: 97 } });
    });

    const registered = await runIntegrationNode(
      'app.17track',
      { operation: 'register', token: '17-key', trackingNumber: 'RR123456789CN', carrier: '', tag: 'ORDER-1' },
      fetchImpl,
    );
    expect(registered.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe(
      'https://api.17track.net/track/v2.4/register',
    );
    expect(calls[0].headers['17token']).toBe('17-key');
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0].body ?? '[]')).toEqual([{ number: 'RR123456789CN', tag: 'ORDER-1' }]);
    expect(stepOutput(registered, 'app.17track').output.main?.[0].json.data.accepted[0].number).toBe(
      'RR123456789CN',
    );

    const info = await runIntegrationNode(
      'app.17track',
      { operation: 'getTrackInfo', token: '17-key', trackingNumber: 'RR123456789CN', carrier: '3011' },
      fetchImpl,
    );
    expect(info.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/track/v2.4/gettrackinfo');
    expect(JSON.parse(calls[1].body ?? '[]')).toEqual([{ number: 'RR123456789CN', carrier: 3011 }]);

    const list = await runIntegrationNode(
      'app.17track',
      { operation: 'getTrackList', token: '17-key', page: 2, filterNumbers: 'RR123456789CN,RR111111111CN' },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/track/v2.4/gettracklist');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ page_no: 2, number: 'RR123456789CN,RR111111111CN' });

    const quota = await runIntegrationNode('app.17track', { operation: 'getQuota', token: '17-key' }, fetchImpl);
    expect(quota.status).toBe('success');
    expect(calls[3].method).toBe('POST');
    expect(new URL(calls[3].url).pathname).toBe('/track/v2.4/getquota');
    expect(calls[3].body).toBeUndefined();
    expect(stepOutput(quota, 'app.17track').output.main?.[0].json.data.quota_remain).toBe(97);
  });
});

describe('Ship24', () => {
  it('tracks now, creates a tracker, gets results, and lists couriers with a bearer key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/couriers')) return jsonResponse({ data: { couriers: [{ courierCode: 'us-post' }] } });
      if (call.method === 'GET') {
        return jsonResponse({ data: { tracker: { trackerId: 'trk-1' }, tracking: { statusMilestone: 'InTransit' } } });
      }
      return jsonResponse({ data: { tracker: { trackerId: 'trk-1' } } });
    });

    const tracked = await runIntegrationNode(
      'app.ship24',
      { operation: 'track', token: 'apik_test', trackingNumber: '9400115901047177598206' },
      fetchImpl,
    );
    expect(tracked.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe(
      'https://api.ship24.com/public/v1/trackers/track',
    );
    expect(calls[0].headers.authorization).toBe('Bearer apik_test');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ trackingNumber: '9400115901047177598206' });
    expect(stepOutput(tracked, 'app.ship24').output.main?.[0].json.data.tracker.trackerId).toBe('trk-1');

    const created = await runIntegrationNode(
      'app.ship24',
      { operation: 'createTracker', token: 'apik_test', trackingNumber: '9400115901047177598206' },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/public/v1/trackers');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ trackingNumber: '9400115901047177598206' });

    const results = await runIntegrationNode(
      'app.ship24',
      { operation: 'getResults', token: 'apik_test', trackerId: 'trk-1' },
      fetchImpl,
    );
    expect(results.status).toBe('success');
    expect(calls[2].method).toBe('GET');
    expect(new URL(calls[2].url).pathname).toBe('/public/v1/trackers/trk-1/results');
    expect(stepOutput(results, 'app.ship24').output.main?.[0].json.data.tracking.statusMilestone).toBe(
      'InTransit',
    );

    const couriers = await runIntegrationNode('app.ship24', { operation: 'listCouriers', token: 'apik_test' }, fetchImpl);
    expect(couriers.status).toBe('success');
    expect(new URL(calls[3].url).pathname).toBe('/public/v1/couriers');
    expect(stepOutput(couriers, 'app.ship24').output.main?.[0].json.data).toEqual({
      couriers: [{ courierCode: 'us-post' }],
    });
  });
});

describe('TrackingMore', () => {
  it('creates a tracking, gets results, and lists couriers with Tracking-Api-Key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/couriers/all')) {
        return jsonResponse({ meta: { code: 200 }, data: [{ courier_code: 'usps', courier_name: 'USPS' }] });
      }
      if (call.method === 'POST') {
        return jsonResponse({ meta: { code: 200 }, data: { tracking: { tracking_number: '771066256450' } } });
      }
      return jsonResponse({
        meta: { code: 200 },
        data: { trackings: [{ tracking_number: '771066256450' }, { tracking_number: '771066256451' }] },
      });
    });

    const created = await runIntegrationNode(
      'app.trackingmore',
      { operation: 'createTracking', token: 'tm-key', trackingNumber: '771066256450', courierCode: 'usps' },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(new URL(calls[0].url).origin + new URL(calls[0].url).pathname).toBe(
      'https://api.trackingmore.com/v4/trackings/create',
    );
    expect(calls[0].headers['tracking-api-key']).toBe('tm-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      tracking_number: '771066256450',
      courier_code: 'usps',
    });
    expect(stepOutput(created, 'app.trackingmore').output.main?.[0].json.data.tracking.tracking_number).toBe(
      '771066256450',
    );

    const results = await runIntegrationNode(
      'app.trackingmore',
      { operation: 'getTrackings', token: 'tm-key', trackingNumbers: '771066256450,771066256451', courierCode: '' },
      fetchImpl,
    );
    expect(results.status).toBe('success');
    const getUrl = new URL(calls[1].url);
    expect(getUrl.pathname).toBe('/v4/trackings/get');
    expect(getUrl.searchParams.get('tracking_numbers')).toBe('771066256450,771066256451');
    expect(getUrl.searchParams.has('courier_code')).toBe(false);
    expect(stepOutput(results, 'app.trackingmore').output.main?.map((item) => item.json.tracking_number)).toEqual([
      '771066256450',
      '771066256451',
    ]);

    const couriers = await runIntegrationNode('app.trackingmore', { operation: 'listCouriers', token: 'tm-key' }, fetchImpl);
    expect(couriers.status).toBe('success');
    expect(calls[2].method).toBe('GET');
    expect(new URL(calls[2].url).pathname).toBe('/v4/couriers/all');
    expect(stepOutput(couriers, 'app.trackingmore').output.main?.[0].json.courier_code).toBe('usps');
  });
});

describe('Delhivery', () => {
  it('tracks by waybill, tracks by reference, and checks a pincode with a Token header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('pin-codes')) {
        return jsonResponse({ delivery_codes: [{ postal_code: { pin: '110001' }, is_prepaid: 'Y' }] });
      }
      return jsonResponse({ ShipmentData: [{ Shipment: { AWB: '1122345678722', Status: { Status: 'Delivered' } } }] });
    });

    const tracked = await runIntegrationNode(
      'app.delhivery',
      { operation: 'track', token: 'Token delhivery-key', waybill: '1122345678722' },
      fetchImpl,
    );
    expect(tracked.status).toBe('success');
    const trackUrl = new URL(calls[0].url);
    expect(trackUrl.origin + trackUrl.pathname).toBe('https://track.delhivery.com/api/v1/packages/json/');
    expect(trackUrl.searchParams.get('waybill')).toBe('1122345678722');
    expect(calls[0].headers.authorization).toBe('Token delhivery-key');
    expect(stepOutput(tracked, 'app.delhivery').output.main?.[0].json.ShipmentData[0].Shipment.Status.Status).toBe(
      'Delivered',
    );

    const byRef = await runIntegrationNode(
      'app.delhivery',
      { operation: 'trackByRef', token: 'Token delhivery-key', refIds: 'ORDER-1' },
      fetchImpl,
    );
    expect(byRef.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('ref_ids')).toBe('ORDER-1');

    const pincode = await runIntegrationNode(
      'app.delhivery',
      { operation: 'checkPincode', token: 'Token delhivery-key', pincode: '110001' },
      fetchImpl,
    );
    expect(pincode.status).toBe('success');
    const pinUrl = new URL(calls[2].url);
    expect(pinUrl.pathname).toBe('/c/api/pin-codes/json/');
    expect(pinUrl.searchParams.get('filter_codes')).toBe('110001');
    expect(stepOutput(pincode, 'app.delhivery').output.main?.[0].json.delivery_codes[0].is_prepaid).toBe('Y');
  });
});

describe('Shiprocket', () => {
  it('lists orders, gets an order, and tracks a shipment with a bearer token', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/courier/track/shipment/')) {
        return jsonResponse({ tracking_data: { track_status: 1, shipment_track: [{ current_status: 'DELIVERED' }] } });
      }
      if (call.url.includes('/orders/show/')) {
        return jsonResponse({ data: { id: 12345, status: 'NEW', shipments: [{ id: 98765 }] } });
      }
      return jsonResponse({ data: [{ id: 12345, status: 'NEW' }], meta: { count: 1 } });
    });

    const orders = await runIntegrationNode(
      'app.shiprocket',
      { operation: 'listOrders', token: 'sr-token', page: 1, search: 'ORD-1' },
      fetchImpl,
    );
    expect(orders.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://apiv2.shiprocket.in/v1/external/orders');
    expect(listUrl.searchParams.get('page')).toBe('1');
    expect(listUrl.searchParams.get('search')).toBe('ORD-1');
    expect(calls[0].headers.authorization).toBe('Bearer sr-token');
    expect(stepOutput(orders, 'app.shiprocket').output.main?.[0].json.data[0].id).toBe(12345);

    const order = await runIntegrationNode(
      'app.shiprocket',
      { operation: 'getOrder', token: 'sr-token', id: '12345' },
      fetchImpl,
    );
    expect(order.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v1/external/orders/show/12345');
    expect(stepOutput(order, 'app.shiprocket').output.main?.[0].json.data.status).toBe('NEW');

    const tracked = await runIntegrationNode(
      'app.shiprocket',
      { operation: 'trackShipment', token: 'sr-token', shipmentId: '98765' },
      fetchImpl,
    );
    expect(tracked.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v1/external/courier/track/shipment/98765');
    expect(
      stepOutput(tracked, 'app.shiprocket').output.main?.[0].json.tracking_data.shipment_track[0].current_status,
    ).toBe('DELIVERED');
  });

  it('fails with a clear message when the bearer token is missing', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.shiprocket', { operation: 'listOrders', token: '' }, fetchImpl);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/needs Shiprocket API token/);
    expect(calls).toHaveLength(0);
  });
});
