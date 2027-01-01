import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { COLLAB_INTEGRATIONS } from '../shared/integrations/collab';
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
    id: 'wf_collab',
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

type OutputItem = { json: Record<string, unknown> };

interface CaseSpec {
  config: Record<string, unknown>;
  method?: string;
  response: unknown;
  verify: (url: URL, call: CapturedCall) => void;
  expectItems?: number;
  verifyOutput?: (items: OutputItem[]) => void;
}

const BASE_CONFIG: Record<string, Record<string, unknown>> = {
  'slack-bot': { token: 'xoxb-test-token' },
  'discord-bot': { token: 'Bot test-bot-token' },
  mattermost: { serverUrl: 'https://chat.example.com', token: 'mm-test-token' },
  zulip: { siteUrl: 'https://acme.zulipchat.com', username: 'bot@example.com', password: 'zulip-test-key' },
  rocketchat: { serverUrl: 'https://chat.example.com', token: 'rc-test-token' },
  basecamp: { accountId: '123456', token: 'bc-test-token' },
  wrike: { apiUrl: 'https://www.wrike.com/api/v4', token: 'wrike-test-token' },
  smartsheet: { token: 'smartsheet-test-token' },
};

const CASES: Record<string, CaseSpec> = {
  /* ------------------------------- Slack Bot ------------------------------ */
  'slack-bot.sendMessage': {
    config: { channel: 'C0123456789', text: 'Hello from tests' },
    response: { ok: true, ts: '1700000000.000100', channel: 'C0123456789', message: { text: 'Hello from tests' } },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://slack.com/api/chat.postMessage');
      expect(call.headers.authorization).toBe('Bearer xoxb-test-token');
      expect(call.headers['content-type']).toContain('application/json');
      expect(JSON.parse(call.body ?? '{}')).toEqual({ channel: 'C0123456789', text: 'Hello from tests' });
    },
    verifyOutput: (items) => {
      expect(items[0].json.channel).toBe('C0123456789');
    },
  },
  'slack-bot.listChannels': {
    config: { limit: 10, types: 'public_channel' },
    response: { ok: true, channels: [{ id: 'C1', name: 'general' }, { id: 'C2', name: 'random' }] },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://slack.com/api/conversations.list');
      expect(url.searchParams.get('limit')).toBe('10');
      expect(url.searchParams.get('types')).toBe('public_channel');
      expect(url.searchParams.get('exclude_archived')).toBe('true');
      expect(call.headers.authorization).toBe('Bearer xoxb-test-token');
    },
    expectItems: 2,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('C1');
    },
  },
  'slack-bot.lookupUserByEmail': {
    config: { email: 'ada@example.com' },
    response: { ok: true, user: { id: 'U1', name: 'ada', profile: { email: 'ada@example.com' } } },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://slack.com/api/users.lookupByEmail');
      expect(url.searchParams.get('email')).toBe('ada@example.com');
      expect(call.headers.authorization).toBe('Bearer xoxb-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('U1');
    },
  },

  /* ------------------------------ Discord Bot ----------------------------- */
  'discord-bot.getCurrentUser': {
    config: {},
    response: { id: 'U1', username: 'TerressaBot' },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://discord.com/api/v10/users/@me');
      expect(call.headers.authorization).toBe('Bot test-bot-token');
      expect(call.headers['user-agent']).toContain('DiscordBot');
    },
    verifyOutput: (items) => {
      expect(items[0].json.username).toBe('TerressaBot');
    },
  },
  'discord-bot.listGuilds': {
    config: {},
    response: [{ id: 'G1', name: 'Terres' }, { id: 'G2', name: 'Friends' }],
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://discord.com/api/v10/users/@me/guilds');
      expect(call.headers.authorization).toBe('Bot test-bot-token');
    },
    expectItems: 2,
    verifyOutput: (items) => {
      expect(items[0].json.name).toBe('Terres');
    },
  },
  'discord-bot.listChannels': {
    config: { guildId: 'G1' },
    response: [{ id: 'C1', name: 'general' }],
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://discord.com/api/v10/guilds/G1/channels');
      expect(call.headers.authorization).toBe('Bot test-bot-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('C1');
    },
  },
  'discord-bot.createMessage': {
    config: { channelId: 'C1', content: 'Hello from tests' },
    response: { id: 'M1', channel_id: 'C1', content: 'Hello from tests' },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://discord.com/api/v10/channels/C1/messages');
      expect(call.headers.authorization).toBe('Bot test-bot-token');
      expect(JSON.parse(call.body ?? '{}')).toEqual({ content: 'Hello from tests' });
    },
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('M1');
    },
  },

  /* ------------------------------- Mattermost ----------------------------- */
  'mattermost.createPost': {
    config: { channelId: 'ch1', message: 'Hello from tests' },
    response: { id: 'post1', channel_id: 'ch1', message: 'Hello from tests' },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://chat.example.com/api/v4/posts');
      expect(call.headers.authorization).toBe('Bearer mm-test-token');
      expect(JSON.parse(call.body ?? '{}')).toEqual({ channel_id: 'ch1', message: 'Hello from tests' });
    },
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('post1');
    },
  },
  'mattermost.listChannels': {
    config: { teamId: 'team1', page: 0, perPage: 20 },
    response: [{ id: 'ch1', name: 'town-square' }],
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://chat.example.com/api/v4/teams/team1/channels');
      expect(url.searchParams.get('page')).toBe('0');
      expect(url.searchParams.get('per_page')).toBe('20');
      expect(call.headers.authorization).toBe('Bearer mm-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('ch1');
    },
  },
  'mattermost.listUsers': {
    config: { page: 0, perPage: 20 },
    response: [{ id: 'u1', username: 'ada' }],
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://chat.example.com/api/v4/users');
      expect(url.searchParams.get('page')).toBe('0');
      expect(url.searchParams.get('per_page')).toBe('20');
      expect(call.headers.authorization).toBe('Bearer mm-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.username).toBe('ada');
    },
  },

  /* --------------------------------- Zulip -------------------------------- */
  'zulip.sendMessage': {
    config: { stream: 'general', topic: 'Launch', content: 'Hello from tests' },
    response: { result: 'success', msg: '', id: 1 },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://acme.zulipchat.com/api/v1/messages');
      expect(call.headers.authorization).toBe(`Basic ${Buffer.from('bot@example.com:zulip-test-key').toString('base64')}`);
      expect(call.headers['content-type']).toContain('application/x-www-form-urlencoded');
      const params = new URLSearchParams(call.body ?? '');
      expect(params.get('type')).toBe('stream');
      expect(params.get('to')).toBe('general');
      expect(params.get('topic')).toBe('Launch');
      expect(params.get('content')).toBe('Hello from tests');
    },
    verifyOutput: (items) => {
      expect(items[0].json.result).toBe('success');
    },
  },
  'zulip.listUsers': {
    config: {},
    response: { result: 'success', msg: '', members: [{ user_id: 1, email: 'bot@example.com' }, { user_id: 2, email: 'ada@example.com' }] },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://acme.zulipchat.com/api/v1/users');
      expect(call.headers.authorization).toBe(`Basic ${Buffer.from('bot@example.com:zulip-test-key').toString('base64')}`);
    },
    expectItems: 2,
    verifyOutput: (items) => {
      expect(items[1].json.user_id).toBe(2);
    },
  },
  'zulip.listStreams': {
    config: {},
    response: { result: 'success', msg: '', streams: [{ stream_id: 5, name: 'general' }] },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://acme.zulipchat.com/api/v1/streams');
      expect(call.headers.authorization).toBe(`Basic ${Buffer.from('bot@example.com:zulip-test-key').toString('base64')}`);
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.stream_id).toBe(5);
    },
  },

  /* ------------------------------ Rocket.Chat ----------------------------- */
  'rocketchat.postMessage': {
    config: { channel: '#general', text: 'Hello from tests' },
    response: { success: true, message: { _id: 'm1', msg: 'Hello from tests', rid: 'GENERAL' } },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://chat.example.com/api/v1/chat.postMessage');
      expect(call.headers.authorization).toBe('Bearer rc-test-token');
      expect(JSON.parse(call.body ?? '{}')).toEqual({ channel: '#general', text: 'Hello from tests' });
    },
    verifyOutput: (items) => {
      expect((items[0].json.message as { _id?: string })._id).toBe('m1');
    },
  },
  'rocketchat.listChannels': {
    config: { count: 20, offset: 0 },
    response: { success: true, channels: [{ _id: 'c1', name: 'general' }], count: 1, offset: 0, total: 1 },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://chat.example.com/api/v1/channels.list');
      expect(url.searchParams.get('count')).toBe('20');
      expect(url.searchParams.get('offset')).toBe('0');
      expect(call.headers.authorization).toBe('Bearer rc-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json._id).toBe('c1');
    },
  },
  'rocketchat.listUsers': {
    config: { count: 20, offset: 0 },
    response: { success: true, users: [{ _id: 'u1', username: 'ada' }], count: 1, offset: 0, total: 1 },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://chat.example.com/api/v1/users.list');
      expect(url.searchParams.get('count')).toBe('20');
      expect(url.searchParams.get('offset')).toBe('0');
      expect(call.headers.authorization).toBe('Bearer rc-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.username).toBe('ada');
    },
  },

  /* -------------------------------- Basecamp ------------------------------ */
  'basecamp.listProjects': {
    config: {},
    response: [{ id: 1, name: 'Client work' }, { id: 2, name: 'Internal' }],
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://3.basecampapi.com/123456/projects.json');
      expect(call.headers.authorization).toBe('Bearer bc-test-token');
      expect(call.headers['user-agent']).toContain('Terressamation');
    },
    expectItems: 2,
    verifyOutput: (items) => {
      expect(items[0].json.name).toBe('Client work');
    },
  },
  'basecamp.listTodolists': {
    config: { projectId: 'bucket1' },
    response: [{ id: 2, name: 'Launch tasks' }],
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://3.basecampapi.com/123456/buckets/bucket1/todolists.json');
      expect(call.headers.authorization).toBe('Bearer bc-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.name).toBe('Launch tasks');
    },
  },
  'basecamp.createTodo': {
    config: { projectId: 'bucket1', todolistId: 'list1', content: 'Send the invoice', description: 'Due Friday' },
    response: { id: 3, content: 'Send the invoice', status: 'active' },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe(
        'https://3.basecampapi.com/123456/buckets/bucket1/todolists/list1/todos.json',
      );
      expect(call.headers.authorization).toBe('Bearer bc-test-token');
      expect(JSON.parse(call.body ?? '{}')).toEqual({
        content: 'Send the invoice',
        description: 'Due Friday',
      });
    },
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe(3);
    },
  },

  /* --------------------------------- Wrike -------------------------------- */
  'wrike.listFolders': {
    config: {},
    response: { kind: 'folders', data: [{ id: 'F1', title: 'Marketing' }, { id: 'F2', title: 'Ops' }] },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://www.wrike.com/api/v4/folders');
      expect(call.headers.authorization).toBe('Bearer wrike-test-token');
    },
    expectItems: 2,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('F1');
    },
  },
  'wrike.listTasks': {
    config: { status: 'Active' },
    response: { kind: 'tasks', data: [{ id: 'T1', title: 'Write launch post' }] },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://www.wrike.com/api/v4/tasks');
      expect(url.searchParams.get('status')).toBe('Active');
      expect(call.headers.authorization).toBe('Bearer wrike-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('T1');
    },
  },
  'wrike.createTask': {
    config: { folderId: 'F1', title: 'New task', description: 'Details' },
    method: 'POST',
    response: { kind: 'tasks', data: [{ id: 'T2', title: 'New task' }] },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://www.wrike.com/api/v4/folders/F1/tasks');
      expect(url.searchParams.get('title')).toBe('New task');
      expect(url.searchParams.get('description')).toBe('Details');
      expect(call.headers.authorization).toBe('Bearer wrike-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe('T2');
    },
  },

  /* ------------------------------ Smartsheet ------------------------------ */
  'smartsheet.listSheets': {
    config: {},
    response: { data: [{ id: 100, name: 'Leads' }, { id: 101, name: 'Tasks' }], totalCount: 2 },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://api.smartsheet.com/2.0/sheets');
      expect(call.headers.authorization).toBe('Bearer smartsheet-test-token');
    },
    expectItems: 2,
    verifyOutput: (items) => {
      expect(items[1].json.name).toBe('Tasks');
    },
  },
  'smartsheet.listRows': {
    config: { sheetId: '100' },
    response: {
      id: 100,
      name: 'Leads',
      rows: [{ id: 10, rowNumber: 1, cells: [{ columnId: 1, value: 'Ada' }] }],
    },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://api.smartsheet.com/2.0/sheets/100');
      expect(call.headers.authorization).toBe('Bearer smartsheet-test-token');
    },
    expectItems: 1,
    verifyOutput: (items) => {
      expect(items[0].json.id).toBe(10);
    },
  },
  'smartsheet.addRow': {
    config: { sheetId: '100', cells: '[{"columnId": 123, "value": "Hello"}]' },
    response: { result: [{ id: 11, rowNumber: 2 }], message: 'SUCCESS' },
    verify: (url, call) => {
      expect(url.origin + url.pathname).toBe('https://api.smartsheet.com/2.0/sheets/100/rows');
      expect(call.headers.authorization).toBe('Bearer smartsheet-test-token');
      expect(JSON.parse(call.body ?? '[]')).toEqual([{ cells: [{ columnId: 123, value: 'Hello' }] }]);
    },
    verifyOutput: (items) => {
      expect(items[0].json.message).toBe('SUCCESS');
    },
  },
};

describe('collaboration integration catalog', () => {
  it('ships 8 collaboration app nodes with operation pickers and defaults', () => {
    expect(COLLAB_INTEGRATIONS).toHaveLength(8);
    expect(new Set(COLLAB_INTEGRATIONS.map((entry) => entry.id)).size).toBe(8);
    for (const integration of COLLAB_INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(def?.category).toBe('action');
      expect(def?.description.length, integration.id).toBeGreaterThan(20);
      expect(integration.operations.length, integration.id).toBeGreaterThanOrEqual(3);
      expect(def?.defaults.operation, integration.id).toBe(integration.operations[0].id);
      for (const op of integration.operations) {
        for (const field of op.fields ?? []) {
          expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        }
      }
    }
  });
});

describe('collaboration integrations execute every operation', () => {
  for (const integration of COLLAB_INTEGRATIONS) {
    describe(`${integration.label} (app.${integration.id})`, () => {
      for (const op of integration.operations) {
        it(`${op.label} (${op.id}) sends a request and shapes the result`, async () => {
          const key = `${integration.id}.${op.id}`;
          const spec = CASES[key];
          expect(spec, `missing test case for ${key}`).toBeDefined();
          if (!spec) return;

          const response = spec.response;
          const { calls, fetchImpl } = captureFetch(() => jsonResponse(response));
          const execution = await runIntegrationNode(
            `app.${integration.id}`,
            { ...BASE_CONFIG[integration.id], operation: op.id, ...spec.config },
            fetchImpl,
          );

          expect(execution.status, execution.error).toBe('success');
          expect(calls).toHaveLength(1);
          const call = calls[0];
          expect(call.method).toBe(spec.method ?? op.method);
          spec.verify(new URL(call.url), call);

          const step = stepOutput(execution, `app.${integration.id}`);
          const items = (step.output.main ?? []) as OutputItem[];
          expect(items.length, `output items for ${key}`).toBeGreaterThan(0);
          if (spec.expectItems !== undefined) expect(items).toHaveLength(spec.expectItems);
          spec.verifyOutput?.(items);
        });
      }
    });
  }
});
