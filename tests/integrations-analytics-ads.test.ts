import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { ANALYTICS_ADS_INTEGRATIONS } from '../shared/integrations/analytics-ads';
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
    id: 'wf_analytics_ads',
    name: 'Analytics integration test',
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

async function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow([trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, type: string) {
  const step = execution.steps.find((entry) => entry.nodeType === type);
  if (!step) throw new Error(`Missing step for ${type}`);
  return step as typeof step & { output: { main?: { json: Record<string, any> }[] } };
}

describe('analytics and ads integrations catalog', () => {
  it('ships 8 integrations with operation pickers and valid defaults', () => {
    expect(ANALYTICS_ADS_INTEGRATIONS).toHaveLength(8);
    expect(new Set(ANALYTICS_ADS_INTEGRATIONS.map((entry) => entry.id)).size).toBe(8);
    for (const integration of ANALYTICS_ADS_INTEGRATIONS) {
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

describe('analytics and ads integrations', () => {
  it('Plausible: reads totals, time series, and current visitors with a bearer token', async () => {
    const aggregate = captureFetch(() =>
      jsonResponse({ results: { visitors: { value: 120 }, pageviews: { value: 300 } } }),
    );
    const totals = await runIntegrationNode(
      'app.plausible',
      { operation: 'aggregate', token: 'plausible-key', siteId: 'example.com', period: '7d', metrics: 'visitors,pageviews' },
      aggregate.fetchImpl,
    );
    expect(totals.status).toBe('success');
    const totalsUrl = new URL(aggregate.calls[0].url);
    expect(totalsUrl.origin + totalsUrl.pathname).toBe('https://plausible.io/api/v1/stats/aggregate');
    expect(totalsUrl.searchParams.get('site_id')).toBe('example.com');
    expect(totalsUrl.searchParams.get('period')).toBe('7d');
    expect(totalsUrl.searchParams.get('metrics')).toBe('visitors,pageviews');
    expect(totalsUrl.searchParams.has('date')).toBe(false);
    expect(aggregate.calls[0].headers.authorization).toBe('Bearer plausible-key');
    expect(stepOutput(totals, 'app.plausible').output.main?.[0].json.results.visitors.value).toBe(120);

    const series = captureFetch(() => jsonResponse({ results: [{ date: '2027-01-01', visitors: 12 }] }));
    const timeseries = await runIntegrationNode(
      'app.plausible',
      { operation: 'timeseries', token: 'plausible-key', siteId: 'example.com', period: '30d', metrics: 'visitors', interval: 'day' },
      series.fetchImpl,
    );
    expect(timeseries.status).toBe('success');
    const seriesUrl = new URL(series.calls[0].url);
    expect(seriesUrl.pathname).toBe('/api/v1/stats/timeseries');
    expect(seriesUrl.searchParams.get('interval')).toBe('day');
    expect(stepOutput(timeseries, 'app.plausible').output.main?.[0].json.results[0].visitors).toBe(12);

    const realtime = captureFetch(() => jsonResponse(14));
    const live = await runIntegrationNode(
      'app.plausible',
      { operation: 'realtime', token: 'plausible-key', siteId: 'example.com' },
      realtime.fetchImpl,
    );
    expect(live.status).toBe('success');
    const liveUrl = new URL(realtime.calls[0].url);
    expect(liveUrl.pathname).toBe('/api/v1/stats/realtime/visitors');
    expect(liveUrl.searchParams.get('site_id')).toBe('example.com');
    expect(stepOutput(live, 'app.plausible').output.main?.[0].json.value).toBe(14);
  });

  it('Fathom: runs aggregations, current visitor counts, and site listings', async () => {
    const report = captureFetch(() =>
      jsonResponse([
        { pathname: '/', pageviews: '300' },
        { pathname: '/pricing', pageviews: '120' },
      ]),
    );
    const aggregation = await runIntegrationNode(
      'app.fathom',
      {
        operation: 'aggregations',
        token: 'fathom-key',
        entity: 'pageview',
        siteId: 'CDBUGS',
        aggregates: 'pageviews',
        dateGrouping: 'day',
        fieldGrouping: 'pathname',
        sortBy: 'pageviews:desc',
        limit: 10,
      },
      report.fetchImpl,
    );
    expect(aggregation.status).toBe('success');
    const reportUrl = new URL(report.calls[0].url);
    expect(reportUrl.origin + reportUrl.pathname).toBe('https://api.usefathom.com/v1/aggregations');
    expect(reportUrl.searchParams.get('entity')).toBe('pageview');
    expect(reportUrl.searchParams.get('entity_id')).toBe('CDBUGS');
    expect(reportUrl.searchParams.get('aggregates')).toBe('pageviews');
    expect(reportUrl.searchParams.get('date_grouping')).toBe('day');
    expect(reportUrl.searchParams.get('field_grouping')).toBe('pathname');
    expect(reportUrl.searchParams.get('sort_by')).toBe('pageviews:desc');
    expect(reportUrl.searchParams.get('limit')).toBe('10');
    expect(reportUrl.searchParams.has('date_from')).toBe(false);
    expect(report.calls[0].headers.authorization).toBe('Bearer fathom-key');
    const rows = stepOutput(aggregation, 'app.fathom').output.main ?? [];
    expect(rows.map((item) => item.json.pathname)).toEqual(['/', '/pricing']);

    const visitors = captureFetch(() => jsonResponse({ total: 14, content: [] }));
    const live = await runIntegrationNode(
      'app.fathom',
      { operation: 'currentVisitors', token: 'fathom-key', siteId: 'CDBUGS', detailed: 'true' },
      visitors.fetchImpl,
    );
    expect(live.status).toBe('success');
    const liveUrl = new URL(visitors.calls[0].url);
    expect(liveUrl.pathname).toBe('/v1/current_visitors');
    expect(liveUrl.searchParams.get('site_id')).toBe('CDBUGS');
    expect(liveUrl.searchParams.get('detailed')).toBe('true');
    expect(stepOutput(live, 'app.fathom').output.main?.[0].json.total).toBe(14);

    const sites = captureFetch(() => jsonResponse([{ id: 'CDBUGS', name: 'Example' }]));
    const list = await runIntegrationNode(
      'app.fathom',
      { operation: 'listSites', token: 'fathom-key', limit: 25 },
      sites.fetchImpl,
    );
    expect(list.status).toBe('success');
    expect(new URL(sites.calls[0].url).searchParams.get('limit')).toBe('25');
    expect(stepOutput(list, 'app.fathom').output.main?.[0].json.id).toBe('CDBUGS');
  });

  it('Matomo: calls the Reporting API for sites, visit totals, and page titles', async () => {
    const sites = captureFetch(() => jsonResponse([{ idsite: 1, name: 'Main site' }]));
    const siteList = await runIntegrationNode(
      'app.matomo',
      { operation: 'sites', matomoUrl: 'https://matomo.example.test', token: 'matomo-token' },
      sites.fetchImpl,
    );
    expect(siteList.status).toBe('success');
    const sitesUrl = new URL(sites.calls[0].url);
    expect(sitesUrl.origin + sitesUrl.pathname).toBe('https://matomo.example.test/index.php');
    expect(sitesUrl.searchParams.get('module')).toBe('API');
    expect(sitesUrl.searchParams.get('format')).toBe('JSON');
    expect(sitesUrl.searchParams.get('method')).toBe('SitesManager.getAllSites');
    expect(sitesUrl.searchParams.get('token_auth')).toBe('matomo-token');
    expect(stepOutput(siteList, 'app.matomo').output.main?.[0].json.name).toBe('Main site');

    const visits = captureFetch(() => jsonResponse({ nb_visits: 42, nb_unique_visitors: 30 }));
    const summary = await runIntegrationNode(
      'app.matomo',
      {
        operation: 'visitsSummary',
        matomoUrl: 'https://matomo.example.test',
        token: 'matomo-token',
        siteId: '1',
        period: 'week',
        date: 'yesterday',
      },
      visits.fetchImpl,
    );
    expect(summary.status).toBe('success');
    const visitsUrl = new URL(visits.calls[0].url);
    expect(visitsUrl.searchParams.get('method')).toBe('VisitsSummary.get');
    expect(visitsUrl.searchParams.get('idSite')).toBe('1');
    expect(visitsUrl.searchParams.get('period')).toBe('week');
    expect(visitsUrl.searchParams.get('date')).toBe('yesterday');
    expect(stepOutput(summary, 'app.matomo').output.main?.[0].json.nb_visits).toBe(42);

    const pages = captureFetch(() => jsonResponse([{ label: 'Home', nb_visits: 20 }]));
    const titles = await runIntegrationNode(
      'app.matomo',
      {
        operation: 'pageTitles',
        matomoUrl: 'https://matomo.example.test',
        token: 'matomo-token',
        siteId: '1',
        period: 'day',
        date: 'today',
        limit: 5,
      },
      pages.fetchImpl,
    );
    expect(titles.status).toBe('success');
    const pagesUrl = new URL(pages.calls[0].url);
    expect(pagesUrl.searchParams.get('method')).toBe('Actions.getPageTitles');
    expect(pagesUrl.searchParams.get('filter_limit')).toBe('5');
    expect(stepOutput(titles, 'app.matomo').output.main?.[0].json.label).toBe('Home');

    const missingUrl = captureFetch(() => jsonResponse([]));
    const failed = await runIntegrationNode('app.matomo', { operation: 'sites', token: 'matomo-token' }, missingUrl.fetchImpl);
    expect(failed.status).toBe('error');
    expect(failed.error).toMatch(/Matomo URL/);
  });

  it('PostHog: lists projects, insights, dashboards, and runs a HogQL query', async () => {
    const projects = captureFetch(() =>
      jsonResponse({ count: 1, results: [{ id: 12345, name: 'Default project' }] }),
    );
    const projectList = await runIntegrationNode(
      'app.posthog',
      { operation: 'listProjects', token: 'phx_test', limit: 10, offset: 0 },
      projects.fetchImpl,
    );
    expect(projectList.status).toBe('success');
    const projectsUrl = new URL(projects.calls[0].url);
    expect(projectsUrl.origin + projectsUrl.pathname).toBe('https://us.posthog.com/api/projects/');
    expect(projectsUrl.searchParams.get('limit')).toBe('10');
    expect(projects.calls[0].headers.authorization).toBe('Bearer phx_test');
    expect(stepOutput(projectList, 'app.posthog').output.main?.[0].json.name).toBe('Default project');

    const insights = captureFetch(() => jsonResponse({ count: 1, results: [{ id: 7, name: 'Signups' }] }));
    const insightList = await runIntegrationNode(
      'app.posthog',
      { operation: 'listInsights', apiBase: 'https://eu.posthog.com/api', token: 'phx_test', projectId: 12345, limit: 5, offset: 0 },
      insights.fetchImpl,
    );
    expect(insightList.status).toBe('success');
    const insightsUrl = new URL(insights.calls[0].url);
    expect(insightsUrl.origin + insightsUrl.pathname).toBe('https://eu.posthog.com/api/projects/12345/insights/');
    expect(insightsUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(insightList, 'app.posthog').output.main?.[0].json.name).toBe('Signups');

    const dashboards = captureFetch(() => jsonResponse({ count: 1, results: [{ id: 3, name: 'Growth' }] }));
    const dashboardList = await runIntegrationNode(
      'app.posthog',
      { operation: 'listDashboards', token: 'phx_test', projectId: 12345, limit: 25 },
      dashboards.fetchImpl,
    );
    expect(dashboardList.status).toBe('success');
    const dashboardsUrl = new URL(dashboards.calls[0].url);
    expect(dashboardsUrl.pathname).toBe('/api/projects/12345/dashboards/');
    expect(dashboardsUrl.searchParams.get('limit')).toBe('25');

    const query = captureFetch(() => jsonResponse({ columns: ['event', 'events'], results: [['signup', 5]] }));
    const run = await runIntegrationNode(
      'app.posthog',
      { operation: 'runQuery', token: 'phx_test', projectId: 12345, sql: 'select event, count() from events group by event' },
      query.fetchImpl,
    );
    expect(run.status).toBe('success');
    expect(query.calls[0].method).toBe('POST');
    expect(new URL(query.calls[0].url).pathname).toBe('/api/projects/12345/query/');
    expect(query.calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(query.calls[0].body ?? '{}')).toEqual({
      query: { kind: 'HogQLQuery', query: 'select event, count() from events group by event' },
    });
    expect(stepOutput(run, 'app.posthog').output.main?.[0].json.results[0][1]).toBe(5);
  });

  it('Amplitude: reads event segment counts and event names with basic auth', async () => {
    const seg = captureFetch(() => jsonResponse({ data: { series: [[1, 2, 3]], xValues: ['2026-12-31'] } }));
    const run = await runIntegrationNode(
      'app.amplitude',
      {
        operation: 'segmentation',
        username: 'amp-api-key',
        password: 'amp-secret',
        event: '{"event_type":"Sign Up"}',
        start: '20260101',
        end: '20260107',
        metric: 'uniques',
        interval: '7',
      },
      seg.fetchImpl,
    );
    expect(run.status).toBe('success');
    const url = new URL(seg.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://amplitude.com/api/2/events/segmentation');
    expect(url.searchParams.get('e')).toBe('{"event_type":"Sign Up"}');
    expect(url.searchParams.get('start')).toBe('20260101');
    expect(url.searchParams.get('end')).toBe('20260107');
    expect(url.searchParams.get('m')).toBe('uniques');
    expect(url.searchParams.get('i')).toBe('7');
    expect(seg.calls[0].headers.authorization).toBe(
      `Basic ${Buffer.from('amp-api-key:amp-secret').toString('base64')}`,
    );
    expect(stepOutput(run, 'app.amplitude').output.main?.[0].json.data.series[0]).toEqual([1, 2, 3]);

    const events = captureFetch(() => jsonResponse({ data: [{ event_type: 'Sign Up' }, { event_type: 'Purchase' }] }));
    const list = await runIntegrationNode(
      'app.amplitude',
      { operation: 'listEvents', username: 'amp-api-key', password: 'amp-secret' },
      events.fetchImpl,
    );
    expect(list.status).toBe('success');
    expect(new URL(events.calls[0].url).pathname).toBe('/api/2/events/list');
    expect(stepOutput(list, 'app.amplitude').output.main?.[0].json.data).toHaveLength(2);
  });

  it('Iterable: lists lists, reads user events, and tracks events with an Api-Key header', async () => {
    const lists = captureFetch(() => jsonResponse({ lists: [{ id: 1, name: 'Newsletter' }] }));
    const list = await runIntegrationNode('app.iterable', { operation: 'listLists', token: 'iterable-key' }, lists.fetchImpl);
    expect(list.status).toBe('success');
    expect(new URL(lists.calls[0].url).origin + new URL(lists.calls[0].url).pathname).toBe(
      'https://api.iterable.com/api/lists',
    );
    expect(lists.calls[0].headers['api-key']).toBe('iterable-key');
    expect(stepOutput(list, 'app.iterable').output.main?.[0].json.name).toBe('Newsletter');

    const events = captureFetch(() => jsonResponse({ events: [{ email: 'ada@example.com', eventName: 'Signup' }] }));
    const user = await runIntegrationNode(
      'app.iterable',
      { operation: 'userEvents', apiBase: 'https://api.eu.iterable.com/api', token: 'iterable-key', email: 'ada@example.com' },
      events.fetchImpl,
    );
    expect(user.status).toBe('success');
    const userUrl = new URL(events.calls[0].url);
    expect(userUrl.origin + userUrl.pathname).toBe('https://api.eu.iterable.com/api/events/ada%40example.com');
    expect(stepOutput(user, 'app.iterable').output.main?.[0].json.eventName).toBe('Signup');

    const track = captureFetch(() => jsonResponse({ msg: 'Event tracked', code: 'Success' }));
    const tracked = await runIntegrationNode(
      'app.iterable',
      {
        operation: 'trackEvent',
        token: 'iterable-key',
        email: 'ada@example.com',
        userId: 'u-9',
        eventName: 'Order Placed',
        dataFields: '{"total":42,"currency":"USD"}',
      },
      track.fetchImpl,
    );
    expect(tracked.status).toBe('success');
    expect(track.calls[0].method).toBe('POST');
    expect(new URL(track.calls[0].url).pathname).toBe('/api/events/track');
    expect(track.calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(track.calls[0].body ?? '{}')).toEqual({
      email: 'ada@example.com',
      userId: 'u-9',
      eventName: 'Order Placed',
      dataFields: { total: 42, currency: 'USD' },
    });
    expect(stepOutput(tracked, 'app.iterable').output.main?.[0].json.msg).toBe('Event tracked');
  });

  it('Mixpanel: queries segmentation and top events with basic auth', async () => {
    const seg = captureFetch(() =>
      jsonResponse({ data: { series: ['2026-12-01', '2026-12-02'], values: { 'Sign Up': { 2026: 5 } } } }),
    );
    const run = await runIntegrationNode(
      'app.mixpanel',
      {
        operation: 'segmentation',
        username: 'service.123.mp-service-account',
        password: 'service-secret',
        projectId: 12345,
        event: 'Sign Up',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        unit: 'day',
      },
      seg.fetchImpl,
    );
    expect(run.status).toBe('success');
    const url = new URL(seg.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://mixpanel.com/api/query/segmentation');
    expect(url.searchParams.get('project_id')).toBe('12345');
    expect(url.searchParams.get('event')).toBe('Sign Up');
    expect(url.searchParams.get('from_date')).toBe('2026-12-01');
    expect(url.searchParams.get('to_date')).toBe('2026-12-31');
    expect(url.searchParams.get('unit')).toBe('day');
    expect(seg.calls[0].headers.authorization).toBe(
      `Basic ${Buffer.from('service.123.mp-service-account:service-secret').toString('base64')}`,
    );
    expect(stepOutput(run, 'app.mixpanel').output.main?.[0].json.data.series).toEqual(['2026-12-01', '2026-12-02']);

    const top = captureFetch(() => jsonResponse({ data: { 'Sign Up': { count: 5 } } }));
    const tops = await runIntegrationNode(
      'app.mixpanel',
      {
        operation: 'topEvents',
        username: 'service.123.mp-service-account',
        password: 'service-secret',
        projectId: 12345,
        type: 'unique',
        limit: 5,
      },
      top.fetchImpl,
    );
    expect(tops.status).toBe('success');
    const topUrl = new URL(top.calls[0].url);
    expect(topUrl.pathname).toBe('/api/query/events/top');
    expect(topUrl.searchParams.get('project_id')).toBe('12345');
    expect(topUrl.searchParams.get('type')).toBe('unique');
    expect(topUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(tops, 'app.mixpanel').output.main?.[0].json.data['Sign Up'].count).toBe(5);
  });

  it('Google Analytics 4: runs reports, realtime reports, and metadata lookups', async () => {
    const report = captureFetch(() =>
      jsonResponse({ rows: [{ dimensionValues: [{ value: 'United States' }], metricValues: [{ value: '42' }] }] }),
    );
    const runReport = await runIntegrationNode(
      'app.google-analytics',
      {
        operation: 'runReport',
        token: 'ya29.test',
        propertyId: '123456789',
        dateRanges: '[{"startDate":"7daysAgo","endDate":"yesterday"}]',
        dimensions: '[{"name":"country"}]',
        metrics: '[{"name":"activeUsers"}]',
      },
      report.fetchImpl,
    );
    expect(runReport.status).toBe('success');
    const reportUrl = new URL(report.calls[0].url);
    expect(reportUrl.origin + reportUrl.pathname).toBe(
      'https://analyticsdata.googleapis.com/v1beta/properties/123456789:runReport',
    );
    expect(report.calls[0].method).toBe('POST');
    expect(report.calls[0].headers.authorization).toBe('Bearer ya29.test');
    expect(JSON.parse(report.calls[0].body ?? '{}')).toEqual({
      dateRanges: [{ startDate: '7daysAgo', endDate: 'yesterday' }],
      dimensions: [{ name: 'country' }],
      metrics: [{ name: 'activeUsers' }],
    });
    expect(stepOutput(runReport, 'app.google-analytics').output.main?.[0].json.rows[0].metricValues[0].value).toBe('42');

    const realtime = captureFetch(() => jsonResponse({ rows: [{ metricValues: [{ value: '7' }] }] }));
    const runRealtime = await runIntegrationNode(
      'app.google-analytics',
      {
        operation: 'runRealtimeReport',
        token: 'ya29.test',
        propertyId: '123456789',
        dimensions: '',
        metrics: '[{"name":"activeUsers"}]',
      },
      realtime.fetchImpl,
    );
    expect(runRealtime.status).toBe('success');
    const realtimeUrl = new URL(realtime.calls[0].url);
    expect(realtimeUrl.pathname).toBe('/v1beta/properties/123456789:runRealtimeReport');
    expect(JSON.parse(realtime.calls[0].body ?? '{}')).toEqual({ metrics: [{ name: 'activeUsers' }] });
    expect(stepOutput(runRealtime, 'app.google-analytics').output.main?.[0].json.rows[0].metricValues[0].value).toBe('7');

    const metadata = captureFetch(() => jsonResponse({ dimensions: [{ apiName: 'country' }], metrics: [{ apiName: 'activeUsers' }] }));
    const meta = await runIntegrationNode(
      'app.google-analytics',
      { operation: 'metadata', token: 'ya29.test', propertyId: '123456789' },
      metadata.fetchImpl,
    );
    expect(meta.status).toBe('success');
    const metaUrl = new URL(metadata.calls[0].url);
    expect(metaUrl.origin + metaUrl.pathname).toBe(
      'https://analyticsdata.googleapis.com/v1beta/properties/123456789/metadata',
    );
    expect(metadata.calls[0].method).toBe('GET');
    expect(stepOutput(meta, 'app.google-analytics').output.main?.[0].json.metrics[0].apiName).toBe('activeUsers');
  });

  it('returns plain errors when credentials are missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({}));

    const plausible = await runIntegrationNode('app.plausible', { operation: 'realtime' }, fetchImpl);
    expect(plausible.status).toBe('error');
    expect(plausible.error).toMatch(/Plausible Stats API key/);

    const amplitude = await runIntegrationNode('app.amplitude', { operation: 'listEvents' }, fetchImpl);
    expect(amplitude.status).toBe('error');
    expect(amplitude.error).toMatch(/Amplitude API key/);

    const iterable = await runIntegrationNode('app.iterable', { operation: 'listLists' }, fetchImpl);
    expect(iterable.status).toBe('error');
    expect(iterable.error).toMatch(/Iterable API key/);

    const posthog = await runIntegrationNode('app.posthog', { operation: 'listProjects' }, fetchImpl);
    expect(posthog.status).toBe('error');
    expect(posthog.error).toMatch(/PostHog personal API key/);

    const mixpanel = await runIntegrationNode('app.mixpanel', { operation: 'topEvents' }, fetchImpl);
    expect(mixpanel.status).toBe('error');
    expect(mixpanel.error).toMatch(/Service account username/);

    const google = await runIntegrationNode('app.google-analytics', { operation: 'metadata' }, fetchImpl);
    expect(google.status).toBe('error');
    expect(google.error).toMatch(/Google OAuth access token/);

    const fathom = await runIntegrationNode('app.fathom', { operation: 'listSites' }, fetchImpl);
    expect(fathom.status).toBe('error');
    expect(fathom.error).toMatch(/Fathom API token/);
  });
});
