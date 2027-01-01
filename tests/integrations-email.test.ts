import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { EMAIL_INTEGRATIONS } from '../shared/integrations/email';
import type { IntegrationOperation } from '../shared/integrations/base';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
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
    id: 'wf_email_integration',
    name: 'Email integration test',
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
    statusText: status === 200 ? 'OK' : 'Created',
    headers: { 'content-type': 'application/json' },
  });
}

function payloadFor(op: IntegrationOperation): unknown {
  if (!op.resultKey) return { ok: true, id: 'ok-1' };
  const keys = op.resultKey.split('.');
  const root: Record<string, unknown> = {};
  let current = root;
  keys.forEach((key, index) => {
    if (index === keys.length - 1) {
      current[key] = [{ id: 'row-1', name: 'Sample' }];
    } else {
      const next: Record<string, unknown> = {};
      current[key] = next;
      current = next;
    }
  });
  return root;
}

async function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow([trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

const BASE_OVERRIDES: Record<string, Record<string, unknown>> = {
  mailgun: { domainUrl: 'https://api.mailgun.net/v3/example.com', username: 'api', password: 'test-token' },
  mailchimp: { dcUrl: 'https://us1.api.mailchimp.com/3.0', username: 'anystring', password: 'test-token' },
};

const SAMPLES: Record<string, Record<string, Record<string, unknown>>> = {
  sendgrid: {
    sendMail: { to: 'ada@example.com', from: 'you@example.com', subject: 'Hello Ada', body: 'Body text' },
    listTemplates: { generations: 'dynamic', pageSize: 5 },
    listSenders: {},
  },
  mailgun: {
    sendMessage: { from: 'you@example.com', to: 'ada@example.com', subject: 'Hello Ada', body: 'Body text' },
    listEvents: { begin: '', end: '', limit: 10, event: 'delivered' },
  },
  postmark: {
    sendEmail: { from: 'you@example.com', to: 'ada@example.com', subject: 'Hello Ada', body: 'Body text', htmlBody: '' },
    listTemplates: { templateType: 'standard', count: 5, offset: 0 },
    listOutboundMessages: { count: 5, offset: 0, recipient: '' },
  },
  resend: {
    sendEmail: { from: 'you@example.com', to: 'ada@example.com', subject: 'Hello Ada', body: 'Body text' },
    listDomains: {},
    listEmails: { limit: 5 },
  },
  brevo: {
    sendEmail: { from: 'you@example.com', fromName: 'Ada', to: 'ada@example.com', subject: 'Hello Ada', body: 'Body text' },
    listContacts: { limit: 5, offset: 0 },
    createContact: { email: 'ada@example.com', attributes: '' },
  },
  mailchimp: {
    listLists: { count: 5, offset: 0 },
    addMember: { listId: 'list-1', email: 'ada@example.com', status: 'subscribed' },
    listCampaigns: { count: 5, offset: 0 },
  },
  convertkit: {
    listSubscribers: { status: 'active', sortOrder: 'desc' },
    addSubscriber: { email: 'ada@example.com', firstName: '' },
    listForms: {},
  },
  klaviyo: {
    listProfiles: { limit: 5 },
    createProfile: { email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' },
    listLists: {},
  },
};

const ORIGINS: Record<string, string> = {
  sendgrid: 'https://api.sendgrid.com',
  mailgun: 'https://api.mailgun.net/v3/example.com',
  postmark: 'https://api.postmarkapp.com',
  resend: 'https://api.resend.com',
  brevo: 'https://api.brevo.com',
  mailchimp: 'https://us1.api.mailchimp.com/3.0',
  convertkit: 'https://api.convertkit.com/v3',
  klaviyo: 'https://a.klaviyo.com',
};

function expectedHeaders(id: string): Record<string, string> {
  switch (id) {
    case 'sendgrid':
    case 'resend':
      return { authorization: 'Bearer test-token' };
    case 'mailgun':
      return { authorization: `Basic ${btoa('api:test-token')}` };
    case 'postmark':
      return { 'x-postmark-server-token': 'test-token' };
    case 'brevo':
      return { 'api-key': 'test-token' };
    case 'mailchimp':
      return { authorization: `Basic ${btoa('anystring:test-token')}` };
    case 'klaviyo':
      return { authorization: 'Klaviyo-API-Key test-token', revision: '2024-10-15' };
    default:
      return {};
  }
}

function fillPath(path: string, config: Record<string, unknown>): string {
  return path.replace(/\{(\w+)\}/g, (_, key: string) => encodeURIComponent(String(config[key] ?? '')));
}

describe('email integration definitions', () => {
  it('ships the eight email services with unique ids', () => {
    expect(EMAIL_INTEGRATIONS.map((def) => def.id)).toEqual([
      'sendgrid',
      'mailgun',
      'postmark',
      'resend',
      'brevo',
      'mailchimp',
      'convertkit',
      'klaviyo',
    ]);
    for (const def of EMAIL_INTEGRATIONS) {
      expect(def.description.length, def.id).toBeGreaterThan(25);
      expect(def.operations.length, def.id).toBeGreaterThanOrEqual(2);
      expect(def.baseUrl.startsWith('https://'), def.id).toBe(true);
      expect(SAMPLES[def.id], def.id).toBeDefined();
      for (const op of def.operations) {
        expect(SAMPLES[def.id][op.id], `${def.id}.${op.id}`).toBeDefined();
      }
    }
  });

  for (const integration of EMAIL_INTEGRATIONS) {
    for (const op of integration.operations) {
      it(`${integration.id} ${op.id} sends the right request and shapes the result`, async () => {
        const config = {
          ...(BASE_OVERRIDES[integration.id] ?? {}),
          ...SAMPLES[integration.id][op.id],
          token: integration.id === 'klaviyo' ? 'Klaviyo-API-Key test-token' : 'test-token',
          operation: op.id,
        };
        const { calls, fetchImpl } = captureFetch(() => jsonResponse(payloadFor(op)));
        const execution = await runIntegrationNode(`app.${integration.id}`, config, fetchImpl);

        expect(execution.status, execution.error).toBe('success');
        expect(calls).toHaveLength(1);
        const call = calls[0];
        expect(call.method).toBe(op.method);
        const expectedUrl = `${ORIGINS[integration.id]}${fillPath(op.path, config)}`;
        expect(call.url.startsWith(expectedUrl), `${call.url} should start with ${expectedUrl}`).toBe(true);
        for (const [name, value] of Object.entries(expectedHeaders(integration.id))) {
          expect(call.headers[name], `${integration.id}.${op.id} header ${name}`).toBe(value);
        }
        if (op.method !== 'GET' && op.contentType !== 'form') {
          expect(call.headers['content-type']).toContain('application/json');
          expect(call.body, `${integration.id}.${op.id} body`).toBeTruthy();
          JSON.parse(call.body ?? '{}');
        }
        const step = execution.steps.find((entry) => entry.nodeType === `app.${integration.id}`);
        expect(step, 'step record').toBeDefined();
        if (op.resultKey) {
          expect(step?.output.main?.[0]?.json.id, `${integration.id}.${op.id} shaped item`).toBe('row-1');
        } else {
          expect(step?.output.main?.[0]?.json.ok, `${integration.id}.${op.id} object`).toBe(true);
        }
      });
    }
  }
});

describe('email integration request details', () => {
  it('maps SendGrid send email fields into the personalizations body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}, 202));
    const execution = await runIntegrationNode(
      'app.sendgrid',
      {
        operation: 'sendMail',
        token: 'SG.test-token',
        to: 'ada@example.com',
        from: 'you@example.com',
        subject: 'Hi {{ $json.name }}',
        body: 'Hello there',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.sendgrid.com/v3/mail/send');
    expect(calls[0].headers.authorization).toBe('Bearer SG.test-token');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      personalizations: [{ to: [{ email: 'ada@example.com' }], subject: 'Hi Ada' }],
      from: { email: 'you@example.com' },
      content: [{ type: 'text/plain', value: 'Hello there' }],
    });
  });

  it('sends Mailgun form data to the configured domain and reads events', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ id: 'msg-1', message: 'Queued' }));
    const execution = await runIntegrationNode(
      'app.mailgun',
      {
        operation: 'sendMessage',
        domainUrl: 'https://api.mailgun.net/v3/mg.example.com',
        username: 'api',
        password: 'key-test',
        from: 'you@example.com',
        to: 'ada@example.com',
        subject: 'Hello',
        body: 'Body text',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.mailgun.net/v3/mg.example.com/messages');
    expect(calls[0].headers.authorization).toBe(`Basic ${btoa('api:key-test')}`);
    expect(calls[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(calls[0].body ?? '');
    expect(form.get('to')).toBe('ada@example.com');
    expect(form.get('subject')).toBe('Hello');
  });

  it('uses Mailchimp data center URL, path fields, and basic auth', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ id: 'member-1', email_address: 'ada@example.com', status: 'subscribed' }),
    );
    const execution = await runIntegrationNode(
      'app.mailchimp',
      {
        operation: 'addMember',
        dcUrl: 'https://us9.api.mailchimp.com/3.0',
        username: 'anystring',
        password: 'key-us9',
        listId: 'list 1',
        email: 'ada@example.com',
        status: 'subscribed',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://us9.api.mailchimp.com/3.0/lists/list%201/members');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.authorization).toBe(`Basic ${btoa('anystring:key-us9')}`);
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      email_address: 'ada@example.com',
      status: 'subscribed',
    });
  });

  it('sends the ConvertKit key as an api_key query parameter', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ forms: [{ id: 1, name: 'Signup' }] }));
    const execution = await runIntegrationNode(
      'app.convertkit',
      { operation: 'listForms', token: 'ck_test_key' },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.convertkit.com/v3/forms');
    expect(url.searchParams.get('api_key')).toBe('ck_test_key');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(execution.steps.at(-1)?.output.main?.[0].json.name).toBe('Signup');
  });

  it('sends Postmark, Brevo, Klaviyo, and Resend auth headers with fixed headers', async () => {
    const postmark = captureFetch(() => jsonResponse({ MessageID: 'pm-1', ErrorCode: 0 }));
    await runIntegrationNode(
      'app.postmark',
      { operation: 'sendEmail', token: 'pm-token', from: 'you@example.com', to: 'ada@example.com', subject: 'Hi', body: 'Hello', htmlBody: '' },
      postmark.fetchImpl,
    );
    expect(postmark.calls[0].headers['x-postmark-server-token']).toBe('pm-token');
    expect(postmark.calls[0].url).toBe('https://api.postmarkapp.com/email');

    const brevo = captureFetch(() => jsonResponse({ messageId: 'br-1' }));
    await runIntegrationNode(
      'app.brevo',
      { operation: 'sendEmail', token: 'br-key', from: 'you@example.com', fromName: '', to: 'ada@example.com', subject: 'Hi', body: 'Hello' },
      brevo.fetchImpl,
    );
    expect(brevo.calls[0].headers['api-key']).toBe('br-key');
    expect(brevo.calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');

    const klaviyo = captureFetch(() => jsonResponse({ data: { id: 'p1', type: 'profile' } }));
    await runIntegrationNode(
      'app.klaviyo',
      {
        operation: 'createProfile',
        token: 'Klaviyo-API-Key pk_test',
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: '',
      },
      klaviyo.fetchImpl,
    );
    expect(klaviyo.calls[0].headers.authorization).toBe('Klaviyo-API-Key pk_test');
    expect(klaviyo.calls[0].headers.revision).toBe('2024-10-15');
    expect(klaviyo.calls[0].url).toBe('https://a.klaviyo.com/api/profiles');
    expect(JSON.parse(klaviyo.calls[0].body ?? '{}')).toEqual({
      data: { type: 'profile', attributes: { email: 'ada@example.com', first_name: 'Ada' } },
    });

    const resend = captureFetch(() => jsonResponse({ id: 're-1' }));
    await runIntegrationNode(
      'app.resend',
      { operation: 'sendEmail', token: 're-key', from: 'you@example.com', to: 'ada@example.com', subject: 'Hi', body: 'Hello' },
      resend.fetchImpl,
    );
    expect(resend.calls[0].headers.authorization).toBe('Bearer re-key');
    expect(JSON.parse(resend.calls[0].body ?? '{}')).toEqual({
      from: 'you@example.com',
      to: 'ada@example.com',
      subject: 'Hi',
      text: 'Hello',
    });
  });
});
