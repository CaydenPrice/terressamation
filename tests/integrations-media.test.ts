import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { INTEGRATIONS } from '../shared/integrations/index';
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
    position: { x: sequence * 200, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return {
    id: 'wf_media',
    name: 'Media test',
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
    const call: CapturedCall = { url: String(input), method: (init?.method ?? 'GET').toUpperCase(), headers };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

async function runMedia(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{}' });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow([trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: {} });
}

function stepJson(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string) {
  const step = execution.steps.find((entry) => entry.nodeType === type);
  if (!step) throw new Error(`Missing step for ${type}`);
  return step.output.main?.[0].json as Record<string, unknown>;
}

describe('media integration catalog entries', () => {
  it('includes all 8 media services with unique ids', () => {
    for (const id of ['imgur', 'vimeo', 'dailymotion', 'giphy', 'unsplash', 'pexels', 'pixabay', 'picsum']) {
      expect(INTEGRATIONS.some((entry) => entry.id === id), id).toBe(true);
      expect(getNodeType(`app.${id}`), id).toBeDefined();
    }
  });
});

describe('imgur', () => {
  it('lists gallery, searches, gets an image, and lists account images', async () => {
    const listCall = captureFetch(() => json({ data: [{ id: 'g1' }] }));
    const first = await runMedia('app.imgur', { operation: 'gallery', token: 'img-token' }, listCall.fetchImpl);
    expect(first.status).toBe('success');
    expect(listCall.calls[0]).toMatchObject({ method: 'GET', url: 'https://api.imgur.com/3/gallery' });
    expect(listCall.calls[0].headers.authorization).toBe('Bearer img-token');
    expect(stepJson(first, 'app.imgur').id).toBe('g1');

    const search = captureFetch(() => json({ data: [{ id: 'g2' }] }));
    const s = await runMedia('app.imgur', { operation: 'searchGallery', token: 'img-token', query: 'cats' }, search.fetchImpl);
    expect(s.status).toBe('success');
    expect(new URL(search.calls[0].url).searchParams.get('q')).toBe('cats');

    const get = captureFetch(() => json({ data: { id: 'g3' } }));
    const g = await runMedia('app.imgur', { operation: 'getImage', token: 'img-token', imageId: 'abc' }, get.fetchImpl);
    expect(g.status).toBe('success');
    expect(get.calls[0].url).toBe('https://api.imgur.com/3/image/abc');
    expect(stepJson(g, 'app.imgur').id).toBe('g3');

    const account = captureFetch(() => json({ data: [{ id: 'g4' }] }));
    const a = await runMedia('app.imgur', { operation: 'accountImages', token: 'img-token' }, account.fetchImpl);
    expect(a.status).toBe('success');
    expect(account.calls[0].url).toBe('https://api.imgur.com/3/account/me/images');
  });
});

describe('vimeo', () => {
  it('reads the account, searches videos, and gets a video', async () => {
    const me = captureFetch(() => json({ name: 'Ada' }));
    const account = await runMedia('app.vimeo', { operation: 'me', token: 'v-token' }, me.fetchImpl);
    expect(account.status).toBe('success');
    expect(me.calls[0].url).toBe('https://api.vimeo.com/me');
    expect(me.calls[0].headers.authorization).toBe('Bearer v-token');
    expect(stepJson(account, 'app.vimeo').name).toBe('Ada');

    const search = captureFetch(() => json({ data: [{ uri: '/videos/1' }] }));
    const s = await runMedia('app.vimeo', { operation: 'searchVideos', token: 'v-token', query: 'cats', perPage: 5 }, search.fetchImpl);
    expect(s.status).toBe('success');
    const searchUrl = new URL(search.calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.vimeo.com/videos');
    expect(searchUrl.searchParams.get('query')).toBe('cats');
    expect(searchUrl.searchParams.get('per_page')).toBe('5');
    expect(stepJson(s, 'app.vimeo').uri).toBe('/videos/1');

    const get = captureFetch(() => json({ uri: '/videos/123' }));
    const g = await runMedia('app.vimeo', { operation: 'getVideo', token: 'v-token', videoId: '123' }, get.fetchImpl);
    expect(g.status).toBe('success');
    expect(get.calls[0].url).toBe('https://api.vimeo.com/videos/123');
    expect(stepJson(g, 'app.vimeo').uri).toBe('/videos/123');
  });
});

describe('dailymotion', () => {
  it('searches videos, gets a video, and lists channels without auth', async () => {
    const search = captureFetch(() => json({ list: [{ id: 'v1' }] }));
    const s = await runMedia('app.dailymotion', { operation: 'searchVideos', query: 'cats', limit: 5 }, search.fetchImpl);
    expect(s.status).toBe('success');
    const searchUrl = new URL(search.calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.dailymotion.com/videos');
    expect(searchUrl.searchParams.get('search')).toBe('cats');
    expect(searchUrl.searchParams.get('limit')).toBe('5');
    expect(search.calls[0].headers.authorization).toBeUndefined();
    expect(stepJson(s, 'app.dailymotion').id).toBe('v1');

    const get = captureFetch(() => json({ id: 'x8abc' }));
    const g = await runMedia('app.dailymotion', { operation: 'getVideo', videoId: 'x8abc' }, get.fetchImpl);
    expect(g.status).toBe('success');
    expect(get.calls[0].url).toBe('https://api.dailymotion.com/video/x8abc');

    const channels = captureFetch(() => json({ list: [{ id: 'music' }] }));
    const c = await runMedia('app.dailymotion', { operation: 'channels' }, channels.fetchImpl);
    expect(c.status).toBe('success');
    expect(channels.calls[0].url).toBe('https://api.dailymotion.com/channels');
  });
});

describe('giphy', () => {
  it('searches, lists trending, and picks a random GIF with the api_key query', async () => {
    const search = captureFetch(() => json({ data: [{ id: 'g1' }] }));
    const s = await runMedia('app.giphy', { operation: 'search', token: 'g-key', query: 'cats', limit: 5 }, search.fetchImpl);
    expect(s.status).toBe('success');
    const searchUrl = new URL(search.calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.giphy.com/v1/gifs/search');
    expect(searchUrl.searchParams.get('api_key')).toBe('g-key');
    expect(searchUrl.searchParams.get('q')).toBe('cats');
    expect(searchUrl.searchParams.get('limit')).toBe('5');
    expect(stepJson(s, 'app.giphy').id).toBe('g1');

    const trending = captureFetch(() => json({ data: [{ id: 'g2' }] }));
    const t = await runMedia('app.giphy', { operation: 'trending', token: 'g-key', limit: 3 }, trending.fetchImpl);
    expect(t.status).toBe('success');
    expect(new URL(trending.calls[0].url).searchParams.get('limit')).toBe('3');

    const random = captureFetch(() => json({ data: { id: 'r1' } }));
    const r = await runMedia('app.giphy', { operation: 'random', token: 'g-key', tag: 'cat' }, random.fetchImpl);
    expect(r.status).toBe('success');
    expect(new URL(random.calls[0].url).searchParams.get('tag')).toBe('cat');
    expect(stepJson(r, 'app.giphy').id).toBe('r1');
  });
});

describe('unsplash', () => {
  it('searches, gets random, and gets a photo with the Authorization header', async () => {
    const search = captureFetch(() => json({ results: [{ id: 'p1' }] }));
    const s = await runMedia(
      'app.unsplash',
      { operation: 'searchPhotos', token: 'Client-ID u-key', query: 'cats', perPage: 5, page: 2 },
      search.fetchImpl,
    );
    expect(s.status).toBe('success');
    const searchUrl = new URL(search.calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.unsplash.com/search/photos');
    expect(searchUrl.searchParams.get('query')).toBe('cats');
    expect(searchUrl.searchParams.get('per_page')).toBe('5');
    expect(searchUrl.searchParams.get('page')).toBe('2');
    expect(search.calls[0].headers.authorization).toBe('Client-ID u-key');
    expect(stepJson(s, 'app.unsplash').id).toBe('p1');

    const random = captureFetch(() => json({ id: 'r1' }));
    const r = await runMedia('app.unsplash', { operation: 'randomPhoto', token: 'Client-ID u-key', query: 'dogs' }, random.fetchImpl);
    expect(r.status).toBe('success');
    expect(new URL(random.calls[0].url).searchParams.get('query')).toBe('dogs');
    expect(stepJson(r, 'app.unsplash').id).toBe('r1');

    const get = captureFetch(() => json({ id: 'p2' }));
    const g = await runMedia('app.unsplash', { operation: 'getPhoto', token: 'Client-ID u-key', photoId: 'p2' }, get.fetchImpl);
    expect(g.status).toBe('success');
    expect(g.status === 'success' && get.calls[0].url).toBe('https://api.unsplash.com/photos/p2');
  });
});

describe('pexels', () => {
  it('searches, lists curated, and gets a photo with the raw key header', async () => {
    const search = captureFetch(() => json({ photos: [{ id: 1 }] }));
    const s = await runMedia(
      'app.pexels',
      { operation: 'searchPhotos', token: 'pex-key', query: 'cats', perPage: 5, page: 1 },
      search.fetchImpl,
    );
    expect(s.status).toBe('success');
    const searchUrl = new URL(search.calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.pexels.com/v1/search');
    expect(searchUrl.searchParams.get('query')).toBe('cats');
    expect(search.calls[0].headers.authorization).toBe('pex-key');
    expect(stepJson(s, 'app.pexels').id).toBe(1);

    const curated = captureFetch(() => json({ photos: [{ id: 2 }] }));
    const c = await runMedia('app.pexels', { operation: 'curated', token: 'pex-key', perPage: 2, page: 1 }, curated.fetchImpl);
    expect(c.status).toBe('success');
    expect(curated.calls[0].url).toContain('https://api.pexels.com/v1/curated');
    expect(stepJson(c, 'app.pexels').id).toBe(2);

    const get = captureFetch(() => json({ id: 3 }));
    const g = await runMedia('app.pexels', { operation: 'getPhoto', token: 'pex-key', photoId: '3' }, get.fetchImpl);
    expect(g.status).toBe('success');
    expect(get.calls[0].url).toBe('https://api.pexels.com/v1/photos/3');
    expect(get.calls[0].headers.authorization).toBe('pex-key');
  });
});

describe('pixabay', () => {
  it('searches images and videos with the key query parameter', async () => {
    const images = captureFetch(() => json({ hits: [{ id: 1 }] }));
    const i = await runMedia(
      'app.pixabay',
      { operation: 'searchImages', token: 'pix-key', query: 'cats', perPage: 10, page: 1 },
      images.fetchImpl,
    );
    expect(i.status).toBe('success');
    const imageUrl = new URL(images.calls[0].url);
    expect(imageUrl.origin + imageUrl.pathname).toBe('https://pixabay.com/api');
    expect(imageUrl.searchParams.get('key')).toBe('pix-key');
    expect(imageUrl.searchParams.get('q')).toBe('cats');
    expect(imageUrl.searchParams.get('per_page')).toBe('10');
    expect(stepJson(i, 'app.pixabay').id).toBe(1);

    const videos = captureFetch(() => json({ hits: [{ id: 2 }] }));
    const v = await runMedia(
      'app.pixabay',
      { operation: 'searchVideos', token: 'pix-key', query: 'cats', perPage: 5, page: 1 },
      videos.fetchImpl,
    );
    expect(v.status).toBe('success');
    const videoUrl = new URL(videos.calls[0].url);
    expect(videoUrl.origin + videoUrl.pathname).toBe('https://pixabay.com/api/videos/');
    expect(videoUrl.searchParams.get('key')).toBe('pix-key');
    expect(videoUrl.searchParams.get('q')).toBe('cats');
  });
});

describe('picsum', () => {
  it('lists photos and gets photo info without auth', async () => {
    const list = captureFetch(() => json([{ id: '0' }, { id: '1' }]));
    const l = await runMedia('app.picsum', { operation: 'listPhotos', page: 1, limit: 2 }, list.fetchImpl);
    expect(l.status).toBe('success');
    const listUrl = new URL(list.calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://picsum.photos/v2/list');
    expect(listUrl.searchParams.get('page')).toBe('1');
    expect(listUrl.searchParams.get('limit')).toBe('2');
    expect(list.calls[0].headers.authorization).toBeUndefined();

    const info = captureFetch(() => json({ id: '7', author: 'Ada' }));
    const p = await runMedia('app.picsum', { operation: 'getPhotoInfo', photoId: '7' }, info.fetchImpl);
    expect(p.status).toBe('success');
    expect(info.calls[0].url).toBe('https://picsum.photos/id/7/info');
    expect(stepJson(p, 'app.picsum').author).toBe('Ada');
  });
});
