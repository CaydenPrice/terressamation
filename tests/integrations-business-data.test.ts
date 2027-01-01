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
    id: 'wf_business_data',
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
  const trigger = makeNode('trigger.manual', 'Start', {
    samplePayload: JSON.stringify({
      email: 'ada@example.com',
      company: 'Example Inc',
      website: 'example.com',
      domain: 'example.com',
      topic: 'AI news',
      keywords: 'CTO',
      query: 'Tesla',
      url: 'https://example.com/story',
    }),
  });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl });
}

describe('business data integrations', () => {
  it('OpenCorporates searches companies, reads a company, and lists officers with X-API-TOKEN', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/officers')) {
        return jsonResponse({ results: { officers: [{ name: 'Elon Musk', position: 'CEO' }] } });
      }
      if (call.url.includes('/companies/search')) {
        return jsonResponse({ results: { companies: [{ name: 'Tesla, Inc.', company_number: '00102498' }] } });
      }
      return jsonResponse({ results: { company: { name: 'Tesla, Inc.', jurisdiction_code: 'gb' } } });
    });

    const search = await runIntegrationNode(
      'app.opencorporates',
      { operation: 'searchCompanies', token: 'oc-token', query: 'Tesla', jurisdiction: 'gb', page: 1, perPage: 5 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.opencorporates.com/v0.4/companies/search');
    expect(searchUrl.searchParams.get('q')).toBe('Tesla');
    expect(searchUrl.searchParams.get('jurisdiction_code')).toBe('gb');
    expect(searchUrl.searchParams.get('per_page')).toBe('5');
    expect(calls[0].headers['x-api-token']).toBe('oc-token');
    expect(stepOutput(search, 'app.opencorporates').output.main?.[0].json.name).toBe('Tesla, Inc.');

    const company = await runIntegrationNode(
      'app.opencorporates',
      { operation: 'getCompany', token: 'oc-token', jurisdiction: 'gb', companyNumber: '00102498' },
      fetchImpl,
    );
    expect(company.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v0.4/companies/gb/00102498');
    expect(calls[1].headers['x-api-token']).toBe('oc-token');
    expect(stepOutput(company, 'app.opencorporates').output.main?.[0].json.name).toBe('Tesla, Inc.');

    const officers = await runIntegrationNode(
      'app.opencorporates',
      {
        operation: 'listOfficers',
        token: 'oc-token',
        jurisdiction: 'gb',
        companyNumber: '00102498',
        officerPage: 1,
        officerPerPage: 10,
      },
      fetchImpl,
    );
    expect(officers.status).toBe('success');
    const officersUrl = new URL(calls[2].url);
    expect(officersUrl.pathname).toBe('/v0.4/companies/gb/00102498/officers');
    expect(officersUrl.searchParams.get('per_page')).toBe('10');
    expect(stepOutput(officers, 'app.opencorporates').output.main?.[0].json.name).toBe('Elon Musk');

    const missing = await runIntegrationNode(
      'app.opencorporates',
      { operation: 'searchCompanies', token: '', query: 'Tesla' },
      fetchImpl,
    );
    expect(missing.status).toBe('error');
    expect(missing.error).toContain('OpenCorporates API token');
  });

  it('People Data Labs enriches people and companies and searches people with SQL', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/person/enrich')) {
        return jsonResponse({ data: { full_name: 'Ada Lovelace', job_title: 'Engineer', work_email: 'ada@example.com' } });
      }
      if (call.url.includes('/company/enrich')) {
        return jsonResponse({ data: { name: 'Example Inc', website: 'example.com' } });
      }
      return jsonResponse({ data: [{ full_name: 'Ada Lovelace' }, { full_name: 'Grace Hopper' }], total: 2 });
    });

    const person = await runIntegrationNode(
      'app.people-data-labs',
      {
        operation: 'personEnrich',
        token: 'pdl-key',
        email: 'ada@example.com',
        phone: '',
        profile: '',
        name: '',
        company: 'Example Inc',
      },
      fetchImpl,
    );
    expect(person.status).toBe('success');
    const personUrl = new URL(calls[0].url);
    expect(personUrl.origin + personUrl.pathname).toBe('https://api.peopledatalabs.com/v5/person/enrich');
    expect(personUrl.searchParams.get('email')).toBe('ada@example.com');
    expect(personUrl.searchParams.get('company')).toBe('Example Inc');
    expect(calls[0].headers['x-api-key']).toBe('pdl-key');
    expect(stepOutput(person, 'app.people-data-labs').output.main?.[0].json.full_name).toBe('Ada Lovelace');

    const company = await runIntegrationNode(
      'app.people-data-labs',
      { operation: 'companyEnrich', token: 'pdl-key', website: 'example.com', companyName: '' },
      fetchImpl,
    );
    expect(company.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('website')).toBe('example.com');
    expect(stepOutput(company, 'app.people-data-labs').output.main?.[0].json.name).toBe('Example Inc');

    const search = await runIntegrationNode(
      'app.people-data-labs',
      {
        operation: 'personSearch',
        token: 'pdl-key',
        sql: "SELECT * FROM person WHERE job_title='CTO'",
        size: 5,
      },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(new URL(calls[2].url).pathname).toBe('/v5/person/search');
    expect(calls[2].headers['x-api-key']).toBe('pdl-key');
    expect(calls[2].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({
      sql: "SELECT * FROM person WHERE job_title='CTO'",
      size: 5,
    });
    expect(stepOutput(search, 'app.people-data-labs').output.main?.map((item) => item.json.full_name)).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
    ]);
  });

  it('FullContact enriches a person and a company with bearer auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/person.enrich')) {
        return jsonResponse({ fullName: 'Ada Lovelace', title: 'CTO', organization: 'Example Inc' });
      }
      return jsonResponse({ name: 'Example Inc', domain: 'example.com', employees: 50 });
    });

    const person = await runIntegrationNode(
      'app.fullcontact',
      {
        operation: 'personEnrich',
        token: 'fc-key',
        email: 'ada@example.com',
        phone: '',
        twitter: '',
        fullName: '',
      },
      fetchImpl,
    );
    expect(person.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.fullcontact.com/v3/person.enrich');
    expect(calls[0].headers.authorization).toBe('Bearer fc-key');
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ email: 'ada@example.com' });
    expect(stepOutput(person, 'app.fullcontact').output.main?.[0].json.fullName).toBe('Ada Lovelace');

    const personPhone = await runIntegrationNode(
      'app.fullcontact',
      {
        operation: 'personEnrich',
        token: 'fc-key',
        email: '',
        phone: '+15551234567',
        twitter: '@ada',
        fullName: 'Ada Lovelace',
      },
      fetchImpl,
    );
    expect(personPhone.status).toBe('success');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({
      phone: '+15551234567',
      twitter: '@ada',
      fullName: 'Ada Lovelace',
    });

    const company = await runIntegrationNode(
      'app.fullcontact',
      { operation: 'companyEnrich', token: 'fc-key', domain: 'example.com' },
      fetchImpl,
    );
    expect(company.status).toBe('success');
    expect(calls[2].url).toBe('https://api.fullcontact.com/v3/company.enrich');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ domain: 'example.com' });
    expect(stepOutput(company, 'app.fullcontact').output.main?.[0].json.name).toBe('Example Inc');
  });

  it('GNews searches articles and reads top headlines with X-Api-Key', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ totalArticles: 1, articles: [{ title: 'AI news', url: 'https://example.com/a' }] }),
    );

    const search = await runIntegrationNode(
      'app.gnews',
      {
        operation: 'searchArticles',
        token: 'gn-key',
        q: 'artificial intelligence',
        lang: 'en',
        country: 'us',
        max: 3,
        sortby: 'relevance',
      },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://gnews.io/api/v4/search');
    expect(searchUrl.searchParams.get('q')).toBe('artificial intelligence');
    expect(searchUrl.searchParams.get('lang')).toBe('en');
    expect(searchUrl.searchParams.get('max')).toBe('3');
    expect(searchUrl.searchParams.get('sortby')).toBe('relevance');
    expect(calls[0].headers['x-api-key']).toBe('gn-key');
    expect(stepOutput(search, 'app.gnews').output.main?.[0].json.title).toBe('AI news');

    const top = await runIntegrationNode(
      'app.gnews',
      { operation: 'topHeadlines', token: 'gn-key', category: 'technology', lang: 'en', country: 'us', max: 2 },
      fetchImpl,
    );
    expect(top.status).toBe('success');
    const topUrl = new URL(calls[1].url);
    expect(topUrl.pathname).toBe('/api/v4/top-headlines');
    expect(topUrl.searchParams.get('category')).toBe('technology');
    expect(topUrl.searchParams.get('max')).toBe('2');
    expect(stepOutput(top, 'app.gnews').output.main?.[0].json.title).toBe('AI news');
  });

  it('Mediastack searches news and lists sources with an access_key query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/sources')) {
        return jsonResponse({ data: [{ name: 'BBC News', source_id: 'bbc' }] });
      }
      return jsonResponse({ data: [{ title: 'Heatwave hits Europe', source: 'bbc' }], pagination: { count: 1 } });
    });

    const news = await runIntegrationNode(
      'app.mediastack',
      {
        operation: 'searchNews',
        token: 'ms-key',
        keywords: 'climate policy',
        countries: 'us,gb',
        languages: 'en',
        categories: 'science',
        limit: 5,
        offset: 0,
        sort: 'published_desc',
      },
      fetchImpl,
    );
    expect(news.status).toBe('success');
    const newsUrl = new URL(calls[0].url);
    expect(newsUrl.origin + newsUrl.pathname).toBe('https://api.mediastack.com/v1/news');
    expect(newsUrl.searchParams.get('access_key')).toBe('ms-key');
    expect(newsUrl.searchParams.get('keywords')).toBe('climate policy');
    expect(newsUrl.searchParams.get('countries')).toBe('us,gb');
    expect(newsUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(news, 'app.mediastack').output.main?.[0].json.title).toBe('Heatwave hits Europe');

    const sources = await runIntegrationNode(
      'app.mediastack',
      {
        operation: 'listSources',
        token: 'ms-key',
        sourceSearch: 'bbc',
        countries: '',
        languages: '',
        categories: '',
        limit: 5,
        offset: 0,
      },
      fetchImpl,
    );
    expect(sources.status).toBe('success');
    const sourcesUrl = new URL(calls[1].url);
    expect(sourcesUrl.pathname).toBe('/v1/sources');
    expect(sourcesUrl.searchParams.get('access_key')).toBe('ms-key');
    expect(sourcesUrl.searchParams.get('search')).toBe('bbc');
    expect(stepOutput(sources, 'app.mediastack').output.main?.[0].json.name).toBe('BBC News');
  });

  it('Marketaux returns market news, entity matches, and sources with an api_token query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/entity/search')) {
        return jsonResponse({ data: [{ symbol: 'TSLA', name: 'Tesla' }] });
      }
      if (call.url.includes('/sources')) {
        return jsonResponse({ data: [{ id: '1', name: 'Reuters' }] });
      }
      return jsonResponse({ data: [{ title: 'Tesla earnings beat', symbols: ['TSLA'], sentiment_score: 0.8 }] });
    });

    const news = await runIntegrationNode(
      'app.marketaux',
      {
        operation: 'newsAll',
        token: 'mk-key',
        symbols: 'TSLA,AMZN',
        search: 'earnings',
        language: 'en',
        limit: 5,
        page: 1,
        filterEntities: 'true',
      },
      fetchImpl,
    );
    expect(news.status).toBe('success');
    const newsUrl = new URL(calls[0].url);
    expect(newsUrl.origin + newsUrl.pathname).toBe('https://api.marketaux.com/v1/news/all');
    expect(newsUrl.searchParams.get('api_token')).toBe('mk-key');
    expect(newsUrl.searchParams.get('symbols')).toBe('TSLA,AMZN');
    expect(newsUrl.searchParams.get('search')).toBe('earnings');
    expect(newsUrl.searchParams.get('limit')).toBe('5');
    expect(newsUrl.searchParams.get('filter_entities')).toBe('true');
    expect(stepOutput(news, 'app.marketaux').output.main?.[0].json.title).toBe('Tesla earnings beat');

    const entity = await runIntegrationNode(
      'app.marketaux',
      { operation: 'entitySearch', token: 'mk-key', entitySearch: 'Tesla', limit: 5, page: 1 },
      fetchImpl,
    );
    expect(entity.status).toBe('success');
    const entityUrl = new URL(calls[1].url);
    expect(entityUrl.pathname).toBe('/v1/entity/search');
    expect(entityUrl.searchParams.get('search')).toBe('Tesla');
    expect(entityUrl.searchParams.get('api_token')).toBe('mk-key');
    expect(stepOutput(entity, 'app.marketaux').output.main?.[0].json.symbol).toBe('TSLA');

    const sources = await runIntegrationNode(
      'app.marketaux',
      { operation: 'listSources', token: 'mk-key' },
      fetchImpl,
    );
    expect(sources.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v1/sources');
    expect(new URL(calls[2].url).searchParams.get('api_token')).toBe('mk-key');
    expect(stepOutput(sources, 'app.marketaux').output.main?.[0].json.name).toBe('Reuters');
  });

  it('Diffbot extracts articles, products, and analyzed pages into one item per object', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/product')) {
        return jsonResponse({ objects: [{ title: 'Running Shoes', offerPrice: '$99' }] });
      }
      if (call.url.includes('/analyze')) {
        return jsonResponse({ objects: [{ type: 'article', title: 'Analyzed page' }] });
      }
      return jsonResponse({ objects: [{ title: 'Big Story', text: 'Clean article text' }] });
    });

    const article = await runIntegrationNode(
      'app.diffbot',
      { operation: 'extractArticle', token: 'db-token', url: 'https://example.com/story' },
      fetchImpl,
    );
    expect(article.status).toBe('success');
    const articleUrl = new URL(calls[0].url);
    expect(articleUrl.origin + articleUrl.pathname).toBe('https://api.diffbot.com/v3/article');
    expect(articleUrl.searchParams.get('token')).toBe('db-token');
    expect(articleUrl.searchParams.get('url')).toBe('https://example.com/story');
    expect(stepOutput(article, 'app.diffbot').output.main?.[0].json.title).toBe('Big Story');

    const product = await runIntegrationNode(
      'app.diffbot',
      { operation: 'extractProduct', token: 'db-token', url: 'https://example.com/product' },
      fetchImpl,
    );
    expect(product.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v3/product');
    expect(stepOutput(product, 'app.diffbot').output.main?.[0].json.offerPrice).toBe('$99');

    const page = await runIntegrationNode(
      'app.diffbot',
      { operation: 'analyzePage', token: 'db-token', url: 'https://example.com/page' },
      fetchImpl,
    );
    expect(page.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v3/analyze');
    expect(stepOutput(page, 'app.diffbot').output.main?.[0].json.title).toBe('Analyzed page');
  });

  it('Apollo searches people and companies and enriches a company by domain with x-api-key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/mixed_people/api_search')) {
        return jsonResponse({ people: [{ name: 'Ada Lovelace', title: 'CTO' }], pagination: { page: 1 } });
      }
      if (call.url.includes('/mixed_companies/search')) {
        return jsonResponse({ accounts: [{ name: 'Stripe', domain: 'stripe.com' }], pagination: { page: 1 } });
      }
      return jsonResponse({ organization: { name: 'Stripe', primary_domain: 'stripe.com' } });
    });

    const people = await runIntegrationNode(
      'app.apollo',
      { operation: 'peopleSearch', token: 'ap-key', keywords: 'engineer', titles: '["CTO","VP Engineering"]', page: 1, perPage: 5 },
      fetchImpl,
    );
    expect(people.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.apollo.io/api/v1/mixed_people/api_search');
    expect(calls[0].headers['x-api-key']).toBe('ap-key');
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      q_keywords: 'engineer',
      person_titles: ['CTO', 'VP Engineering'],
      page: 1,
      per_page: 5,
    });
    expect(stepOutput(people, 'app.apollo').output.main?.[0].json.name).toBe('Ada Lovelace');

    const companies = await runIntegrationNode(
      'app.apollo',
      { operation: 'companySearch', token: 'ap-key', company: 'Stripe', page: 1, perPage: 5 },
      fetchImpl,
    );
    expect(companies.status).toBe('success');
    expect(calls[1].url).toBe('https://api.apollo.io/api/v1/mixed_companies/search');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({
      q_organization_name: 'Stripe',
      page: 1,
      per_page: 5,
    });
    expect(stepOutput(companies, 'app.apollo').output.main?.[0].json.name).toBe('Stripe');

    const enrich = await runIntegrationNode(
      'app.apollo',
      { operation: 'companyEnrich', token: 'ap-key', domain: 'stripe.com' },
      fetchImpl,
    );
    expect(enrich.status).toBe('success');
    const enrichUrl = new URL(calls[2].url);
    expect(enrichUrl.origin + enrichUrl.pathname).toBe('https://api.apollo.io/api/v1/organizations/enrich');
    expect(enrichUrl.searchParams.get('domain')).toBe('stripe.com');
    expect(calls[2].headers['x-api-key']).toBe('ap-key');
    expect(stepOutput(enrich, 'app.apollo').output.main?.[0].json.name).toBe('Stripe');
  });
});
