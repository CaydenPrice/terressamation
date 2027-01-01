import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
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

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_social',
    name,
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

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json' },
  });
}

interface OpCase {
  operation: string;
  config: Record<string, unknown>;
  response: unknown;
  method: string;
  path: string;
  query?: Record<string, string>;
  fixedQuery?: Record<string, string>;
  absentQuery?: string[];
  headers?: Record<string, string>;
  body?: unknown;
  bodyCheck?: (body: Record<string, unknown>) => void;
  output?: (items: { json: Record<string, unknown> }[]) => void;
}

async function runCase(type: string, testCase: OpCase) {
  const { calls, fetchImpl } = captureFetch(() => jsonResponse(testCase.response));
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', { operation: testCase.operation, ...testCase.config });
  const workflow = makeWorkflow('Social test', [trigger, action], [link(trigger, action)]);
  const execution = await runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
  expect(execution.status, `${type}.${testCase.operation} failed: ${execution.error ?? ''}`).toBe('success');
  expect(calls).toHaveLength(1);
  const call = calls[0];
  const url = new URL(call.url);
  expect(call.method).toBe(testCase.method);
  expect(url.pathname).toBe(testCase.path);
  for (const [key, value] of Object.entries(testCase.query ?? {})) {
    expect(url.searchParams.get(key), `query ${key}`).toBe(value);
  }
  for (const [key, value] of Object.entries(testCase.fixedQuery ?? {})) {
    expect(url.searchParams.get(key), `fixed query ${key}`).toBe(value);
  }
  for (const key of testCase.absentQuery ?? []) {
    expect(url.searchParams.has(key), `unexpected query ${key}`).toBe(false);
  }
  for (const [key, value] of Object.entries(testCase.headers ?? {})) {
    expect(call.headers[key.toLowerCase()], `header ${key}`).toBe(value);
  }
  if (testCase.body !== undefined) {
    expect(call.body, 'request body').toBeDefined();
    expect(JSON.parse(call.body ?? 'null')).toEqual(testCase.body);
  }
  if (testCase.bodyCheck) {
    expect(call.body, 'request body').toBeDefined();
    testCase.bodyCheck(JSON.parse(call.body ?? 'null') as Record<string, unknown>);
  }
  const step = execution.steps.find((entry) => entry.nodeType === type);
  expect(step, `missing step for ${type}`).toBeDefined();
  const items = (step?.output.main ?? []) as { json: Record<string, unknown> }[];
  testCase.output?.(items);
  return items;
}

describe('social integrations', () => {
  it('runs Bluesky operations', async () => {
    const token = { token: 'bsky-jwt' };
    await runCase('app.bluesky', {
      operation: 'getProfile',
      config: { ...token, actor: 'ada.bsky.social' },
      response: { did: 'did:plc:1', handle: 'ada.bsky.social' },
      method: 'GET',
      path: '/xrpc/app.bsky.actor.getProfile',
      query: { actor: 'ada.bsky.social' },
      headers: { authorization: 'Bearer bsky-jwt' },
      output: (items) => expect(items[0].json.handle).toBe('ada.bsky.social'),
    });
    await runCase('app.bluesky', {
      operation: 'getTimeline',
      config: { ...token, limit: 5 },
      response: { feed: [{ post: { uri: 'at://1' } }, { post: { uri: 'at://2' } }] },
      method: 'GET',
      path: '/xrpc/app.bsky.feed.getTimeline',
      query: { limit: '5' },
      headers: { authorization: 'Bearer bsky-jwt' },
      output: (items) => expect(items).toHaveLength(2),
    });
    await runCase('app.bluesky', {
      operation: 'createPost',
      config: { ...token, repo: 'ada.bsky.social', text: 'Hello Bluesky' },
      response: { uri: 'at://post/1', cid: 'bafy1' },
      method: 'POST',
      path: '/xrpc/com.atproto.repo.createRecord',
      headers: { authorization: 'Bearer bsky-jwt', 'content-type': 'application/json' },
      bodyCheck: (body) => {
        expect(body.repo).toBe('ada.bsky.social');
        expect(body.collection).toBe('app.bsky.feed.post');
        const record = body.record as Record<string, unknown>;
        expect(record.text).toBe('Hello Bluesky');
        expect(record.$type).toBe('app.bsky.feed.post');
        expect(typeof record.createdAt).toBe('string');
      },
      output: (items) => expect(items[0].json.uri).toBe('at://post/1'),
    });
  });

  it('runs Mastodon operations', async () => {
    const token = { token: 'masto-token' };
    await runCase('app.mastodon', {
      operation: 'createStatus',
      config: { ...token, status: 'Hello fediverse', visibility: 'unlisted' },
      response: { id: '1' },
      method: 'POST',
      path: '/api/v1/statuses',
      headers: { authorization: 'Bearer masto-token' },
      body: { status: 'Hello fediverse', visibility: 'unlisted' },
      output: (items) => expect(items[0].json.id).toBe('1'),
    });
    await runCase('app.mastodon', {
      operation: 'homeTimeline',
      config: { ...token, limit: 5 },
      response: [{ id: '1' }, { id: '2' }],
      method: 'GET',
      path: '/api/v1/timelines/home',
      query: { limit: '5' },
      headers: { authorization: 'Bearer masto-token' },
      output: (items) => expect(items.map((item) => item.json.id)).toEqual(['1', '2']),
    });
    await runCase('app.mastodon', {
      operation: 'search',
      config: { ...token, query: 'automation', type: 'statuses' },
      response: { accounts: [], statuses: [{ id: '9' }], hashtags: [] },
      method: 'GET',
      path: '/api/v2/search',
      query: { q: 'automation', type: 'statuses' },
      headers: { authorization: 'Bearer masto-token' },
      output: (items) => {
        const statuses = items[0].json.statuses as { id: string }[];
        expect(statuses[0].id).toBe('9');
      },
    });
  });

  it('runs Reddit operations', async () => {
    const token = { token: 'reddit-token' };
    const children = { data: { children: [{ kind: 't3', data: { id: 'a' } }, { kind: 't3', data: { id: 'b' } }] } };
    const headers = { authorization: 'Bearer reddit-token', 'user-agent': 'Terressamation/1.0 (workflow automation)' };
    await runCase('app.reddit', {
      operation: 'listHot',
      config: { ...token, subreddit: 'automation', limit: 2 },
      response: children,
      method: 'GET',
      path: '/r/automation/hot',
      query: { limit: '2' },
      headers,
      output: (items) => {
        expect(items).toHaveLength(2);
        expect(items[0].json.kind).toBe('t3');
      },
    });
    await runCase('app.reddit', {
      operation: 'listNew',
      config: { ...token, subreddit: 'automation', limit: 2 },
      response: children,
      method: 'GET',
      path: '/r/automation/new',
      query: { limit: '2' },
      headers,
      output: (items) => expect(items).toHaveLength(2),
    });
    await runCase('app.reddit', {
      operation: 'search',
      config: { ...token, subreddit: 'automation', query: 'rss', limit: 3 },
      response: children,
      method: 'GET',
      path: '/r/automation/search',
      query: { q: 'rss', limit: '3' },
      fixedQuery: { restrict_sr: 'true', sort: 'relevance' },
      headers,
      output: (items) => expect(items).toHaveLength(2),
    });
  });

  it('runs X operations', async () => {
    const token = { token: 'x-token' };
    await runCase('app.x-twitter', {
      operation: 'getUserByUsername',
      config: { ...token, username: 'openai' },
      response: { data: { id: '1', username: 'openai' } },
      method: 'GET',
      path: '/2/users/by/username/openai',
      fixedQuery: { 'user.fields': 'created_at,description,public_metrics' },
      headers: { authorization: 'Bearer x-token' },
      output: (items) => {
        const data = items[0].json.data as { username: string };
        expect(data.username).toBe('openai');
      },
    });
    await runCase('app.x-twitter', {
      operation: 'searchRecent',
      config: { ...token, query: 'automation', maxResults: 10 },
      response: { data: [{ id: '1', text: 'hi' }], meta: { result_count: 1 } },
      method: 'GET',
      path: '/2/tweets/search/recent',
      query: { query: 'automation', max_results: '10' },
      headers: { authorization: 'Bearer x-token' },
      output: (items) => {
        const data = items[0].json.data as { text: string }[];
        expect(data[0].text).toBe('hi');
      },
    });
    await runCase('app.x-twitter', {
      operation: 'postTweet',
      config: { ...token, text: 'Hello X' },
      response: { data: { id: '99', text: 'Hello X' } },
      method: 'POST',
      path: '/2/tweets',
      headers: { authorization: 'Bearer x-token' },
      body: { text: 'Hello X' },
      output: (items) => {
        const data = items[0].json.data as { id: string };
        expect(data.id).toBe('99');
      },
    });
  });

  it('runs YouTube operations', async () => {
    const key = { token: 'yt-key' };
    await runCase('app.youtube', {
      operation: 'search',
      config: { ...key, query: 'ai agents', maxResults: 2 },
      response: { items: [{ id: { videoId: 'v1' } }, { id: { videoId: 'v2' } }] },
      method: 'GET',
      path: '/youtube/v3/search',
      query: { key: 'yt-key', q: 'ai agents', maxResults: '2' },
      fixedQuery: { part: 'snippet', type: 'video' },
      output: (items) => expect(items).toHaveLength(2),
    });
    await runCase('app.youtube', {
      operation: 'listVideos',
      config: { ...key, videoId: 'v1' },
      response: { items: [{ id: 'v1', snippet: { title: 'Demo' } }] },
      method: 'GET',
      path: '/youtube/v3/videos',
      query: { key: 'yt-key', id: 'v1' },
      fixedQuery: { part: 'snippet,statistics' },
      output: (items) => expect(items[0].json.id).toBe('v1'),
    });
    await runCase('app.youtube', {
      operation: 'listChannels',
      config: { ...key, handle: '@YouTube' },
      response: { items: [{ id: 'c1' }] },
      method: 'GET',
      path: '/youtube/v3/channels',
      query: { key: 'yt-key', forHandle: '@YouTube' },
      fixedQuery: { part: 'snippet,statistics' },
      output: (items) => expect(items).toHaveLength(1),
    });
  });

  it('runs Twitch operations with the Client-Id header', async () => {
    const auth = { token: 'client-id-123' };
    const headers = { 'client-id': 'client-id-123' };
    await runCase('app.twitch', {
      operation: 'listStreams',
      config: { ...auth, userLogin: 'twitch', first: 2 },
      response: { data: [{ id: 's1', user_login: 'twitch' }, { id: 's2' }] },
      method: 'GET',
      path: '/helix/streams',
      query: { user_login: 'twitch', first: '2' },
      headers,
      output: (items) => expect(items).toHaveLength(2),
    });
    await runCase('app.twitch', {
      operation: 'getUsers',
      config: { ...auth, logins: 'twitch' },
      response: { data: [{ id: '1', login: 'twitch' }] },
      method: 'GET',
      path: '/helix/users',
      query: { login: 'twitch' },
      headers,
      output: (items) => expect(items).toHaveLength(1),
    });
    await runCase('app.twitch', {
      operation: 'topGames',
      config: { ...auth, first: 5 },
      response: { data: [{ id: 'g1', name: 'Chess' }] },
      method: 'GET',
      path: '/helix/games/top',
      query: { first: '5' },
      headers,
      output: (items) => expect(items[0].json.name).toBe('Chess'),
    });
  });

  it('runs Spotify operations', async () => {
    const token = { token: 'spotify-token' };
    await runCase('app.spotify', {
      operation: 'search',
      config: { ...token, query: 'lofi', type: 'track', limit: 5 },
      response: { tracks: { items: [{ id: 't1', name: 'Lofi' }] } },
      method: 'GET',
      path: '/v1/search',
      query: { q: 'lofi', type: 'track', limit: '5' },
      headers: { authorization: 'Bearer spotify-token' },
      output: (items) => {
        const tracks = items[0].json.tracks as { items: { name: string }[] };
        expect(tracks.items[0].name).toBe('Lofi');
      },
    });
    await runCase('app.spotify', {
      operation: 'getPlaylist',
      config: { ...token, playlistId: 'pl1' },
      response: { id: 'pl1', name: 'Focus' },
      method: 'GET',
      path: '/v1/playlists/pl1',
      headers: { authorization: 'Bearer spotify-token' },
      output: (items) => expect(items[0].json.name).toBe('Focus'),
    });
    await runCase('app.spotify', {
      operation: 'recentlyPlayed',
      config: { ...token, limit: 5 },
      response: { items: [{ track: { id: 't1' } }, { track: { id: 't2' } }] },
      method: 'GET',
      path: '/v1/me/player/recently-played',
      query: { limit: '5' },
      headers: { authorization: 'Bearer spotify-token' },
      output: (items) => expect(items).toHaveLength(2),
    });
  });

  it('runs DEV Community operations', async () => {
    const key = { token: 'dev-key' };
    const headers = { 'api-key': 'dev-key' };
    await runCase('app.devto', {
      operation: 'listArticles',
      config: { ...key, tag: 'webdev', username: '', perPage: 5 },
      response: [{ id: 1, title: 'A' }, { id: 2, title: 'B' }],
      method: 'GET',
      path: '/api/articles',
      query: { tag: 'webdev', per_page: '5' },
      absentQuery: ['username'],
      headers,
      output: (items) => expect(items.map((item) => item.json.title)).toEqual(['A', 'B']),
    });
    await runCase('app.devto', {
      operation: 'myArticles',
      config: { ...key, perPage: 2 },
      response: [{ id: 3, title: 'Mine' }],
      method: 'GET',
      path: '/api/articles/me',
      query: { per_page: '2' },
      headers,
      output: (items) => expect(items).toHaveLength(1),
    });
    await runCase('app.devto', {
      operation: 'createArticle',
      config: { ...key, title: 'Hello', body: '# Hi', published: true, tags: '["automation","ai"]' },
      response: { id: 9, title: 'Hello' },
      method: 'POST',
      path: '/api/articles',
      headers,
      body: {
        article: {
          title: 'Hello',
          body_markdown: '# Hi',
          published: true,
          tags: ['automation', 'ai'],
        },
      },
      output: (items) => expect(items[0].json.id).toBe(9),
    });
  });
});
