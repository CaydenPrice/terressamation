import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { MESSAGING_MORE_INTEGRATIONS } from '../shared/integrations/messaging-more';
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

function makeWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_messaging_more',
    name: 'Messaging integration test',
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? 'OK' : 'Accepted',
    headers: { 'content-type': 'application/json' },
  });
}

async function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow([trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string) {
  const step = execution.steps.find((entry) => entry.nodeType === type);
  if (!step) throw new Error(`Missing step for ${type}`);
  return step;
}

function jsonOf(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string, index = 0): Record<string, any> {
  const step = stepOutput(execution, type);
  const item = step.output.main?.[index];
  if (!item) throw new Error(`Missing output item for ${type}`);
  return item.json as Record<string, any>;
}

describe('messaging integrations catalog', () => {
  it('ships 8 integrations with operation pickers and valid defaults', () => {
    expect(MESSAGING_MORE_INTEGRATIONS).toHaveLength(8);
    for (const integration of MESSAGING_MORE_INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(def?.fields.some((field) => field.key === 'operation')).toBe(true);
      expect(integration.operations.length).toBeGreaterThanOrEqual(2);
      expect(integration.description.length).toBeGreaterThan(25);
      for (const op of integration.operations) {
        for (const field of op.fields ?? []) {
          expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        }
      }
    }
  });
});

describe('messaging integrations', () => {
  it('Plivo: sends SMS, lists messages, and reads account details with Basic auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ message_uuid: 'uuid-1', api_id: 'api-1' });
      if (call.url.includes('limit=')) {
        return jsonResponse({
          objects: [{ message_uuid: 'uuid-1', message_state: 'delivered', message_direction: 'outbound' }],
          meta: { limit: 10, offset: 0, total_count: 1 },
        });
      }
      return jsonResponse({ auth_id: 'MA123', name: 'Acme', account_type: 'full' });
    });

    const send = await runIntegrationNode(
      'app.plivo',
      {
        operation: 'sendMessage',
        username: 'MA123',
        password: 'plivo-token',
        src: '+14155551234',
        dst: '+14155559876',
        text: 'Hello from Plivo',
      },
      fetchImpl,
    );
    expect(send.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.plivo.com/v1/Account/MA123/Message/');
    expect(calls[0].headers.authorization).toBe(`Basic ${Buffer.from('MA123:plivo-token').toString('base64')}`);
    expect(calls[0].headers['content-type']).toContain('application/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      src: '+14155551234',
      dst: '+14155559876',
      text: 'Hello from Plivo',
    });
    expect(jsonOf(send, 'app.plivo').message_uuid).toBe('uuid-1');

    const list = await runIntegrationNode(
      'app.plivo',
      { operation: 'listMessages', username: 'MA123', password: 'plivo-token', limit: 10, offset: 0, direction: 'outbound' },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[1].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.plivo.com/v1/Account/MA123/Message/');
    expect(listUrl.searchParams.get('limit')).toBe('10');
    expect(listUrl.searchParams.get('offset')).toBe('0');
    expect(listUrl.searchParams.get('message_direction')).toBe('outbound');
    expect(jsonOf(list, 'app.plivo').message_state).toBe('delivered');

    const account = await runIntegrationNode(
      'app.plivo',
      { operation: 'getAccount', username: 'MA123', password: 'plivo-token' },
      fetchImpl,
    );
    expect(account.status).toBe('success');
    expect(calls[2].url).toBe('https://api.plivo.com/v1/Account/MA123/');
    expect(jsonOf(account, 'app.plivo').account_type).toBe('full');
  });

  it('MessageBird: sends form-encoded SMS, lists messages, and reads balance with AccessKey header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ id: 'mb-msg-1', originator: 'Acme', body: 'Hi' });
      if (call.url.includes('/messages')) {
        return jsonResponse({
          offset: 0,
          limit: 10,
          count: 1,
          totalCount: 1,
          items: [{ id: 'mb-msg-1', status: 'delivered', direction: 'mt' }],
        });
      }
      return jsonResponse({ balance: 12.5, currency: 'EUR', type: 'prepaid' });
    });

    const send = await runIntegrationNode(
      'app.messagebird',
      {
        operation: 'sendMessage',
        token: 'AccessKey live_abc',
        originator: 'Acme',
        recipients: '+15551234567,+15557654321',
        body: 'Hello from MessageBird',
      },
      fetchImpl,
    );
    expect(send.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://rest.messagebird.com/messages');
    expect(calls[0].headers.authorization).toBe('AccessKey live_abc');
    expect(calls[0].headers['content-type']).toContain('application/x-www-form-urlencoded');
    const form = new URLSearchParams(calls[0].body ?? '');
    expect(form.get('originator')).toBe('Acme');
    expect(form.get('recipients')).toBe('+15551234567,+15557654321');
    expect(form.get('body')).toBe('Hello from MessageBird');
    expect(jsonOf(send, 'app.messagebird').id).toBe('mb-msg-1');

    const list = await runIntegrationNode(
      'app.messagebird',
      {
        operation: 'listMessages',
        token: 'AccessKey live_abc',
        limit: 10,
        offset: 0,
        status: 'delivered',
        direction: 'mt',
      },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[1].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://rest.messagebird.com/messages');
    expect(listUrl.searchParams.get('limit')).toBe('10');
    expect(listUrl.searchParams.get('offset')).toBe('0');
    expect(listUrl.searchParams.get('status')).toBe('delivered');
    expect(listUrl.searchParams.get('direction')).toBe('mt');
    expect(jsonOf(list, 'app.messagebird').status).toBe('delivered');

    const balance = await runIntegrationNode(
      'app.messagebird',
      { operation: 'getBalance', token: 'AccessKey live_abc' },
      fetchImpl,
    );
    expect(balance.status).toBe('success');
    expect(calls[2].url).toBe('https://rest.messagebird.com/balance');
    expect(jsonOf(balance, 'app.messagebird').currency).toBe('EUR');
  });

  it('Sinch: sends SMS batches, gets a batch, and lists batches with bearer auth and a custom region URL', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      const path = new URL(call.url).pathname;
      if (call.method === 'POST') return jsonResponse({ id: 'batch-1', to: ['+15551234567'], from: '+15557654321' });
      if (path.endsWith('/batches')) return jsonResponse({ count: 1, batches: [{ id: 'batch-1', status: 'queued' }] });
      return jsonResponse({ id: 'batch-1', status: 'delivered' });
    });

    const send = await runIntegrationNode(
      'app.sinch',
      {
        operation: 'sendMessage',
        token: 'sinch-token',
        sinchUrl: 'https://eu.sms.api.sinch.com/xms/v1',
        servicePlanId: 'PLAN123',
        from: '+15557654321',
        to: '["+15551234567"]',
        text: 'Hello from Sinch',
      },
      fetchImpl,
    );
    expect(send.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://eu.sms.api.sinch.com/xms/v1/PLAN123/batches');
    expect(calls[0].headers.authorization).toBe('Bearer sinch-token');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      from: '+15557654321',
      to: ['+15551234567'],
      body: 'Hello from Sinch',
    });
    expect(jsonOf(send, 'app.sinch').id).toBe('batch-1');

    const batch = await runIntegrationNode(
      'app.sinch',
      { operation: 'getBatch', token: 'sinch-token', servicePlanId: 'PLAN123', batchId: 'batch-1' },
      fetchImpl,
    );
    expect(batch.status).toBe('success');
    expect(calls[1].url).toBe('https://us.sms.api.sinch.com/xms/v1/PLAN123/batches/batch-1');
    expect(jsonOf(batch, 'app.sinch').status).toBe('delivered');

    const list = await runIntegrationNode(
      'app.sinch',
      { operation: 'listBatches', token: 'sinch-token', servicePlanId: 'PLAN123', page: 1, pageSize: 25 },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[2].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://us.sms.api.sinch.com/xms/v1/PLAN123/batches');
    expect(listUrl.searchParams.get('page')).toBe('1');
    expect(listUrl.searchParams.get('page_size')).toBe('25');
    expect(jsonOf(list, 'app.sinch').id).toBe('batch-1');
  });

  it('Clickatell: sends a message, sends a bulk batch, and sends with GET using the raw API key header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'GET') {
        return jsonResponse({ messages: [{ apiMessageId: 'get-1', accepted: true, to: '2799900002' }] });
      }
      if (call.url.endsWith('/messages/rest/bulk')) {
        return jsonResponse([{ messages: [{ apiMessageId: 'bulk-1', accepted: true, to: '2799900002' }] }]);
      }
      return jsonResponse({ messages: [{ apiMessageId: 'api-1', accepted: true, to: '2799900001' }] });
    });

    const send = await runIntegrationNode(
      'app.clickatell',
      {
        operation: 'sendMessage',
        token: 'clickatell-key',
        to: '["2799900001"]',
        content: 'Hello from Clickatell',
      },
      fetchImpl,
    );
    expect(send.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://platform.clickatell.com/messages');
    expect(calls[0].headers.authorization).toBe('clickatell-key');
    const sentBody = JSON.parse(calls[0].body ?? '{}');
    expect(sentBody).toEqual({ content: 'Hello from Clickatell', to: ['2799900001'] });
    expect(jsonOf(send, 'app.clickatell').messages[0].apiMessageId).toBe('api-1');

    const bulk = await runIntegrationNode(
      'app.clickatell',
      {
        operation: 'sendBulk',
        token: 'clickatell-key',
        messageList: '[{"content":"Bulk one","to":["2799900001"]}]',
      },
      fetchImpl,
    );
    expect(bulk.status).toBe('success');
    expect(calls[1].method).toBe('POST');
    expect(calls[1].url).toBe('https://platform.clickatell.com/messages/rest/bulk');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({
      messageList: [{ content: 'Bulk one', to: ['2799900001'] }],
    });

    const httpGet = await runIntegrationNode(
      'app.clickatell',
      {
        operation: 'sendHttpGet',
        token: 'clickatell-key',
        to: '2799900002',
        from: '2799900000',
        content: 'Hello with GET',
      },
      fetchImpl,
    );
    expect(httpGet.status).toBe('success');
    const getUrl = new URL(calls[2].url);
    expect(getUrl.origin + getUrl.pathname).toBe('https://platform.clickatell.com/messages/http/send');
    expect(getUrl.searchParams.get('apiKey')).toBe('clickatell-key');
    expect(getUrl.searchParams.get('to')).toBe('2799900002');
    expect(getUrl.searchParams.get('from')).toBe('2799900000');
    expect(getUrl.searchParams.get('content')).toBe('Hello with GET');
    expect(jsonOf(httpGet, 'app.clickatell').messages[0].apiMessageId).toBe('get-1');
  });

  it('Telnyx: sends a message, gets a message, and lists phone numbers and profiles', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ data: { id: 'tx-1', to: [{ phone_number: '+15559876543' }] } });
      if (call.url.includes('/phone_numbers')) {
        return jsonResponse({ data: [{ id: 'num-1', phone_number: '+15551234567' }] });
      }
      if (call.url.includes('/messaging_profiles')) {
        return jsonResponse({ data: [{ id: 'prof-1', name: 'Default profile' }] });
      }
      return jsonResponse({ data: { id: 'tx-1', to: [{ status: 'queued' }] } });
    });

    const send = await runIntegrationNode(
      'app.telnyx',
      {
        operation: 'sendMessage',
        token: 'KEY123',
        from: '+15551234567',
        to: '+15559876543',
        text: 'Hello from Telnyx',
        messagingProfileId: 'prof-1',
      },
      fetchImpl,
    );
    expect(send.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.telnyx.com/v2/messages');
    expect(calls[0].headers.authorization).toBe('Bearer KEY123');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      from: '+15551234567',
      to: '+15559876543',
      text: 'Hello from Telnyx',
      messaging_profile_id: 'prof-1',
    });
    expect(jsonOf(send, 'app.telnyx').data.id).toBe('tx-1');

    const get = await runIntegrationNode(
      'app.telnyx',
      { operation: 'getMessage', token: 'KEY123', messageId: 'tx-1' },
      fetchImpl,
    );
    expect(get.status).toBe('success');
    expect(calls[1].url).toBe('https://api.telnyx.com/v2/messages/tx-1');
    expect(jsonOf(get, 'app.telnyx').data.id).toBe('tx-1');

    const numbers = await runIntegrationNode(
      'app.telnyx',
      { operation: 'listPhoneNumbers', token: 'KEY123', pageSize: 50 },
      fetchImpl,
    );
    expect(numbers.status).toBe('success');
    const numbersUrl = new URL(calls[2].url);
    expect(numbersUrl.origin + numbersUrl.pathname).toBe('https://api.telnyx.com/v2/phone_numbers');
    expect(numbersUrl.searchParams.get('page[size]')).toBe('50');
    expect(jsonOf(numbers, 'app.telnyx').phone_number).toBe('+15551234567');

    const profiles = await runIntegrationNode(
      'app.telnyx',
      { operation: 'listMessagingProfiles', token: 'KEY123', pageSize: 10 },
      fetchImpl,
    );
    expect(profiles.status).toBe('success');
    const profilesUrl = new URL(calls[3].url);
    expect(profilesUrl.origin + profilesUrl.pathname).toBe('https://api.telnyx.com/v2/messaging_profiles');
    expect(profilesUrl.searchParams.get('page[size]')).toBe('10');
    expect(jsonOf(profiles, 'app.telnyx').id).toBe('prof-1');
  });

  it('Pushover: sends a notification, validates a user key, and checks an emergency receipt', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/messages.json')) {
        return jsonResponse({ status: 1, request: 'req-1', receipt: 'receipt-1' });
      }
      if (call.url.endsWith('/users/validate.json')) {
        return jsonResponse({ status: 1, devices: ['phone'] });
      }
      return jsonResponse({ status: 1, acknowledged: true, acknowledged_at: 1700000000 });
    });

    const send = await runIntegrationNode(
      'app.pushover',
      {
        operation: 'sendMessage',
        token: 'app-token',
        user: 'user-key',
        message: 'Server is down',
        title: 'Alert',
        priority: '1',
      },
      fetchImpl,
    );
    expect(send.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.pushover.net/1/messages.json');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      token: 'app-token',
      user: 'user-key',
      message: 'Server is down',
      title: 'Alert',
      priority: 1,
    });
    expect(jsonOf(send, 'app.pushover').receipt).toBe('receipt-1');

    const validate = await runIntegrationNode(
      'app.pushover',
      { operation: 'validateUser', token: 'app-token', user: 'user-key' },
      fetchImpl,
    );
    expect(validate.status).toBe('success');
    expect(calls[1].url).toBe('https://api.pushover.net/1/users/validate.json');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ token: 'app-token', user: 'user-key' });
    expect(jsonOf(validate, 'app.pushover').devices).toEqual(['phone']);

    const receipt = await runIntegrationNode(
      'app.pushover',
      { operation: 'getReceipt', token: 'app-token', user: 'user-key', receipt: 'receipt-1' },
      fetchImpl,
    );
    expect(receipt.status).toBe('success');
    expect(calls[2].method).toBe('GET');
    const receiptUrl = new URL(calls[2].url);
    expect(receiptUrl.origin + receiptUrl.pathname).toBe('https://api.pushover.net/1/receipts/receipt-1.json');
    expect(receiptUrl.searchParams.get('token')).toBe('app-token');
    expect(jsonOf(receipt, 'app.pushover').acknowledged).toBe(true);
  });

  it('Pushbullet: sends a note and lists pushes, devices, and the current user with Access-Token', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ iden: 'push-1', type: 'note', title: 'Deploy done' });
      if (call.url.includes('/pushes')) return jsonResponse({ pushes: [{ iden: 'push-1', title: 'Deploy done' }] });
      if (call.url.endsWith('/devices')) {
        return jsonResponse({ devices: [{ iden: 'dev-1', nickname: 'Phone' }] });
      }
      return jsonResponse({ iden: 'user-1', email: 'ada@example.com' });
    });

    const push = await runIntegrationNode(
      'app.pushbullet',
      { operation: 'createPush', token: 'pb-token', title: 'Deploy done', body: 'Version 2 is live.' },
      fetchImpl,
    );
    expect(push.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.pushbullet.com/v2/pushes');
    expect(calls[0].headers['access-token']).toBe('pb-token');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      type: 'note',
      title: 'Deploy done',
      body: 'Version 2 is live.',
    });
    expect(jsonOf(push, 'app.pushbullet').iden).toBe('push-1');

    const pushes = await runIntegrationNode(
      'app.pushbullet',
      { operation: 'listPushes', token: 'pb-token', limit: 5 },
      fetchImpl,
    );
    expect(pushes.status).toBe('success');
    expect(calls[1].url).toBe('https://api.pushbullet.com/v2/pushes?limit=5');
    expect(jsonOf(pushes, 'app.pushbullet').title).toBe('Deploy done');

    const devices = await runIntegrationNode(
      'app.pushbullet',
      { operation: 'listDevices', token: 'pb-token' },
      fetchImpl,
    );
    expect(devices.status).toBe('success');
    expect(calls[2].url).toBe('https://api.pushbullet.com/v2/devices');
    expect(jsonOf(devices, 'app.pushbullet').nickname).toBe('Phone');

    const me = await runIntegrationNode(
      'app.pushbullet',
      { operation: 'getCurrentUser', token: 'pb-token' },
      fetchImpl,
    );
    expect(me.status).toBe('success');
    expect(calls[3].url).toBe('https://api.pushbullet.com/v2/users/me');
    expect(jsonOf(me, 'app.pushbullet').email).toBe('ada@example.com');
  });

  it('OneSignal: sends a push notification, gets one notification, and lists notifications', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ id: 'notif-1', recipients: 3 });
      if (call.url.includes('/notifications/notif-1')) {
        return jsonResponse({ id: 'notif-1', successful: 3, headings: { en: 'Hello' } });
      }
      return jsonResponse({ total_count: 1, offset: 0, limit: 10, notifications: [{ id: 'notif-1' }] });
    });

    const send = await runIntegrationNode(
      'app.onesignal',
      {
        operation: 'createNotification',
        token: 'Key os_v2_app_test',
        appId: 'app-1',
        message: 'Hello subscribers',
        segment: 'Subscribed Users',
      },
      fetchImpl,
    );
    expect(send.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.onesignal.com/notifications?c=push');
    expect(calls[0].headers.authorization).toBe('Key os_v2_app_test');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      app_id: 'app-1',
      target_channel: 'push',
      contents: { en: 'Hello subscribers' },
      included_segments: ['Subscribed Users'],
    });
    expect(jsonOf(send, 'app.onesignal').id).toBe('notif-1');

    const get = await runIntegrationNode(
      'app.onesignal',
      { operation: 'viewNotification', token: 'Key os_v2_app_test', appId: 'app-1', notificationId: 'notif-1' },
      fetchImpl,
    );
    expect(get.status).toBe('success');
    const getUrl = new URL(calls[1].url);
    expect(getUrl.origin + getUrl.pathname).toBe('https://api.onesignal.com/notifications/notif-1');
    expect(getUrl.searchParams.get('app_id')).toBe('app-1');
    expect(jsonOf(get, 'app.onesignal').successful).toBe(3);

    const list = await runIntegrationNode(
      'app.onesignal',
      { operation: 'viewNotifications', token: 'Key os_v2_app_test', appId: 'app-1', limit: 10, offset: 0 },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[2].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.onesignal.com/notifications');
    expect(listUrl.searchParams.get('app_id')).toBe('app-1');
    expect(listUrl.searchParams.get('limit')).toBe('10');
    expect(listUrl.searchParams.get('offset')).toBe('0');
    expect(jsonOf(list, 'app.onesignal').id).toBe('notif-1');
  });

  it('reports a clear error when a required secret is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({}));
    const missing = await runIntegrationNode(
      'app.onesignal',
      { token: '', appId: 'app-1', operation: 'viewNotifications' },
      fetchImpl,
    );
    expect(missing.status).toBe('error');
    expect(missing.error).toMatch(/OneSignal needs OneSignal app API key/);

    const missingPlan = await runIntegrationNode(
      'app.sinch',
      { token: 'sinch-token', servicePlanId: '', operation: 'listBatches' },
      fetchImpl,
    );
    expect(missingPlan.status).toBe('error');
    expect(missingPlan.error).toMatch(/Sinch needs Service Plan ID/);
  });
});
