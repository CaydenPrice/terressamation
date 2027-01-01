import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { AI_SEARCH_INTEGRATIONS } from '../shared/integrations/ai-search';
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
    id: 'wf_ai_search',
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
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ query: 'ai automation' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { query: 'ai automation' } });
}

describe('AI search and research integrations', () => {
  it('ships every ai-search integration as a catalog node', () => {
    expect(AI_SEARCH_INTEGRATIONS.map((def) => def.id)).toEqual([
      'exa',
      'serper',
      'serpapi',
      'brave-search',
      'firecrawl',
      'apify',
      'assemblyai',
      'voyage-ai',
    ]);
    for (const def of AI_SEARCH_INTEGRATIONS) {
      expect(getNodeType(`app.${def.id}`), def.id).toBeDefined();
    }
  });

  it('Exa searches, reads contents, and gets an answer', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/contents')) return jsonResponse({ results: [{ url: 'https://example.com', text: 'Page text' }] });
      if (call.url.endsWith('/answer')) return jsonResponse({ answer: 'It is a workflow tool.', citations: [{ url: 'https://example.com' }] });
      return jsonResponse({ results: [{ title: 'Exa result', url: 'https://example.com/a', score: 0.9 }] });
    });

    const search = await runIntegrationNode(
      'app.exa',
      { operation: 'search', token: 'exa-key', query: 'workflow tools', numResults: 3 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.exa.ai/search');
    expect(calls[0].headers.authorization).toBe('Bearer exa-key');
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ query: 'workflow tools', numResults: 3 });
    expect(stepOutput(search, 'app.exa').output.main?.[0].json.title).toBe('Exa result');

    const contents = await runIntegrationNode(
      'app.exa',
      { operation: 'contents', token: 'exa-key', urls: '["https://example.com","https://example.org"]' },
      fetchImpl,
    );
    expect(contents.status).toBe('success');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ urls: ['https://example.com', 'https://example.org'] });
    expect(stepOutput(contents, 'app.exa').output.main?.[0].json.text).toBe('Page text');

    const answer = await runIntegrationNode(
      'app.exa',
      { operation: 'answer', token: 'exa-key', answerQuery: 'What is Terressamation?' },
      fetchImpl,
    );
    expect(answer.status).toBe('success');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ query: 'What is Terressamation?' });
    expect(stepOutput(answer, 'app.exa').output.main?.[0].json.answer).toBe('It is a workflow tool.');
  });

  it('Serper runs Google web, news, and image searches', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/news')) return jsonResponse({ news: [{ title: 'News item', link: 'https://news.example.com' }] });
      if (call.url.endsWith('/images')) return jsonResponse({ images: [{ title: 'Image item', imageUrl: 'https://img.example.com/a.png' }] });
      return jsonResponse({ organic: [{ title: 'Web item', link: 'https://example.com' }] });
    });

    const web = await runIntegrationNode(
      'app.serper',
      { operation: 'search', token: 'serper-key', query: 'ai workflows', gl: 'us', hl: 'en', num: 5 },
      fetchImpl,
    );
    expect(web.status).toBe('success');
    expect(calls[0].url).toBe('https://google.serper.dev/search');
    expect(calls[0].headers['x-api-key']).toBe('serper-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ q: 'ai workflows', gl: 'us', hl: 'en', num: 5 });
    expect(stepOutput(web, 'app.serper').output.main?.[0].json.title).toBe('Web item');

    const news = await runIntegrationNode(
      'app.serper',
      { operation: 'news', token: 'serper-key', query: 'automation news' },
      fetchImpl,
    );
    expect(news.status).toBe('success');
    expect(calls[1].url).toBe('https://google.serper.dev/news');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ q: 'automation news', gl: 'us', hl: 'en' });
    expect(stepOutput(news, 'app.serper').output.main?.[0].json.title).toBe('News item');

    const images = await runIntegrationNode(
      'app.serper',
      { operation: 'images', token: 'serper-key', query: 'robot' },
      fetchImpl,
    );
    expect(images.status).toBe('success');
    expect(calls[2].url).toBe('https://google.serper.dev/images');
    expect(stepOutput(images, 'app.serper').output.main?.[0].json.imageUrl).toBe('https://img.example.com/a.png');
  });

  it('SerpApi runs Google and Google News searches with the key in the query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('engine=google_news')) return jsonResponse({ news_results: [{ title: 'News result', link: 'https://news.example.com' }] });
      return jsonResponse({ organic_results: [{ title: 'Organic result', link: 'https://example.com', position: 1 }] });
    });

    const search = await runIntegrationNode(
      'app.serpapi',
      { operation: 'googleSearch', token: 'serp-key', query: 'workflow studio', location: 'Austin, Texas', num: 4, gl: 'us', hl: 'en' },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://serpapi.com/search.json');
    expect(url.searchParams.get('engine')).toBe('google');
    expect(url.searchParams.get('q')).toBe('workflow studio');
    expect(url.searchParams.get('api_key')).toBe('serp-key');
    expect(url.searchParams.get('location')).toBe('Austin, Texas');
    expect(url.searchParams.get('num')).toBe('4');
    expect(url.searchParams.get('gl')).toBe('us');
    expect(url.searchParams.get('hl')).toBe('en');
    expect(stepOutput(search, 'app.serpapi').output.main?.[0].json.title).toBe('Organic result');

    const news = await runIntegrationNode(
      'app.serpapi',
      { operation: 'googleNews', token: 'serp-key', query: 'AI news', gl: 'us', hl: 'en' },
      fetchImpl,
    );
    expect(news.status).toBe('success');
    const newsUrl = new URL(calls[1].url);
    expect(newsUrl.searchParams.get('engine')).toBe('google_news');
    expect(newsUrl.searchParams.get('q')).toBe('AI news');
    expect(stepOutput(news, 'app.serpapi').output.main?.[0].json.title).toBe('News result');
  });

  it('Brave Search uses web, news, and image endpoints with its subscription header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/news/search')) return jsonResponse({ type: 'news', results: [{ title: 'Brave news' }] });
      if (call.url.includes('/images/search')) return jsonResponse({ type: 'images', results: [{ title: 'Brave image' }] });
      return jsonResponse({ type: 'search', web: { results: [{ title: 'Brave web' }] } });
    });

    const web = await runIntegrationNode(
      'app.brave-search',
      { operation: 'webSearch', token: 'brave-key', query: 'open source automation', count: 4, country: 'US', searchLang: 'en' },
      fetchImpl,
    );
    expect(web.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.search.brave.com/res/v1/web/search');
    expect(url.searchParams.get('q')).toBe('open source automation');
    expect(url.searchParams.get('count')).toBe('4');
    expect(url.searchParams.get('country')).toBe('US');
    expect(url.searchParams.get('search_lang')).toBe('en');
    expect(calls[0].headers['x-subscription-token']).toBe('brave-key');
    expect(stepOutput(web, 'app.brave-search').output.main?.[0].json.title).toBe('Brave web');

    const news = await runIntegrationNode(
      'app.brave-search',
      { operation: 'newsSearch', token: 'brave-key', query: 'tech news' },
      fetchImpl,
    );
    expect(news.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/res/v1/news/search');
    expect(stepOutput(news, 'app.brave-search').output.main?.[0].json.title).toBe('Brave news');

    const images = await runIntegrationNode(
      'app.brave-search',
      { operation: 'imageSearch', token: 'brave-key', query: 'mountains' },
      fetchImpl,
    );
    expect(images.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/res/v1/images/search');
    expect(stepOutput(images, 'app.brave-search').output.main?.[0].json.title).toBe('Brave image');
  });

  it('Firecrawl v2 scrapes, searches, starts crawls, and checks crawl status', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/scrape')) return jsonResponse({ success: true, data: { markdown: '# Hello', url: 'https://example.com' } });
      if (call.url.endsWith('/search')) return jsonResponse({ success: true, data: [{ url: 'https://example.com', title: 'Example' }] });
      if (call.method === 'GET') return jsonResponse({ status: 'completed', data: [{ markdown: 'Crawled page' }] });
      return jsonResponse({ success: true, id: 'crawl-1', url: 'https://docs.example.com' });
    });

    const scrape = await runIntegrationNode(
      'app.firecrawl',
      { operation: 'scrape', token: 'fc-key', url: 'https://example.com', formats: '["markdown"]' },
      fetchImpl,
    );
    expect(scrape.status).toBe('success');
    expect(calls[0].url).toBe('https://api.firecrawl.dev/v2/scrape');
    expect(calls[0].headers.authorization).toBe('Bearer fc-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ url: 'https://example.com', formats: ['markdown'] });
    expect(stepOutput(scrape, 'app.firecrawl').output.main?.[0].json.markdown).toBe('# Hello');

    const search = await runIntegrationNode(
      'app.firecrawl',
      { operation: 'search', token: 'fc-key', query: 'automation', limit: 2 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    expect(calls[1].url).toBe('https://api.firecrawl.dev/v2/search');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ query: 'automation', limit: 2 });
    expect(stepOutput(search, 'app.firecrawl').output.main?.[0].json.title).toBe('Example');

    const crawl = await runIntegrationNode(
      'app.firecrawl',
      { operation: 'crawl', token: 'fc-key', crawlUrl: 'https://docs.example.com', crawlLimit: 5 },
      fetchImpl,
    );
    expect(crawl.status).toBe('success');
    expect(calls[2].url).toBe('https://api.firecrawl.dev/v2/crawl');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ url: 'https://docs.example.com', limit: 5 });
    expect(stepOutput(crawl, 'app.firecrawl').output.main?.[0].json.id).toBe('crawl-1');

    const status = await runIntegrationNode(
      'app.firecrawl',
      { operation: 'crawlStatus', token: 'fc-key', crawlId: 'crawl-1' },
      fetchImpl,
    );
    expect(status.status).toBe('success');
    expect(calls[3].method).toBe('GET');
    expect(calls[3].url).toBe('https://api.firecrawl.dev/v2/crawl/crawl-1');
    expect(stepOutput(status, 'app.firecrawl').output.main?.[0].json.markdown).toBe('Crawled page');
  });

  it('Apify lists Actors, runs one, checks the run, and reads dataset items', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/acts?')) return jsonResponse({ data: { items: [{ id: 'actor-1', name: 'Web Scraper' }] } });
      if (call.url.includes('/actor-runs/')) return jsonResponse({ data: { id: 'run-1', status: 'SUCCEEDED' } });
      if (call.url.includes('/datasets/')) return jsonResponse([{ url: 'https://a.example' }, { url: 'https://b.example' }]);
      return jsonResponse({ data: { id: 'run-1', status: 'RUNNING', defaultDatasetId: 'ds-1' } });
    });

    const actors = await runIntegrationNode(
      'app.apify',
      { operation: 'listActors', token: 'apify-key', limit: 5, search: 'web' },
      fetchImpl,
    );
    expect(actors.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.apify.com/v2/acts');
    expect(listUrl.searchParams.get('limit')).toBe('5');
    expect(listUrl.searchParams.get('search')).toBe('web');
    expect(calls[0].headers.authorization).toBe('Bearer apify-key');
    expect(stepOutput(actors, 'app.apify').output.main?.[0].json.name).toBe('Web Scraper');

    const run = await runIntegrationNode(
      'app.apify',
      { operation: 'runActor', token: 'apify-key', actorId: 'apify~web-scraper', input: '{"startUrls":[{"url":"https://example.com"}]}' },
      fetchImpl,
    );
    expect(run.status).toBe('success');
    expect(calls[1].method).toBe('POST');
    expect(calls[1].url).toBe('https://api.apify.com/v2/acts/apify~web-scraper/runs');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({ startUrls: [{ url: 'https://example.com' }] });
    expect(stepOutput(run, 'app.apify').output.main?.[0].json.defaultDatasetId).toBe('ds-1');

    const status = await runIntegrationNode(
      'app.apify',
      { operation: 'getRun', token: 'apify-key', runId: 'run-1' },
      fetchImpl,
    );
    expect(status.status).toBe('success');
    expect(calls[2].url).toBe('https://api.apify.com/v2/actor-runs/run-1');
    expect(stepOutput(status, 'app.apify').output.main?.[0].json.status).toBe('SUCCEEDED');

    const items = await runIntegrationNode(
      'app.apify',
      { operation: 'datasetItems', token: 'apify-key', datasetId: 'ds-1', limit: 2, offset: 0 },
      fetchImpl,
    );
    expect(items.status).toBe('success');
    const itemsUrl = new URL(calls[3].url);
    expect(itemsUrl.pathname).toBe('/v2/datasets/ds-1/items');
    expect(itemsUrl.searchParams.get('limit')).toBe('2');
    expect(itemsUrl.searchParams.get('offset')).toBe('0');
    expect(stepOutput(items, 'app.apify').output.main?.map((item) => item.json.url)).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
  });

  it('AssemblyAI transcribes, reads, and lists transcripts with the raw key header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ id: 'tr-1', status: 'queued' });
      if (call.url.endsWith('/transcript/tr-1')) return jsonResponse({ id: 'tr-1', status: 'completed', text: 'Hello world' });
      return jsonResponse({ transcripts: [{ id: 'tr-1', text: 'Hello world' }] });
    });

    const create = await runIntegrationNode(
      'app.assemblyai',
      { operation: 'createTranscript', token: 'aa-key', audioUrl: 'https://example.com/audio.mp3', languageCode: '' },
      fetchImpl,
    );
    expect(create.status).toBe('success');
    expect(calls[0].url).toBe('https://api.assemblyai.com/v2/transcript');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.authorization).toBe('aa-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ audio_url: 'https://example.com/audio.mp3' });
    expect(stepOutput(create, 'app.assemblyai').output.main?.[0].json.id).toBe('tr-1');

    const get = await runIntegrationNode(
      'app.assemblyai',
      { operation: 'getTranscript', token: 'aa-key', transcriptId: 'tr-1' },
      fetchImpl,
    );
    expect(get.status).toBe('success');
    expect(calls[1].url).toBe('https://api.assemblyai.com/v2/transcript/tr-1');
    expect(stepOutput(get, 'app.assemblyai').output.main?.[0].json.text).toBe('Hello world');

    const list = await runIntegrationNode(
      'app.assemblyai',
      { operation: 'listTranscripts', token: 'aa-key', limit: 10, status: 'completed' },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[2].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.assemblyai.com/v2/transcript');
    expect(listUrl.searchParams.get('limit')).toBe('10');
    expect(listUrl.searchParams.get('status')).toBe('completed');
    expect(stepOutput(list, 'app.assemblyai').output.main?.[0].json.text).toBe('Hello world');
  });

  it('Voyage AI creates embeddings and reranks documents', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/rerank')) return jsonResponse({ data: [{ index: 1, relevance_score: 0.92 }] });
      return jsonResponse({ data: [{ embedding: [0.1, 0.2], index: 0 }] });
    });

    const embed = await runIntegrationNode(
      'app.voyage-ai',
      { operation: 'embeddings', token: 'pa-key', input: 'Workflow automation', model: 'voyage-4-large' },
      fetchImpl,
    );
    expect(embed.status).toBe('success');
    expect(calls[0].url).toBe('https://api.voyageai.com/v1/embeddings');
    expect(calls[0].headers.authorization).toBe('Bearer pa-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ input: 'Workflow automation', model: 'voyage-4-large' });
    expect(stepOutput(embed, 'app.voyage-ai').output.main?.[0].json.embedding).toEqual([0.1, 0.2]);

    const rerank = await runIntegrationNode(
      'app.voyage-ai',
      {
        operation: 'rerank',
        token: 'pa-key',
        query: 'automation',
        documents: '["Cooking recipes","Workflow automation guide"]',
        rerankModel: 'rerank-2',
      },
      fetchImpl,
    );
    expect(rerank.status).toBe('success');
    expect(calls[1].url).toBe('https://api.voyageai.com/v1/rerank');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({
      query: 'automation',
      documents: ['Cooking recipes', 'Workflow automation guide'],
      model: 'rerank-2',
    });
    expect(stepOutput(rerank, 'app.voyage-ai').output.main?.[0].json.relevance_score).toBe(0.92);
  });
});
