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
    id: 'wf_content',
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
  return step;
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

describe('content integrations', () => {
  it('TMDB searches, gets a movie, and lists weekly trends', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/search/movie')) {
        return jsonResponse({ results: [{ id: 603, title: 'The Matrix' }, { id: 604, title: 'Reloaded' }] });
      }
      if (call.url.includes('/trending/')) return jsonResponse({ results: [{ id: 1, title: 'Trend' }] });
      return jsonResponse({ id: 603, title: 'The Matrix', runtime: 136 });
    });

    const search = await runIntegrationNode('app.tmdb', { operation: 'searchMovie', token: 'tmdb-key', query: 'matrix', page: 2 }, fetchImpl);
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.themoviedb.org/3/search/movie');
    expect(searchUrl.searchParams.get('api_key')).toBe('tmdb-key');
    expect(searchUrl.searchParams.get('query')).toBe('matrix');
    expect(searchUrl.searchParams.get('page')).toBe('2');
    expect(calls[0].method).toBe('GET');
    expect(stepOutput(search, 'app.tmdb').output.main?.map((item) => item.json.title)).toEqual(['The Matrix', 'Reloaded']);

    const movie = await runIntegrationNode('app.tmdb', { operation: 'getMovie', token: 'tmdb-key', movieId: '603' }, fetchImpl);
    expect(movie.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/3/movie/603');
    expect(stepOutput(movie, 'app.tmdb').output.main?.[0].json).toMatchObject({ title: 'The Matrix', _http: { statusCode: 200 } });

    const trend = await runIntegrationNode('app.tmdb', { operation: 'trending', token: 'tmdb-key' }, fetchImpl);
    expect(trend.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/3/trending/all/week');
    expect(stepOutput(trend, 'app.tmdb').output.main?.[0].json.id).toBe(1);
  });

  it('OMDb searches titles and gets a title by IMDb ID', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('s=Inception')) {
        return jsonResponse({ Search: [{ Title: 'Inception', imdbID: 'tt1375666' }, { Title: 'Inception: The Cobol Job', imdbID: 'tt1841221' }], totalResults: '2' });
      }
      return jsonResponse({ Title: 'Guardians of the Galaxy Vol. 2', imdbID: 'tt3896198', Year: '2017' });
    });

    const search = await runIntegrationNode(
      'app.omdb',
      { operation: 'search', token: 'omdb-key', query: 'Inception', type: 'movie', page: 2 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://www.omdbapi.com/');
    expect(searchUrl.searchParams.get('apikey')).toBe('omdb-key');
    expect(searchUrl.searchParams.get('s')).toBe('Inception');
    expect(searchUrl.searchParams.get('type')).toBe('movie');
    expect(searchUrl.searchParams.get('page')).toBe('2');
    expect(stepOutput(search, 'app.omdb').output.main?.map((item) => item.json.imdbID)).toEqual(['tt1375666', 'tt1841221']);

    const byId = await runIntegrationNode('app.omdb', { operation: 'getById', token: 'omdb-key', imdbId: 'tt3896198', plot: 'full' }, fetchImpl);
    expect(byId.status).toBe('success');
    const byIdUrl = new URL(calls[1].url);
    expect(byIdUrl.searchParams.get('i')).toBe('tt3896198');
    expect(byIdUrl.searchParams.get('plot')).toBe('full');
    expect(byIdUrl.searchParams.get('apikey')).toBe('omdb-key');
    expect(stepOutput(byId, 'app.omdb').output.main?.[0].json).toMatchObject({ Title: 'Guardians of the Galaxy Vol. 2', _http: { statusCode: 200 } });
  });

  it('Open Library searches books and reads works and authors', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/search.json')) return jsonResponse({ numFound: 2, docs: [{ key: '/works/OL1W', title: 'The Hobbit' }, { key: '/works/OL2W', title: 'The Lord of the Rings' }] });
      if (call.url.includes('/works/')) return jsonResponse({ title: 'The Hobbit', description: 'A hobbit goes on a journey.' });
      return jsonResponse({ name: 'J. R. R. Tolkien', birth_date: '3 January 1892' });
    });

    const search = await runIntegrationNode('app.open-library', { operation: 'search', query: 'hobbit', limit: 5 }, fetchImpl);
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://openlibrary.org/search.json');
    expect(searchUrl.searchParams.get('q')).toBe('hobbit');
    expect(searchUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(search, 'app.open-library').output.main?.map((item) => item.json.title)).toEqual(['The Hobbit', 'The Lord of the Rings']);

    const work = await runIntegrationNode('app.open-library', { operation: 'getWork', workId: 'OL45804W' }, fetchImpl);
    expect(work.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/works/OL45804W.json');
    expect(stepOutput(work, 'app.open-library').output.main?.[0].json.title).toBe('The Hobbit');

    const author = await runIntegrationNode('app.open-library', { operation: 'getAuthor', authorId: 'OL23919A' }, fetchImpl);
    expect(author.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/authors/OL23919A.json');
    expect(stepOutput(author, 'app.open-library').output.main?.[0].json.name).toBe('J. R. R. Tolkien');
  });

  it('Wikipedia reads summaries, searches articles, and gets page extracts', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/api/rest_v1/')) return jsonResponse({ title: 'Automation', extract: 'Automation is the use of control systems.' });
      if (call.url.includes('list=search')) return jsonResponse({ query: { search: [{ title: 'Automation' }, { title: 'Workflow automation' }] } });
      return jsonResponse({ query: { pages: { '123': { title: 'Automation', extract: 'Automation is the use of control systems.' } } } });
    });

    const summary = await runIntegrationNode('app.wikipedia', { operation: 'summary', language: 'en', title: 'Automation' }, fetchImpl);
    expect(summary.status).toBe('success');
    expect(calls[0].url).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/Automation');
    expect(stepOutput(summary, 'app.wikipedia').output.main?.[0].json.extract).toContain('Automation');

    const search = await runIntegrationNode('app.wikipedia', { operation: 'search', language: 'en', query: 'workflow automation', limit: 5 }, fetchImpl);
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[1].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://en.wikipedia.org/w/api.php');
    expect(searchUrl.searchParams.get('action')).toBe('query');
    expect(searchUrl.searchParams.get('list')).toBe('search');
    expect(searchUrl.searchParams.get('format')).toBe('json');
    expect(searchUrl.searchParams.get('srsearch')).toBe('workflow automation');
    expect(searchUrl.searchParams.get('srlimit')).toBe('5');
    expect(stepOutput(search, 'app.wikipedia').output.main?.map((item) => item.json.title)).toEqual(['Automation', 'Workflow automation']);

    const page = await runIntegrationNode('app.wikipedia', { operation: 'getPage', language: 'es', title: 'Automation' }, fetchImpl);
    expect(page.status).toBe('success');
    const pageUrl = new URL(calls[2].url);
    expect(pageUrl.origin).toBe('https://es.wikipedia.org');
    expect(pageUrl.searchParams.get('prop')).toBe('extracts');
    expect(pageUrl.searchParams.get('explaintext')).toBe('1');
    expect(pageUrl.searchParams.get('titles')).toBe('Automation');
    expect(stepOutput(page, 'app.wikipedia').output.main?.[0].json.query).toMatchObject({ pages: { '123': { title: 'Automation' } } });
  });

  it('Stack Exchange searches questions and lists questions and answers', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ items: [{ question_id: 1, title: 'How to automate?' }, { question_id: 2, title: 'Best workflow tool?' }] }),
    );

    const search = await runIntegrationNode(
      'app.stackexchange',
      { operation: 'searchAdvanced', site: 'stackoverflow', query: 'n8n alternative', tagged: 'javascript', pageSize: 5, order: 'desc', sort: 'relevance' },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.stackexchange.com/2.3/search/advanced');
    expect(searchUrl.searchParams.get('site')).toBe('stackoverflow');
    expect(searchUrl.searchParams.get('q')).toBe('n8n alternative');
    expect(searchUrl.searchParams.get('tagged')).toBe('javascript');
    expect(searchUrl.searchParams.get('pagesize')).toBe('5');
    expect(searchUrl.searchParams.get('sort')).toBe('relevance');
    expect(stepOutput(search, 'app.stackexchange').output.main?.map((item) => item.json.question_id)).toEqual([1, 2]);

    const questions = await runIntegrationNode(
      'app.stackexchange',
      { operation: 'listQuestions', site: 'superuser', pageSize: 3, order: 'asc', sort: 'votes', tagged: '' },
      fetchImpl,
    );
    expect(questions.status).toBe('success');
    const questionsUrl = new URL(calls[1].url);
    expect(questionsUrl.pathname).toBe('/2.3/questions');
    expect(questionsUrl.searchParams.get('site')).toBe('superuser');
    expect(questionsUrl.searchParams.get('pagesize')).toBe('3');
    expect(questionsUrl.searchParams.has('tagged')).toBe(false);
    expect(stepOutput(questions, 'app.stackexchange').output.main?.[0].json.title).toBe('How to automate?');

    const answers = await runIntegrationNode(
      'app.stackexchange',
      { operation: 'listAnswers', site: 'stackoverflow', pageSize: 2, order: 'desc', sort: 'activity' },
      fetchImpl,
    );
    expect(answers.status).toBe('success');
    const answersUrl = new URL(calls[2].url);
    expect(answersUrl.pathname).toBe('/2.3/answers');
    expect(answersUrl.searchParams.get('pagesize')).toBe('2');
    expect(stepOutput(answers, 'app.stackexchange').output.main?.length).toBe(2);
  });

  it('Google Books searches volumes and reads one volume', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/volumes?')) return jsonResponse({ items: [{ id: 'vol1', volumeInfo: { title: 'Automation' } }, { id: 'vol2', volumeInfo: { title: 'More Automation' } }] });
      return jsonResponse({ id: 'zyTCAlFPjgYC', volumeInfo: { title: 'The Google Story' } });
    });

    const search = await runIntegrationNode(
      'app.google-books',
      { operation: 'searchVolumes', token: 'books-key', query: 'automation', maxResults: 5 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://www.googleapis.com/books/v1/volumes');
    expect(searchUrl.searchParams.get('q')).toBe('automation');
    expect(searchUrl.searchParams.get('key')).toBe('books-key');
    expect(searchUrl.searchParams.get('maxResults')).toBe('5');
    expect(stepOutput(search, 'app.google-books').output.main?.map((item) => item.json.id)).toEqual(['vol1', 'vol2']);

    const volume = await runIntegrationNode(
      'app.google-books',
      { operation: 'getVolume', token: 'books-key', volumeId: 'zyTCAlFPjgYC' },
      fetchImpl,
    );
    expect(volume.status).toBe('success');
    const volumeUrl = new URL(calls[1].url);
    expect(volumeUrl.pathname).toBe('/books/v1/volumes/zyTCAlFPjgYC');
    expect(volumeUrl.searchParams.get('key')).toBe('books-key');
    expect(stepOutput(volume, 'app.google-books').output.main?.[0].json).toMatchObject({ id: 'zyTCAlFPjgYC', _http: { statusCode: 200 } });
  });

  it('NewsAPI lists headlines, searches articles, and lists sources with header auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/top-headlines/sources')) return jsonResponse({ status: 'ok', sources: [{ id: 'bbc-news', name: 'BBC News' }, { id: 'cnn', name: 'CNN' }] });
      if (call.url.includes('/everything')) return jsonResponse({ status: 'ok', articles: [{ title: 'AI news' }] });
      return jsonResponse({ status: 'ok', articles: [{ title: 'Top story' }, { title: 'Second story' }] });
    });

    const headlines = await runIntegrationNode(
      'app.newsapi',
      { operation: 'topHeadlines', token: 'news-key', query: '', category: 'technology', country: 'us', pageSize: 5, page: 1 },
      fetchImpl,
    );
    expect(headlines.status).toBe('success');
    const headlinesUrl = new URL(calls[0].url);
    expect(headlinesUrl.origin + headlinesUrl.pathname).toBe('https://newsapi.org/v2/top-headlines');
    expect(headlinesUrl.searchParams.get('category')).toBe('technology');
    expect(headlinesUrl.searchParams.get('country')).toBe('us');
    expect(headlinesUrl.searchParams.get('pageSize')).toBe('5');
    expect(headlinesUrl.searchParams.get('q')).toBeNull();
    expect(calls[0].headers['x-api-key']).toBe('news-key');
    expect(stepOutput(headlines, 'app.newsapi').output.main?.map((item) => item.json.title)).toEqual(['Top story', 'Second story']);

    const everything = await runIntegrationNode(
      'app.newsapi',
      { operation: 'everything', token: 'news-key', query: 'automation', language: 'en', sortBy: 'publishedAt', pageSize: 10, page: 2 },
      fetchImpl,
    );
    expect(everything.status).toBe('success');
    const everythingUrl = new URL(calls[1].url);
    expect(everythingUrl.pathname).toBe('/v2/everything');
    expect(everythingUrl.searchParams.get('q')).toBe('automation');
    expect(everythingUrl.searchParams.get('language')).toBe('en');
    expect(everythingUrl.searchParams.get('sortBy')).toBe('publishedAt');
    expect(everythingUrl.searchParams.get('page')).toBe('2');
    expect(calls[1].headers['x-api-key']).toBe('news-key');
    expect(stepOutput(everything, 'app.newsapi').output.main?.[0].json.title).toBe('AI news');

    const sources = await runIntegrationNode(
      'app.newsapi',
      { operation: 'sources', token: 'news-key', category: 'technology', country: 'us' },
      fetchImpl,
    );
    expect(sources.status).toBe('success');
    const sourcesUrl = new URL(calls[2].url);
    expect(sourcesUrl.pathname).toBe('/v2/top-headlines/sources');
    expect(sourcesUrl.searchParams.get('category')).toBe('technology');
    expect(stepOutput(sources, 'app.newsapi').output.main?.map((item) => item.json.id)).toEqual(['bbc-news', 'cnn']);
  });

  it('OpenWeatherMap reads current weather, forecast, and coordinates', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/forecast')) return jsonResponse({ cod: '200', list: [{ dt: 1, main: { temp: 12 } }] });
      if (call.url.includes('lat=')) return jsonResponse({ name: 'London', main: { temp: 11.2 } });
      return jsonResponse({ name: 'London', main: { temp: 10.5 }, weather: [{ description: 'clear sky' }] });
    });

    const current = await runIntegrationNode(
      'app.openweathermap',
      { operation: 'currentWeather', token: 'owm-key', city: 'London,GB', units: 'metric' },
      fetchImpl,
    );
    expect(current.status).toBe('success');
    const currentUrl = new URL(calls[0].url);
    expect(currentUrl.origin + currentUrl.pathname).toBe('https://api.openweathermap.org/data/2.5/weather');
    expect(currentUrl.searchParams.get('q')).toBe('London,GB');
    expect(currentUrl.searchParams.get('appid')).toBe('owm-key');
    expect(currentUrl.searchParams.get('units')).toBe('metric');
    expect(stepOutput(current, 'app.openweathermap').output.main?.[0].json).toMatchObject({ name: 'London', _http: { statusCode: 200 } });

    const forecast = await runIntegrationNode(
      'app.openweathermap',
      { operation: 'forecast', token: 'owm-key', city: 'Paris', units: 'imperial', count: 4 },
      fetchImpl,
    );
    expect(forecast.status).toBe('success');
    const forecastUrl = new URL(calls[1].url);
    expect(forecastUrl.pathname).toBe('/data/2.5/forecast');
    expect(forecastUrl.searchParams.get('q')).toBe('Paris');
    expect(forecastUrl.searchParams.get('units')).toBe('imperial');
    expect(forecastUrl.searchParams.get('cnt')).toBe('4');
    expect(stepOutput(forecast, 'app.openweathermap').output.main?.[0].json).toMatchObject({ list: [{ main: { temp: 12 } }] });

    const coords = await runIntegrationNode(
      'app.openweathermap',
      { operation: 'currentByCoords', token: 'owm-key', latitude: '51.5074', longitude: '-0.1278', units: 'metric' },
      fetchImpl,
    );
    expect(coords.status).toBe('success');
    const coordsUrl = new URL(calls[2].url);
    expect(coordsUrl.pathname).toBe('/data/2.5/weather');
    expect(coordsUrl.searchParams.get('lat')).toBe('51.5074');
    expect(coordsUrl.searchParams.get('lon')).toBe('-0.1278');
    expect(stepOutput(coords, 'app.openweathermap').output.main?.[0].json).toMatchObject({ main: { temp: 11.2 } });
  });
});
