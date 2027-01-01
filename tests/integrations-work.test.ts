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
    id: 'wf_work_integration',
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

type RunOptions = NonNullable<Parameters<typeof runWorkflow>[1]>;

async function runAction(
  type: string,
  config: Record<string, unknown>,
  handler: (call: CapturedCall) => Response | Promise<Response>,
  extra: { triggerData?: Record<string, unknown>; credentials?: RunOptions['credentials'] } = {},
) {
  const { calls, fetchImpl } = captureFetch(handler);
  const triggerData = extra.triggerData ?? { name: 'Ada' };
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Work integration test', [trigger, action], [link(trigger, action)]);
  const execution = await runWorkflow(workflow, {
    fetchImpl,
    triggerData,
    ...(extra.credentials ? { credentials: extra.credentials } : {}),
  });
  return { calls, execution };
}

function outputOf(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string) {
  const step = execution.steps.find((entry) => entry.nodeType === type);
  if (!step) throw new Error(`Missing step for ${type}`);
  return step.output.main ?? [];
}

const HABITICA_HEADERS = {
  'x-api-user': 'user-123',
  'x-api-key': 'habit-key',
  'x-client': 'user-123-Terressamation',
};

describe('work integration catalog', () => {
  it('registers all 8 work app nodes', () => {
    for (const id of ['coda', 'todoist', 'miro', 'figma', 'cal-com', 'eventbrite', 'habitica', 'toggl']) {
      const def = getNodeType(`app.${id}`);
      expect(def, id).toBeDefined();
      expect(def?.category).toBe('action');
      expect(def?.description.length).toBeGreaterThan(25);
    }
  });
});

describe('Coda', () => {
  it('lists docs with a search query and bearer auth', async () => {
    const { calls, execution } = await runAction(
      'app.coda',
      { operation: 'listDocs', token: 'coda-token', query: 'roadmap', limit: 10 },
      () => jsonResponse({ items: [{ id: 'doc1', name: 'Roadmap' }] }),
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://coda.io/apis/v1/docs');
    expect(url.searchParams.get('query')).toBe('roadmap');
    expect(url.searchParams.get('limit')).toBe('10');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.authorization).toBe('Bearer coda-token');
    expect(outputOf(execution, 'app.coda').map((item) => item.json.id)).toEqual(['doc1']);
  });

  it('lists tables in a doc', async () => {
    const { calls, execution } = await runAction(
      'app.coda',
      { operation: 'listTables', token: 'coda-token', docId: 'doc1', limit: 5 },
      () => jsonResponse({ items: [{ id: 'grid1', name: 'Tasks' }] }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://coda.io/apis/v1/docs/doc1/tables?limit=5');
    expect(outputOf(execution, 'app.coda')[0].json.name).toBe('Tasks');
  });

  it('lists rows with limit and search', async () => {
    const { calls, execution } = await runAction(
      'app.coda',
      { operation: 'listRows', token: 'coda-token', docId: 'doc1', tableId: 'grid1', limit: 5, query: 'urgent' },
      () => jsonResponse({ items: [{ id: 'row-1', values: { Name: 'Ada' } }] }),
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://coda.io/apis/v1/docs/doc1/tables/grid1/rows');
    expect(url.searchParams.get('limit')).toBe('5');
    expect(url.searchParams.get('query')).toBe('urgent');
    expect(outputOf(execution, 'app.coda')[0].json.id).toBe('row-1');
  });

  it('inserts a row and resolves expressions in the cells JSON', async () => {
    const { calls, execution } = await runAction(
      'app.coda',
      { operation: 'insertRow', token: 'coda-token', docId: 'doc1', tableId: 'grid1' },
      () => jsonResponse({ requestId: 'req1', addedRowIds: ['row-2'] }),
      { triggerData: { name: 'Ada' } },
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://coda.io/apis/v1/docs/doc1/tables/grid1/rows');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      rows: [{ cells: [{ column: 'Name', value: 'Ada' }] }],
    });
    expect(outputOf(execution, 'app.coda')[0].json.addedRowIds).toEqual(['row-2']);
  });
});

describe('Todoist', () => {
  it('lists projects from the paginated results field', async () => {
    const { calls, execution } = await runAction(
      'app.todoist',
      { operation: 'listProjects', token: 'todo-token', limit: 10 },
      () => jsonResponse({ results: [{ id: 'p1', name: 'Inbox' }], next_cursor: null }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.todoist.com/api/v1/projects?limit=10');
    expect(calls[0].headers.authorization).toBe('Bearer todo-token');
    expect(outputOf(execution, 'app.todoist')[0].json.name).toBe('Inbox');
  });

  it('lists tasks filtered by project', async () => {
    const { calls, execution } = await runAction(
      'app.todoist',
      { operation: 'listTasks', token: 'todo-token', projectId: 'p1', limit: 5 },
      () => jsonResponse({ results: [{ id: 't1', content: 'Ship' }] }),
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.todoist.com/api/v1/tasks');
    expect(url.searchParams.get('project_id')).toBe('p1');
    expect(url.searchParams.get('limit')).toBe('5');
    expect(outputOf(execution, 'app.todoist')[0].json.id).toBe('t1');
  });

  it('creates a task with a plain-text due date', async () => {
    const { calls, execution } = await runAction(
      'app.todoist',
      { operation: 'createTask', token: 'todo-token', content: 'Ship it', dueString: 'tomorrow', projectId: 'p1' },
      () => jsonResponse({ id: 't2', content: 'Ship it' }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.todoist.com/api/v1/tasks');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      content: 'Ship it',
      due_string: 'tomorrow',
      project_id: 'p1',
    });
    expect(outputOf(execution, 'app.todoist')[0].json.id).toBe('t2');
  });

  it('closes a task and accepts an empty 204 response', async () => {
    const { calls, execution } = await runAction(
      'app.todoist',
      { operation: 'closeTask', token: 'todo-token', taskId: 't1' },
      () => new Response(null, { status: 204, statusText: 'No Content' }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.todoist.com/api/v1/tasks/t1/close');
    expect(outputOf(execution, 'app.todoist')[0].json._http).toEqual({ statusCode: 204 });
  });
});

describe('Miro', () => {
  it('lists boards with a search query', async () => {
    const { calls, execution } = await runAction(
      'app.miro',
      { operation: 'listBoards', token: 'miro-token', query: 'launch', limit: 10 },
      () => jsonResponse({ data: [{ id: 'b1', name: 'Launch' }], total: 1 }),
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.miro.com/v2/boards');
    expect(url.searchParams.get('query')).toBe('launch');
    expect(url.searchParams.get('limit')).toBe('10');
    expect(calls[0].headers.authorization).toBe('Bearer miro-token');
    expect(outputOf(execution, 'app.miro')[0].json.id).toBe('b1');
  });

  it('reads a board by id', async () => {
    const { calls, execution } = await runAction(
      'app.miro',
      { operation: 'getBoard', token: 'miro-token', boardId: 'b1' },
      () => jsonResponse({ id: 'b1', name: 'Launch' }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.miro.com/v2/boards/b1');
    expect(outputOf(execution, 'app.miro')[0].json.name).toBe('Launch');
  });

  it('creates a board', async () => {
    const { calls, execution } = await runAction(
      'app.miro',
      { operation: 'createBoard', token: 'miro-token', name: 'Launch', description: 'Sprint plan' },
      () => jsonResponse({ id: 'b2', name: 'Launch' }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.miro.com/v2/boards');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ name: 'Launch', description: 'Sprint plan' });
    expect(outputOf(execution, 'app.miro')[0].json.id).toBe('b2');
  });

  it('creates a sticky note on a board', async () => {
    const { calls, execution } = await runAction(
      'app.miro',
      { operation: 'createStickyNote', token: 'miro-token', boardId: 'b1', content: 'Hello', fillColor: 'blue' },
      () => jsonResponse({ id: 'n1', data: { content: 'Hello' } }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.miro.com/v2/boards/b1/sticky_notes');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      data: { content: 'Hello' },
      style: { fillColor: 'blue' },
    });
    expect(outputOf(execution, 'app.miro')[0].json.id).toBe('n1');
  });
});

describe('Figma', () => {
  it('reads a file with the X-Figma-Token header', async () => {
    const { calls, execution } = await runAction(
      'app.figma',
      { operation: 'getFile', token: 'fig-token', fileKey: 'abc123' },
      () => jsonResponse({ name: 'Design', document: {} }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.figma.com/v1/files/abc123');
    expect(calls[0].headers['x-figma-token']).toBe('fig-token');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(outputOf(execution, 'app.figma')[0].json.name).toBe('Design');
  });

  it('lists comments on a file', async () => {
    const { calls, execution } = await runAction(
      'app.figma',
      { operation: 'listComments', token: 'fig-token', fileKey: 'abc123' },
      () => jsonResponse({ comments: [{ id: 'c1', message: 'Nice' }] }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.figma.com/v1/files/abc123/comments');
    expect(outputOf(execution, 'app.figma')[0].json.message).toBe('Nice');
  });

  it('posts a comment on a file', async () => {
    const { calls, execution } = await runAction(
      'app.figma',
      { operation: 'postComment', token: 'fig-token', fileKey: 'abc123', message: 'Looks good' },
      () => jsonResponse({ id: 'c2', message: 'Looks good' }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.figma.com/v1/files/abc123/comments');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ message: 'Looks good' });
    expect(outputOf(execution, 'app.figma')[0].json.id).toBe('c2');
  });
});

describe('Cal.com', () => {
  it('lists event types with the API version header', async () => {
    const { calls, execution } = await runAction(
      'app.cal-com',
      { operation: 'listEventTypes', token: 'cal-token', username: 'ada' },
      () => jsonResponse({ status: 'success', data: [{ id: 1, slug: 'intro' }] }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.cal.com/v2/event-types?username=ada');
    expect(calls[0].headers.authorization).toBe('Bearer cal-token');
    expect(calls[0].headers['cal-api-version']).toBe('2026-06-12');
    expect(outputOf(execution, 'app.cal-com')[0].json.slug).toBe('intro');
  });

  it('lists bookings filtered by status', async () => {
    const { calls, execution } = await runAction(
      'app.cal-com',
      { operation: 'listBookings', token: 'cal-token', status: 'upcoming' },
      () => jsonResponse({ status: 'success', data: [{ uid: 'bk1', title: 'Intro' }] }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.cal.com/v2/bookings?status=upcoming');
    expect(calls[0].headers['cal-api-version']).toBe('2026-05-01');
    expect(outputOf(execution, 'app.cal-com')[0].json.uid).toBe('bk1');
  });

  it('creates a booking with a numeric event type id', async () => {
    const { calls, execution } = await runAction(
      'app.cal-com',
      {
        operation: 'createBooking',
        token: 'cal-token',
        eventTypeId: '123',
        start: '2027-02-01T15:00:00Z',
        attendeeName: 'Ada',
        attendeeEmail: 'ada@example.com',
        timeZone: 'UTC',
      },
      () => jsonResponse({ status: 'success', data: { uid: 'bk2' } }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.cal.com/v2/bookings');
    expect(calls[0].headers['cal-api-version']).toBe('2026-02-25');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      eventTypeId: 123,
      start: '2027-02-01T15:00:00Z',
      attendee: { name: 'Ada', email: 'ada@example.com', timeZone: 'UTC' },
    });
    expect(outputOf(execution, 'app.cal-com')[0].json.uid).toBe('bk2');
  });

  it('cancels a booking with an optional reason', async () => {
    const { calls, execution } = await runAction(
      'app.cal-com',
      { operation: 'cancelBooking', token: 'cal-token', bookingId: 'bk2', reason: 'Changed plans' },
      () => jsonResponse({ status: 'success', data: { uid: 'bk2', status: 'cancelled' } }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.cal.com/v2/bookings/bk2/cancel');
    expect(calls[0].headers['cal-api-version']).toBe('2026-02-25');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ cancellationReason: 'Changed plans' });
    expect(outputOf(execution, 'app.cal-com')[0].json.status).toBe('cancelled');
  });
});

describe('Eventbrite', () => {
  it('lists organization events', async () => {
    const { calls, execution } = await runAction(
      'app.eventbrite',
      { operation: 'listOrganizationEvents', token: 'eb-token', organizationId: 'org1', status: 'live' },
      () => jsonResponse({ events: [{ id: 'ev1', name: { text: 'Conf' } }], pagination: {} }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://eventbriteapi.com/v3/organizations/org1/events/?status=live');
    expect(calls[0].headers.authorization).toBe('Bearer eb-token');
    expect(outputOf(execution, 'app.eventbrite')[0].json.id).toBe('ev1');
  });

  it('reads one event', async () => {
    const { calls, execution } = await runAction(
      'app.eventbrite',
      { operation: 'getEvent', token: 'eb-token', eventId: 'ev1' },
      () => jsonResponse({ id: 'ev1', name: { text: 'Conf' } }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://eventbriteapi.com/v3/events/ev1/');
    expect(outputOf(execution, 'app.eventbrite')[0].json.name).toEqual({ text: 'Conf' });
  });

  it('lists attendees for an event', async () => {
    const { calls, execution } = await runAction(
      'app.eventbrite',
      { operation: 'listAttendees', token: 'eb-token', eventId: 'ev1', status: 'attending' },
      () => jsonResponse({ attendees: [{ id: 'att1', profile: { name: 'Ada' } }], pagination: {} }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://eventbriteapi.com/v3/events/ev1/attendees/?status=attending');
    expect(outputOf(execution, 'app.eventbrite')[0].json.id).toBe('att1');
  });

  it('creates an event with nested name and start/end objects', async () => {
    const { calls, execution } = await runAction(
      'app.eventbrite',
      {
        operation: 'createEvent',
        token: 'eb-token',
        organizationId: 'org1',
        name: 'Conf',
        timeZone: 'UTC',
        startUtc: '2027-03-01T09:00:00Z',
        endUtc: '2027-03-01T17:00:00Z',
        currency: 'USD',
      },
      () => jsonResponse({ id: 'ev2', name: { html: 'Conf' } }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://eventbriteapi.com/v3/organizations/org1/events/');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      event: {
        name: { html: 'Conf' },
        start: { timezone: 'UTC', utc: '2027-03-01T09:00:00Z' },
        end: { timezone: 'UTC', utc: '2027-03-01T17:00:00Z' },
        currency: 'USD',
      },
    });
    expect(outputOf(execution, 'app.eventbrite')[0].json.id).toBe('ev2');
  });
});

describe('Habitica', () => {
  const credentials: NonNullable<RunOptions['credentials']> = {
    cred_hab: {
      id: 'cred_hab',
      name: 'Habitica',
      type: 'http',
      data: { headers: HABITICA_HEADERS },
    },
  };

  it('sends saved Habitica headers on get user', async () => {
    const { calls, execution } = await runAction(
      'app.habitica',
      { operation: 'getUser', credentialId: 'cred_hab' },
      () => jsonResponse({ success: true, data: { _id: 'u1', profile: { name: 'Ada' } } }),
      { credentials },
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://habitica.com/api/v3/user');
    expect(calls[0].headers['x-api-user']).toBe('user-123');
    expect(calls[0].headers['x-api-key']).toBe('habit-key');
    expect(calls[0].headers['x-client']).toBe('user-123-Terressamation');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(outputOf(execution, 'app.habitica')[0].json._id).toBe('u1');
  });

  it('lists tasks by type', async () => {
    const { calls, execution } = await runAction(
      'app.habitica',
      { operation: 'listTasks', credentialId: 'cred_hab', type: 'todos' },
      () => jsonResponse({ success: true, data: [{ id: 'task1', text: 'Walk' }] }),
      { credentials },
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://habitica.com/api/v3/tasks/user?type=todos');
    expect(outputOf(execution, 'app.habitica')[0].json.id).toBe('task1');
  });

  it('creates a task', async () => {
    const { calls, execution } = await runAction(
      'app.habitica',
      { operation: 'createTask', credentialId: 'cred_hab', text: 'Walk', type: 'todo', notes: 'Daily' },
      () => jsonResponse({ success: true, data: { id: 'task2', text: 'Walk' } }),
      { credentials },
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://habitica.com/api/v3/tasks/user');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ text: 'Walk', type: 'todo', notes: 'Daily' });
    expect(outputOf(execution, 'app.habitica')[0].json.id).toBe('task2');
  });

  it('scores a task up or down', async () => {
    const { calls, execution } = await runAction(
      'app.habitica',
      { operation: 'scoreTask', credentialId: 'cred_hab', taskId: 'task1', direction: 'up' },
      () => jsonResponse({ success: true, data: { id: 'task1', delta: 1 } }),
      { credentials },
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://habitica.com/api/v3/tasks/task1/score/up');
    expect(calls[0].headers['x-api-key']).toBe('habit-key');
    expect(outputOf(execution, 'app.habitica')[0].json.delta).toBe(1);
  });
});

describe('Toggl', () => {
  const basic = `Basic ${Buffer.from('toggl-token:api_token').toString('base64')}`;

  it('lists workspaces with basic auth', async () => {
    const { calls, execution } = await runAction(
      'app.toggl',
      { operation: 'listWorkspaces', username: 'toggl-token', password: 'api_token' },
      () => jsonResponse([{ id: 777, name: 'Studio' }]),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://api.track.toggl.com/api/v9/me/workspaces');
    expect(calls[0].headers.authorization).toBe(basic);
    expect(outputOf(execution, 'app.toggl')[0].json.id).toBe(777);
  });

  it('lists time entries in a date range', async () => {
    const { calls, execution } = await runAction(
      'app.toggl',
      {
        operation: 'listTimeEntries',
        username: 'toggl-token',
        password: 'api_token',
        startDate: '2027-01-01',
        endDate: '2027-01-31',
      },
      () => jsonResponse([{ id: 1, description: 'Work', duration: 3600 }]),
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.track.toggl.com/api/v9/me/time_entries');
    expect(url.searchParams.get('start_date')).toBe('2027-01-01');
    expect(url.searchParams.get('end_date')).toBe('2027-01-31');
    expect(outputOf(execution, 'app.toggl')[0].json.description).toBe('Work');
  });

  it('creates a time entry with numeric duration and project id', async () => {
    const { calls, execution } = await runAction(
      'app.toggl',
      {
        operation: 'createTimeEntry',
        username: 'toggl-token',
        password: 'api_token',
        workspaceId: '777',
        description: 'Work',
        start: '2027-01-01T09:00:00Z',
        duration: 3600,
        projectId: '193',
      },
      () => jsonResponse({ id: 2, description: 'Work' }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.track.toggl.com/api/v9/workspaces/777/time_entries');
    expect(calls[0].headers.authorization).toBe(basic);
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      description: 'Work',
      start: '2027-01-01T09:00:00Z',
      duration: 3600,
      project_id: 193,
      created_with: 'terressamation',
    });
    expect(outputOf(execution, 'app.toggl')[0].json.id).toBe(2);
  });

  it('stops a running time entry with PATCH', async () => {
    const { calls, execution } = await runAction(
      'app.toggl',
      {
        operation: 'stopTimeEntry',
        username: 'toggl-token',
        password: 'api_token',
        workspaceId: '777',
        timeEntryId: '2',
      },
      () => jsonResponse({ id: 2, stop: '2027-01-01T10:00:00Z' }),
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('PATCH');
    expect(calls[0].url).toBe('https://api.track.toggl.com/api/v9/workspaces/777/time_entries/2/stop');
    expect(calls[0].headers.authorization).toBe(basic);
    expect(outputOf(execution, 'app.toggl')[0].json.stop).toBe('2027-01-01T10:00:00Z');
  });
});
