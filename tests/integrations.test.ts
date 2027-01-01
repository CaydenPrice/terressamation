import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { NODE_TYPES, getNodeType } from '../shared/catalog';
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
    id: 'wf_integration',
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
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function xmlResponse(body: string, status = 207, statusText = 'Multi-Status'): Response {
  return new Response(body, { status, statusText, headers: { 'content-type': 'application/xml' } });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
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

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const ICLOUD_DISCOVERY = [
  '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>/123456/principal/</d:href></d:current-user-principal></d:prop></d:propstat></d:response></d:multistatus>',
  '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/123456/principal/</d:href><d:propstat><d:prop><d:calendar-home-set><d:href>https://caldav.icloud.com/123456/calendars/</d:href></d:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>',
  '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">' +
    '<d:response><d:href>/123456/calendars/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype><d:displayname>Home</d:displayname></d:prop></d:propstat></d:response>' +
    '<d:response><d:href>/123456/calendars/work/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype><d:displayname>Work</d:displayname></d:prop></d:propstat></d:response>' +
    '<d:response><d:href>/123456/calendars/inbox/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype><d:displayname>Inbox</d:displayname></d:prop></d:propstat></d:response>' +
    '</d:multistatus>',
];

function icloudFetch(extra?: (call: CapturedCall) => Response | undefined) {
  let discovery = 0;
  return captureFetch((call) => {
    const custom = extra?.(call);
    if (custom) return custom;
    if (call.method === 'PROPFIND') {
      const body = ICLOUD_DISCOVERY[discovery] ?? ICLOUD_DISCOVERY[2];
      discovery += 1;
      return xmlResponse(body);
    }
    return new Response(null, { status: 204 });
  });
}

/* ---------------------------------------------------------------------- */

describe('integration catalog', () => {
  it('ships 256 app nodes with an operation picker and valid defaults', () => {
    expect(INTEGRATIONS.length).toBe(256);
    expect(NODE_TYPES.length).toBeGreaterThanOrEqual(300);
    for (const integration of INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(def?.category).toBe('action');
      const opField = def?.fields.find((field) => field.key === 'operation');
      expect(opField?.type, integration.id).toBe('select');
      expect(opField?.showIf, integration.id).toBeUndefined();
      expect(def?.defaults.operation, integration.id).toBe(integration.operations[0].id);
      for (const op of integration.operations) {
        expect(opField?.options?.some((option) => option.value === op.id), `${integration.id}.${op.id}`).toBe(true);
        for (const field of op.fields ?? []) {
          expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        }
      }
    }
  });

  it('searches the web with Tavily using bearer auth and a JSON body', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({
        results: [
          { title: 'Terressamation docs', url: 'https://example.com/docs', content: 'How to build flows.', score: 0.91 },
        ],
      }),
    );
    const execution = await runIntegrationNode(
      'app.tavily',
      {
        operation: 'search',
        token: 'tvly-test-key',
        query: 'automation news',
        maxResults: 3,
        searchDepth: 'advanced',
        includeAnswer: true,
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const call = calls[0];
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.tavily.com/search');
    expect(call.headers.authorization).toBe('Bearer tvly-test-key');
    expect(JSON.parse(call.body ?? '{}')).toMatchObject({
      query: 'automation news',
      max_results: 3,
      search_depth: 'advanced',
      include_answer: true,
    });
    expect(stepOutput(execution, 'app.tavily').output.main?.[0].json).toMatchObject({
      title: 'Terressamation docs',
      url: 'https://example.com/docs',
      score: 0.91,
    });
  });

  it('includes Google Calendar and iCloud Calendar', () => {
    expect(getNodeType('app.google-calendar')?.label).toBe('Google Calendar');
    expect(getNodeType('app.icloud-calendar')?.label).toBe('iCloud Calendar');
    expect(getNodeType('app.icloud-calendar')?.description).toContain('app-specific password');
  });
});

describe('executeIntegration: REST nodes', () => {
  it('lists Google Calendar events with token auth, path encoding, and query parameters', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ items: [{ id: 'e1', summary: 'Standup' }, { id: 'e2', summary: 'Review' }] }),
    );
    const execution = await runIntegrationNode(
      'app.google-calendar',
      {
        operation: 'listEvents',
        token: 'ya29.test-token',
        calendarId: 'team@example.com',
        timeMin: '2026-01-01T00:00:00Z',
        maxResults: 3,
        search: 'standup',
      },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/calendar/v3/calendars/team%40example.com/events');
    expect(url.searchParams.get('singleEvents')).toBe('true');
    expect(url.searchParams.get('orderBy')).toBe('startTime');
    expect(url.searchParams.get('maxResults')).toBe('3');
    expect(url.searchParams.get('q')).toBe('standup');
    expect(url.searchParams.get('timeMin')).toBe('2026-01-01T00:00:00Z');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.authorization).toBe('Bearer ya29.test-token');
    expect(stepOutput(execution, 'app.google-calendar').output.main.map((item) => item.json.summary)).toEqual([
      'Standup',
      'Review',
    ]);
  });

  it('creates a Google Calendar event with a JSON body and resolves expressions', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ id: 'evt-9', htmlLink: 'https://calendar.google.com/x' }));
    const execution = await runIntegrationNode(
      'app.google-calendar',
      {
        operation: 'createEvent',
        token: 'tok',
        summary: 'Standup for {{ $json.name }}',
        start: '2026-02-01T15:00:00Z',
        end: '2026-02-01T15:30:00Z',
        timeZone: 'UTC',
      },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      summary: 'Standup for Ada',
      start: { dateTime: '2026-02-01T15:00:00Z', timeZone: 'UTC' },
      end: { dateTime: '2026-02-01T15:30:00Z', timeZone: 'UTC' },
    });
    const output = stepOutput(execution, 'app.google-calendar').output.main[0].json;
    expect(output.id).toBe('evt-9');
    expect(output._http).toEqual({ statusCode: 200 });
  });

  it('uses a saved HTTP header connection instead of a token field', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ items: [] }));
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
    const action = makeNode('app.github', 'Repos', { operation: 'listIssues', owner: 'caydenwolfe', repo: 'terressamation', credentialId: 'cred_1' });
    const workflow = makeWorkflow('Saved connection', [trigger, action], [link(trigger, action)]);
    const execution = await runWorkflow(workflow, {
      fetchImpl,
      credentials: {
        cred_1: { id: 'cred_1', name: 'GitHub', type: 'http', data: { headers: { Authorization: 'Bearer saved-token' } } },
      },
    });

    expect(execution.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('Bearer saved-token');
    expect(calls[0].headers['x-github-api-version']).toBe('2022-11-28');
  });

  it('fails with a clear message when a token is missing', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.github', { operation: 'getRepo', owner: 'a', repo: 'b' }, fetchImpl);

    expect(execution.status).toBe('error');
    expect(execution.error).toContain('GitHub needs GitHub token');
    expect(calls).toHaveLength(0);
  });

  it('sends URL-encoded forms for Twilio with basic auth', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ sid: 'SM123', status: 'queued' }));
    const execution = await runIntegrationNode(
      'app.twilio',
      {
        operation: 'sendSms',
        username: 'AC123',
        password: 'secret-token',
        to: '+15551234567',
        from: '+15557654321',
        message: 'Hello there',
      },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect(calls[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(calls[0].headers.authorization).toBe(`Basic ${Buffer.from('AC123:secret-token').toString('base64')}`);
    expect(calls[0].body).toBe('To=%2B15551234567&From=%2B15557654321&Body=Hello+there');
    expect(stepOutput(execution, 'app.twilio').output.main[0].json.sid).toBe('SM123');
  });

  it('sends Stripe form bodies with numbers and omits blank optional fields', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ id: 'pi_1', status: 'requires_payment_method' }));
    const execution = await runIntegrationNode(
      'app.stripe',
      { operation: 'createPaymentIntent', token: 'sk_test_123', amount: 1500, currency: 'usd' },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.stripe.com/v1/payment_intents');
    expect(calls[0].headers.authorization).toBe('Bearer sk_test_123');
    expect(calls[0].body).toBe('amount=1500&currency=usd');
  });

  it('spreads JSON fields into the Salesforce create-record body', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ id: '00Q000', success: true }));
    const execution = await runIntegrationNode(
      'app.salesforce',
      { operation: 'createRecord', instanceUrl: 'https://acme.my.salesforce.com', token: 'sf-token', sobject: 'Lead' },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://acme.my.salesforce.com/services/data/v62.0/sobjects/Lead');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ LastName: 'Ada', Company: 'Terressamation' });
  });

  it('rejects placeholder tenant URLs before making a request', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.jira', { operation: 'searchIssues', username: 'me@example.com', password: 'x' }, fetchImpl);

    expect(execution.status).toBe('error');
    expect(execution.error).toContain('Site URL');
    expect(calls).toHaveLength(0);
  });

  it('calls a keyless API and limits array results', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse([1, 2, 3, 4, 5]));
    const execution = await runIntegrationNode('app.hackernews', { operation: 'topStories', limit: 3 }, fetchImpl);

    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://hacker-news.firebaseio.com/v0/topstories.json');
    expect(stepOutput(execution, 'app.hackernews').output.main.map((item) => item.json.value)).toEqual([1, 2, 3]);
  });

  it('surfaces provider error details', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({ error: { message: 'Bad credentials' } }, 401, 'Unauthorized'));
    const execution = await runIntegrationNode('app.github', { operation: 'getRepo', token: 'bad', owner: 'a', repo: 'b' }, fetchImpl);

    expect(execution.status).toBe('error');
    expect(execution.error).toContain('failed (HTTP 401 Unauthorized)');
    expect(execution.error).toContain('Bad credentials');
  });
});

describe('executeIntegration: Gmail', () => {
  it('sends a base64url MIME message through the Gmail API', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ id: 'msg-1', threadId: 'thr-1', labelIds: ['SENT'] }));
    const execution = await runIntegrationNode(
      'app.gmail',
      { operation: 'send', token: 'g-token', to: 'person@example.com', cc: 'copy@example.com', subject: 'Hello Ada', body: 'Line one\nLine two' },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect(calls[0].headers.authorization).toBe('Bearer g-token');
    const payload = JSON.parse(calls[0].body ?? '{}') as { raw: string };
    expect(payload.raw).toMatch(/^[A-Za-z0-9_-]+$/);
    const mime = Buffer.from(payload.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    expect(mime).toContain('To: person@example.com');
    expect(mime).toContain('Cc: copy@example.com');
    expect(mime).toContain('Subject: Hello Ada');
    const encodedBody = mime.split('\r\n\r\n').pop()?.replace(/\r\n/g, '') ?? '';
    expect(Buffer.from(encodedBody, 'base64').toString('utf8')).toBe('Line one\nLine two');
    expect(stepOutput(execution, 'app.gmail').output.main[0].json.id).toBe('msg-1');
  });

  it('blocks line breaks in address fields and flattens them in the subject', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ id: 'msg-2' }));
    const injected = await runIntegrationNode(
      'app.gmail',
      { operation: 'send', token: 'g-token', to: 'victim@example.com\r\nBcc: evil@example.com', subject: 'Hello', body: 'Body' },
      fetchImpl,
    );
    expect(injected.status).toBe('error');
    expect(injected.error).toContain('Gmail To address cannot contain line breaks');
    expect(calls).toHaveLength(0);

    const flattened = await runIntegrationNode(
      'app.gmail',
      { operation: 'send', token: 'g-token', to: 'victim@example.com', subject: 'Hello\r\nX-Evil: 1', body: 'Body' },
      fetchImpl,
    );
    expect(flattened.status).toBe('success');
    const payload = JSON.parse(calls[0].body ?? '{}') as { raw: string };
    const mime = Buffer.from(payload.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    expect(mime).toContain('Subject: Hello X-Evil: 1\r\n');
    expect(mime).not.toContain('\r\nX-Evil:');
  });
});

describe('executeIntegration: iCloud Calendar (CalDAV)', () => {
  it('discovers the calendar, runs a REPORT, and emits one item per event', async () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:abc-1',
      'SUMMARY:Team sync',
      'DTSTART:20260105T150000Z',
      'DTEND:20260105T160000Z',
      'LOCATION:Room 1',
      'DESCRIPTION:Line one\\, two',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const report = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/123456/calendars/work/abc-1.ics</d:href><d:propstat><d:prop><d:getetag>"etag-1"</d:getetag><cal:calendar-data>${escapeXml(ics)}</cal:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`;
    const { calls, fetchImpl } = icloudFetch((call) => (call.method === 'REPORT' ? xmlResponse(report) : undefined));

    const execution = await runIntegrationNode(
      'app.icloud-calendar',
      {
        operation: 'listEvents',
        username: 'me@icloud.com',
        password: 'abcd-efgh-ijkl-mnop',
        calendarName: 'Work',
        start: '2026-01-01T00:00:00Z',
        end: '2026-02-01T00:00:00Z',
      },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    expect(calls.map((call) => call.method)).toEqual(['PROPFIND', 'PROPFIND', 'PROPFIND', 'REPORT']);
    const auth = `Basic ${Buffer.from('me@icloud.com:abcd-efgh-ijkl-mnop').toString('base64')}`;
    for (const call of calls) expect(call.headers.authorization).toBe(auth);
    const reportCall = calls[3];
    expect(reportCall.url).toBe('https://caldav.icloud.com/123456/calendars/work/');
    expect(reportCall.headers.depth).toBe('1');
    expect(reportCall.body).toContain('start="20260101T000000Z"');
    expect(reportCall.body).toContain('end="20260201T000000Z"');
    const output = stepOutput(execution, 'app.icloud-calendar').output.main;
    expect(output).toHaveLength(1);
    expect(output[0].json).toMatchObject({
      uid: 'abc-1',
      summary: 'Team sync',
      start: '2026-01-05T15:00:00Z',
      end: '2026-01-05T16:00:00Z',
      location: 'Room 1',
      description: 'Line one, two',
      calendar: 'Work',
      etag: '"etag-1"',
      href: 'https://caldav.icloud.com/123456/calendars/work/abc-1.ics',
    });
  });

  it('PUTs a new VEVENT as an ICS file', async () => {
    const { calls, fetchImpl } = icloudFetch((call) => (call.method === 'PUT' ? new Response('', { status: 201, statusText: 'Created' }) : undefined));
    const execution = await runIntegrationNode(
      'app.icloud-calendar',
      {
        operation: 'createEvent',
        username: 'me@icloud.com',
        password: 'app-pass',
        calendarName: 'Work',
        summary: 'Plan, review',
        start: '2026-01-10T09:00:00Z',
        end: '2026-01-10T10:00:00Z',
        location: 'HQ',
        description: 'Bring notes; and coffee',
      },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    const put = calls.find((call) => call.method === 'PUT');
    expect(put).toBeDefined();
    expect(put?.url).toMatch(/^https:\/\/caldav\.icloud\.com\/123456\/calendars\/work\/trm-[a-z0-9-]+\.ics$/);
    expect(put?.headers['if-none-match']).toBe('*');
    expect(put?.headers['content-type']).toContain('text/calendar');
    expect(put?.body).toContain('BEGIN:VEVENT');
    expect(put?.body).toContain('SUMMARY:Plan\\, review');
    expect(put?.body).toContain('LOCATION:HQ');
    expect(put?.body).toContain('DESCRIPTION:Bring notes\\; and coffee');
    expect(put?.body).toContain('DTSTART:20260110T090000Z');
    const json = stepOutput(execution, 'app.icloud-calendar').output.main[0].json;
    expect(json.ok).toBe(true);
    expect(json.calendar).toBe('Work');
    expect(json.start).toBe('2026-01-10T09:00:00Z');
  });

  it('DELETEs an event by URL', async () => {
    const { calls, fetchImpl } = icloudFetch((call) => (call.method === 'DELETE' ? new Response(null, { status: 204 }) : undefined));
    const execution = await runIntegrationNode(
      'app.icloud-calendar',
      {
        operation: 'deleteEvent',
        username: 'me@icloud.com',
        password: 'app-pass',
        eventUrl: '/123456/calendars/work/abc-1.ics',
      },
      fetchImpl,
    );

    expect(execution.status).toBe('success');
    const del = calls.find((call) => call.method === 'DELETE');
    expect(del?.url).toBe('https://caldav.icloud.com/123456/calendars/work/abc-1.ics');
    expect(stepOutput(execution, 'app.icloud-calendar').output.main[0].json.deleted).toContain('abc-1.ics');
  });

  it('reports a clear error for wrong iCloud credentials', async () => {
    const fetchImpl = (async () => xmlResponse('Unauthorized', 401, 'Unauthorized')) as typeof fetch;
    const execution = await runIntegrationNode(
      'app.icloud-calendar',
      { operation: 'listEvents', username: 'me@icloud.com', password: 'wrong-password' },
      fetchImpl,
    );

    expect(execution.status).toBe('error');
    expect(execution.error).toContain('iCloud Calendar sign-in failed (HTTP 401)');
  });
});
