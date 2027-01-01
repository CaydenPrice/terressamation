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
    id: 'wf_weather',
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

const WEATHERAPIs = 'app.weatherapi';

describe('weather and environment integrations', () => {
  it('WeatherAPI reads current weather, forecast, and location search with the key query parameter', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/search.json')) return jsonResponse([{ id: 1, name: 'London' }]);
      if (call.url.includes('/forecast.json')) return jsonResponse({ location: { name: 'London' }, forecast: { forecastday: [] } });
      return jsonResponse({ location: { name: 'London' }, current: { temp_c: 12 } });
    });

    const current = await runIntegrationNode(WEATHERAPIs, { operation: 'current', token: 'w-key', location: 'London' }, fetchImpl);
    expect(current.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.weatherapi.com/v1/current.json');
    expect(url.searchParams.get('key')).toBe('w-key');
    expect(url.searchParams.get('q')).toBe('London');
    expect(calls[0].method).toBe('GET');
    expect(stepOutput(current, WEATHERAPIs).output.main?.[0].json.current).toMatchObject({ temp_c: 12 });

    const forecast = await runIntegrationNode(WEATHERAPIs, { operation: 'forecast', token: 'w-key', location: 'Paris', days: 5 }, fetchImpl);
    expect(forecast.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v1/forecast.json');
    expect(new URL(calls[1].url).searchParams.get('days')).toBe('5');

    const search = await runIntegrationNode(WEATHERAPIs, { operation: 'search', token: 'w-key', query: 'Lon' }, fetchImpl);
    expect(search.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v1/search.json');
    expect(stepOutput(search, WEATHERAPIs).output.main?.[0].json.name).toBe('London');

  });

  it('Visual Crossing fetches timeline and date range records', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ address: 'London', days: [{ datetime: '2026-01-01', tempmax: 9 }] }),
    );

    const timeline = await runIntegrationNode(
      'app.visual-crossing',
      { operation: 'timeline', token: 'vc-key', location: 'London', unitGroup: 'metric', include: 'current' },
      fetchImpl,
    );
    expect(timeline.status).toBe('success');
    let url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe(
      'https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/London',
    );
    expect(url.searchParams.get('key')).toBe('vc-key');
    expect(url.searchParams.get('unitGroup')).toBe('metric');
    expect(url.searchParams.get('include')).toBe('current');
    expect(url.searchParams.get('contentType')).toBe('json');
    expect(stepOutput(timeline, 'app.visual-crossing').output.main?.[0].json.address).toBe('London');

    const range = await runIntegrationNode(
      'app.visual-crossing',
      { operation: 'timelineRange', token: 'vc-key', location: 'London', startDate: '2026-01-01', endDate: '2026-01-03' },
      fetchImpl,
    );
    expect(range.status).toBe('success');
    url = new URL(calls[1].url);
    expect(url.pathname).toBe(
      '/VisualCrossingWebServices/rest/services/timeline/London/2026-01-01/2026-01-03',
    );
    expect(url.searchParams.get('contentType')).toBe('json');
  });

  it('AirNow requests forecasts and observations by ZIP code and coordinates', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse([{ AQI: 42, Category: { Name: 'Good' } }]));

    const forecast = await runIntegrationNode(
      'app.airnow',
      { operation: 'forecastByZip', token: 'an-key', zipCode: '10001', distance: 25 },
      fetchImpl,
    );
    expect(forecast.status).toBe('success');
    let url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://www.airnowapi.org/aq/forecast/zipCode/');
    expect(url.searchParams.get('zipCode')).toBe('10001');
    expect(url.searchParams.get('API_KEY')).toBe('an-key');
    expect(url.searchParams.get('format')).toBe('application/json');
    expect(url.searchParams.get('distance')).toBe('25');
    expect(stepOutput(forecast, 'app.airnow').output.main?.[0].json.AQI).toBe(42);

    const obs = await runIntegrationNode(
      'app.airnow',
      { operation: 'observationsByZip', token: 'an-key', zipCode: '90210', distance: 10 },
      fetchImpl,
    );
    expect(obs.status).toBe('success');
    url = new URL(calls[1].url);
    expect(url.pathname).toBe('/aq/observation/current/zipCode/');
    expect(url.searchParams.get('zipCode')).toBe('90210');
    expect(url.searchParams.get('API_KEY')).toBe('an-key');

    const latLong = await runIntegrationNode(
      'app.airnow',
      { operation: 'forecastByLatLong', token: 'an-key', latitude: '40.7128', longitude: '-74.006', distance: 25 },
      fetchImpl,
    );
    expect(latLong.status).toBe('success');
    url = new URL(calls[2].url);
    expect(url.pathname).toBe('/aq/forecast/latLong/');
    expect(url.searchParams.get('latitude')).toBe('40.7128');
    expect(url.searchParams.get('longitude')).toBe('-74.006');
  });

  it('NASA reads APOD, Mars rover photos, and the near-Earth object feed', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/mars-photos/')) {
        return jsonResponse({ photos: [{ id: 1, img_src: 'https://example.test/mars.jpg' }] });
      }
      if (call.url.includes('/neo/rest/')) return jsonResponse({ element_count: 1, near_earth_objects: {} });
      return jsonResponse({ title: 'Pillars', date: '2026-01-01', media_type: 'image' });
    });

    const apod = await runIntegrationNode('app.nasa', { operation: 'apod', token: 'DEMO_KEY', date: '2026-01-01' }, fetchImpl);
    expect(apod.status).toBe('success');
    let url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.nasa.gov/planetary/apod');
    expect(url.searchParams.get('api_key')).toBe('DEMO_KEY');
    expect(url.searchParams.get('date')).toBe('2026-01-01');
    expect(stepOutput(apod, 'app.nasa').output.main?.[0].json.title).toBe('Pillars');

    const mars = await runIntegrationNode(
      'app.nasa',
      { operation: 'marsPhotos', token: 'nasa-key', rover: 'curiosity', sol: 1000, camera: 'FHAZ' },
      fetchImpl,
    );
    expect(mars.status).toBe('success');
    url = new URL(calls[1].url);
    expect(url.pathname).toBe('/mars-photos/api/v1/rovers/curiosity/photos');
    expect(url.searchParams.get('sol')).toBe('1000');
    expect(url.searchParams.get('camera')).toBe('FHAZ');
    expect(stepOutput(mars, 'app.nasa').output.main?.[0].json.id).toBe(1);

    const neo = await runIntegrationNode(
      'app.nasa',
      { operation: 'neoFeed', token: 'nasa-key', startDate: '2026-01-01', endDate: '2026-01-02' },
      fetchImpl,
    );
    expect(neo.status).toBe('success');
    url = new URL(calls[2].url);
    expect(url.pathname).toBe('/neo/rest/v1/feed');
    expect(url.searchParams.get('start_date')).toBe('2026-01-01');
    expect(url.searchParams.get('api_key')).toBe('nasa-key');
  });

  it('USGS searches events and reads the public summary feeds without a key', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ type: 'FeatureCollection', metadata: { count: 1 }, features: [{ properties: { mag: 5.1 } }] }),
    );

    const query = await runIntegrationNode(
      'app.usgs-earthquake',
      { operation: 'query', startTime: '2026-01-01', minMagnitude: 4.5, limit: 10 },
      fetchImpl,
    );
    expect(query.status).toBe('success');
    let url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://earthquake.usgs.gov/fdsnws/event/1/query');
    expect(url.searchParams.get('format')).toBe('geojson');
    expect(url.searchParams.get('orderby')).toBe('time');
    expect(url.searchParams.get('starttime')).toBe('2026-01-01');
    expect(url.searchParams.get('minmagnitude')).toBe('4.5');
    expect(url.searchParams.get('limit')).toBe('10');
    expect(stepOutput(query, 'app.usgs-earthquake').output.main?.[0].json.metadata).toMatchObject({ count: 1 });

    const week = await runIntegrationNode('app.usgs-earthquake', { operation: 'significantWeek' }, fetchImpl);
    expect(week.status).toBe('success');
    url = new URL(calls[1].url);
    expect(url.pathname).toBe('/earthquakes/feed/v1.0/summary/significant_week.geojson');

    const day = await runIntegrationNode('app.usgs-earthquake', { operation: 'magnitude45Day' }, fetchImpl);
    expect(day.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/earthquakes/feed/v1.0/summary/4.5_day.geojson');
  });

  it('UK Carbon Intensity reads current intensity, generation mix, and forecasts', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ data: [{ intensity: { actual: 120, index: 'low' } }] }),
    );

    const current = await runIntegrationNode('app.carbon-intensity', { operation: 'current' }, fetchImpl);
    expect(current.status).toBe('success');
    expect(new URL(calls[0].url).pathname).toBe('/intensity');
    expect(stepOutput(current, 'app.carbon-intensity').output.main?.[0].json.data).toEqual([
      { intensity: { actual: 120, index: 'low' } },
    ]);

    const generation = await runIntegrationNode('app.carbon-intensity', { operation: 'generation' }, fetchImpl);
    expect(generation.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/generation');

    const forecast = await runIntegrationNode(
      'app.carbon-intensity',
      { operation: 'forecast', from: '2026-01-01T00:00Z' },
      fetchImpl,
    );
    expect(forecast.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/intensity/2026-01-01T00%3A00Z/fw24h');
  });

  it('IQAir reads nearest city air quality, city air quality, and countries', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ status: 'success', data: { city: 'London', current: { pollution: { aqius: 31 } } } }),
    );

    const nearest = await runIntegrationNode(
      'app.iqair',
      { operation: 'nearestCity', token: 'iq-key', city: 'London', state: '', country: '' },
      fetchImpl,
    );
    expect(nearest.status).toBe('success');
    let url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.airvisual.com/v2/nearest_city');
    expect(url.searchParams.get('key')).toBe('iq-key');
    expect(url.searchParams.get('city')).toBe('London');
    expect(url.searchParams.has('state')).toBe(false);
    expect(stepOutput(nearest, 'app.iqair').output.main?.[0].json).toMatchObject({ data: { city: 'London' } });

    const city = await runIntegrationNode(
      'app.iqair',
      { operation: 'city', token: 'iq-key', city: 'London', state: 'England', country: 'United Kingdom' },
      fetchImpl,
    );
    expect(city.status).toBe('success');
    url = new URL(calls[1].url);
    expect(url.pathname).toBe('/v2/city');
    expect(url.searchParams.get('country')).toBe('United Kingdom');

    const countries = await runIntegrationNode('app.iqair', { operation: 'countries', token: 'iq-key' }, fetchImpl);
    expect(countries.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v2/countries');
  });

  it('Tomorrow.io reads realtime weather and forecasts', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ data: { time: '2026-01-01T00:00:00Z', values: { temperature: 12 } } }),
    );

    const realtime = await runIntegrationNode(
      'app.tomorrow-io',
      { operation: 'realtime', token: 'tm-key', location: '40.7128,-74.006', units: 'metric' },
      fetchImpl,
    );
    expect(realtime.status).toBe('success');
    let url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.tomorrow.io/v4/weather/realtime');
    expect(url.searchParams.get('apikey')).toBe('tm-key');
    expect(url.searchParams.get('location')).toBe('40.7128,-74.006');
    expect(url.searchParams.get('units')).toBe('metric');
    expect(stepOutput(realtime, 'app.tomorrow-io').output.main?.[0].json).toMatchObject({
      data: { values: { temperature: 12 } },
    });

    const forecast = await runIntegrationNode(
      'app.tomorrow-io',
      { operation: 'forecast', token: 'tm-key', location: 'London', units: 'metric', timesteps: '1h,1d' },
      fetchImpl,
    );
    expect(forecast.status).toBe('success');
    url = new URL(calls[1].url);
    expect(url.pathname).toBe('/v4/weather/forecast');
    expect(url.searchParams.get('timesteps')).toBe('1h,1d');
    expect(url.searchParams.get('apikey')).toBe('tm-key');
  });

  it('catalog exposes all eight services with operation pickers', () => {
    for (const id of [
      'weatherapi',
      'visual-crossing',
      'airnow',
      'nasa',
      'usgs-earthquake',
      'carbon-intensity',
      'iqair',
      'tomorrow-io',
    ]) {
      const def = getNodeType(`app.${id}`);
      expect(def, id).toBeDefined();
      expect(def?.fields.some((field) => field.key === 'operation')).toBe(true);
    }
  });
});
