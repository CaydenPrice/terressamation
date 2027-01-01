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
    id: 'wf_maps',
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
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

describe('maps and geo integrations', () => {
  it('Google Maps geocodes, finds directions, and reads elevation with a key query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/directions/')) return jsonResponse({ routes: [{ summary: 'US-101', distanceText: '12 mi' }] });
      if (call.url.includes('/elevation/')) return jsonResponse({ results: [{ elevation: 1608.6, resolution: 9.5 }] });
      return jsonResponse({
        results: [{ formatted_address: '1600 Amphitheatre Pkwy', geometry: { location: { lat: 37.422, lng: -122.084 } } }],
      });
    });

    const geo = await runIntegrationNode(
      'app.google-maps',
      { operation: 'geocode', token: 'gm-key', address: '1600 Amphitheatre Pkwy' },
      fetchImpl,
    );
    expect(geo.status).toBe('success');
    const geoUrl = new URL(calls[0].url);
    expect(geoUrl.origin + geoUrl.pathname).toBe('https://maps.googleapis.com/maps/api/geocode/json');
    expect(geoUrl.searchParams.get('address')).toBe('1600 Amphitheatre Pkwy');
    expect(geoUrl.searchParams.get('key')).toBe('gm-key');
    expect(calls[0].method).toBe('GET');
    expect(stepOutput(geo, 'app.google-maps').output.main?.[0].json.formatted_address).toBe('1600 Amphitheatre Pkwy');

    const dir = await runIntegrationNode(
      'app.google-maps',
      { operation: 'directions', token: 'gm-key', origin: 'Mountain View', destination: 'Cupertino' },
      fetchImpl,
    );
    expect(dir.status).toBe('success');
    const dirUrl = new URL(calls[1].url);
    expect(dirUrl.pathname).toBe('/maps/api/directions/json');
    expect(dirUrl.searchParams.get('origin')).toBe('Mountain View');
    expect(dirUrl.searchParams.get('destination')).toBe('Cupertino');
    expect(stepOutput(dir, 'app.google-maps').output.main?.[0].json.summary).toBe('US-101');

    const elev = await runIntegrationNode(
      'app.google-maps',
      { operation: 'elevation', token: 'gm-key', locations: '39.7391536,-104.9847034' },
      fetchImpl,
    );
    expect(elev.status).toBe('success');
    const elevUrl = new URL(calls[2].url);
    expect(elevUrl.pathname).toBe('/maps/api/elevation/json');
    expect(elevUrl.searchParams.get('locations')).toBe('39.7391536,-104.9847034');
    expect(stepOutput(elev, 'app.google-maps').output.main?.[0].json.elevation).toBe(1608.6);
  });

  it('Mapbox forward geocodes, reverse geocodes, and gets directions with bearer auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/directions/')) return jsonResponse({ routes: [{ distance: 1200, duration: 300 }] });
      if (call.url.includes('-74.006,40.7128')) return jsonResponse({ features: [{ place_name: 'New York' }] });
      return jsonResponse({ features: [{ place_name: 'Empire State Building' }] });
    });

    const forward = await runIntegrationNode(
      'app.mapbox',
      { operation: 'forwardGeocode', token: 'pk.mapbox', searchText: 'Empire State Building', limit: 2 },
      fetchImpl,
    );
    expect(forward.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.authorization).toBe('Bearer pk.mapbox');
    const forwardUrl = new URL(calls[0].url);
    expect(forwardUrl.pathname).toBe('/geocoding/v5/mapbox.places/Empire%20State%20Building.json');
    expect(forwardUrl.searchParams.get('limit')).toBe('2');
    expect(stepOutput(forward, 'app.mapbox').output.main?.[0].json.place_name).toBe('Empire State Building');

    const reverse = await runIntegrationNode(
      'app.mapbox',
      { operation: 'reverseGeocode', token: 'pk.mapbox', longitude: '-74.006', latitude: '40.7128' },
      fetchImpl,
    );
    expect(reverse.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/geocoding/v5/mapbox.places/-74.006,40.7128.json');
    expect(stepOutput(reverse, 'app.mapbox').output.main?.[0].json.place_name).toBe('New York');

    const dir = await runIntegrationNode(
      'app.mapbox',
      {
        operation: 'directions',
        token: 'pk.mapbox',
        profile: 'walking',
        coordinates: '-74.006,40.7128;-73.9857,40.7484',
        geometries: 'geojson',
        overview: 'full',
      },
      fetchImpl,
    );
    expect(dir.status).toBe('success');
    const dirUrl = new URL(calls[2].url);
    expect(dirUrl.pathname).toBe('/directions/v5/mapbox/walking/-74.006%2C40.7128%3B-73.9857%2C40.7484');
    expect(dirUrl.searchParams.get('geometries')).toBe('geojson');
    expect(stepOutput(dir, 'app.mapbox').output.main?.[0].json.distance).toBe(1200);
  });

  it('Nominatim searches, reverse geocodes, and looks up OSM IDs without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/reverse')) return jsonResponse({ display_name: 'Paris, France' });
      if (call.url.includes('/lookup')) return jsonResponse([{ osm_type: 'node', display_name: 'Eiffel Tower' }]);
      return jsonResponse([
        { display_name: 'Eiffel Tower', place_id: 1 },
        { display_name: 'Eiffel Tower 2', place_id: 2 },
        { display_name: 'Eiffel Tower 3', place_id: 3 },
      ]);
    });

    const search = await runIntegrationNode(
      'app.nominatim',
      { operation: 'search', query: 'Eiffel Tower', limit: 2 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/search');
    expect(url.searchParams.get('q')).toBe('Eiffel Tower');
    expect(url.searchParams.get('format')).toBe('jsonv2');
    expect(calls[0].headers['user-agent']).toContain('Terressamation');
    expect(stepOutput(search, 'app.nominatim').output.main?.map((item) => item.json.place_id)).toEqual([1, 2]);

    const reverse = await runIntegrationNode(
      'app.nominatim',
      { operation: 'reverse', latitude: '48.8584', longitude: '2.2945' },
      fetchImpl,
    );
    expect(reverse.status).toBe('success');
    const reverseUrl = new URL(calls[1].url);
    expect(reverseUrl.pathname).toBe('/reverse');
    expect(reverseUrl.searchParams.get('lat')).toBe('48.8584');
    expect(reverseUrl.searchParams.get('lon')).toBe('2.2945');
    expect(stepOutput(reverse, 'app.nominatim').output.main?.[0].json.display_name).toBe('Paris, France');

    const lookup = await runIntegrationNode(
      'app.nominatim',
      { operation: 'lookup', osmIds: 'N240109189' },
      fetchImpl,
    );
    expect(lookup.status).toBe('success');
    expect(new URL(calls[2].url).searchParams.get('osm_ids')).toBe('N240109189');
    expect(stepOutput(lookup, 'app.nominatim').output.main?.[0].json.display_name).toBe('Eiffel Tower');
  });

  it('IPinfo looks up an IP, reads token info, and runs a JSON batch', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/batch')) return jsonResponse({ '8.8.8.8': { city: 'Mountain View' } });
      if (call.url.endsWith('8.8.8.8/json')) return jsonResponse({ ip: '8.8.8.8', city: 'Mountain View', org: 'AS15169 Google' });
      return jsonResponse({ requests: { used: 10 } });
    });

    const lookup = await runIntegrationNode('app.ipinfo', { operation: 'lookup', token: 'ip-token', ip: '8.8.8.8' }, fetchImpl);
    expect(lookup.status).toBe('success');
    expect(calls[0].headers.authorization).toBe('Bearer ip-token');
    expect(new URL(calls[0].url).pathname).toBe('/8.8.8.8/json');
    expect(stepOutput(lookup, 'app.ipinfo').output.main?.[0].json.city).toBe('Mountain View');

    const me = await runIntegrationNode('app.ipinfo', { operation: 'me', token: 'ip-token' }, fetchImpl);
    expect(me.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/json');
    expect(stepOutput(me, 'app.ipinfo').output.main?.[0].json.requests.used).toBe(10);

    const batch = await runIntegrationNode(
      'app.ipinfo',
      { operation: 'batch', token: 'ip-token', ips: '["8.8.8.8","1.1.1.1"]' },
      fetchImpl,
    );
    expect(batch.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[2].body ?? 'null')).toEqual(['8.8.8.8', '1.1.1.1']);
    expect(new URL(calls[2].url).searchParams.get('token')).toBe('ip-token');
    expect(stepOutput(batch, 'app.ipinfo').output.main?.[0].json['8.8.8.8'].city).toBe('Mountain View');
  });

  it('Geoapify geocodes, searches places, and routes with an apiKey query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/routing')) return jsonResponse({ features: [{ properties: { distance: 2500 } }] });
      if (call.url.includes('/v2/places')) return jsonResponse({ features: [{ properties: { name: 'Cafe' } }] });
      return jsonResponse({ features: [{ properties: { formatted: 'Brandenburg Gate, Berlin' } }] });
    });

    const geo = await runIntegrationNode(
      'app.geoapify',
      { operation: 'geocode', token: 'geo-key', query: 'Brandenburg Gate', limit: 3 },
      fetchImpl,
    );
    expect(geo.status).toBe('success');
    const geoUrl = new URL(calls[0].url);
    expect(geoUrl.origin + geoUrl.pathname).toBe('https://api.geoapify.com/v1/geocode/search');
    expect(geoUrl.searchParams.get('text')).toBe('Brandenburg Gate');
    expect(geoUrl.searchParams.get('apiKey')).toBe('geo-key');
    expect(stepOutput(geo, 'app.geoapify').output.main?.[0].json.properties.formatted).toBe('Brandenburg Gate, Berlin');

    const places = await runIntegrationNode(
      'app.geoapify',
      {
        operation: 'places',
        token: 'geo-key',
        categories: 'catering.restaurant',
        filter: 'circle:13.405,52.52,1000',
        limit: 5,
      },
      fetchImpl,
    );
    expect(places.status).toBe('success');
    const placesUrl = new URL(calls[1].url);
    expect(placesUrl.pathname).toBe('/v2/places');
    expect(placesUrl.searchParams.get('categories')).toBe('catering.restaurant');
    expect(placesUrl.searchParams.get('filter')).toBe('circle:13.405,52.52,1000');
    expect(stepOutput(places, 'app.geoapify').output.main?.[0].json.properties.name).toBe('Cafe');

    const route = await runIntegrationNode(
      'app.geoapify',
      { operation: 'routing', token: 'geo-key', waypoints: '52.52,13.405|52.516,13.377', mode: 'walk' },
      fetchImpl,
    );
    expect(route.status).toBe('success');
    const routeUrl = new URL(calls[2].url);
    expect(routeUrl.pathname).toBe('/v1/routing');
    expect(routeUrl.searchParams.get('waypoints')).toBe('52.52,13.405|52.516,13.377');
    expect(routeUrl.searchParams.get('mode')).toBe('walk');
    expect(stepOutput(route, 'app.geoapify').output.main?.[0].json.properties.distance).toBe(2500);
  });

  it('REST Countries lists, finds by name, and finds by code without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/name/')) return jsonResponse([{ name: { common: 'France' }, capital: ['Paris'] }]);
      if (call.url.includes('/alpha/')) return jsonResponse([{ name: { common: 'France' }, capital: ['Paris'], region: 'Europe' }]);
      return jsonResponse([{ name: { common: 'Spain' }, capital: ['Madrid'] }]);
    });

    const all = await runIntegrationNode(
      'app.rest-countries',
      { operation: 'all', fields: 'name,capital,region,population' },
      fetchImpl,
    );
    expect(all.status).toBe('success');
    const allUrl = new URL(calls[0].url);
    expect(allUrl.origin + allUrl.pathname).toBe('https://restcountries.com/v3.1/all');
    expect(allUrl.searchParams.get('fields')).toBe('name,capital,region,population');
    expect(stepOutput(all, 'app.rest-countries').output.main?.[0].json.name.common).toBe('Spain');

    const byName = await runIntegrationNode(
      'app.rest-countries',
      { operation: 'name', name: 'France', fields: 'name,capital' },
      fetchImpl,
    );
    expect(byName.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v3.1/name/France');
    expect(stepOutput(byName, 'app.rest-countries').output.main?.[0].json.capital).toEqual(['Paris']);

    const byCode = await runIntegrationNode(
      'app.rest-countries',
      { operation: 'alpha', code: 'FR', fields: 'name,capital,region' },
      fetchImpl,
    );
    expect(byCode.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v3.1/alpha/FR');
    expect(stepOutput(byCode, 'app.rest-countries').output.main?.[0].json.region).toBe('Europe');
  });

  it('OpenRouteService gets directions, searches addresses, and builds isochrones with a raw key header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/geocode/')) return jsonResponse({ features: [{ properties: { label: 'Heidelberg' } }] });
      if (call.url.includes('/isochrones/')) return jsonResponse({ features: [{ properties: { value: 600 } }] });
      return jsonResponse({ routes: [{ summary: { distance: 1234, duration: 120 } }] });
    });

    const dir = await runIntegrationNode(
      'app.openrouteservice',
      {
        operation: 'directions',
        token: 'ors-key',
        profile: 'driving-car',
        coordinates: '[[8.681495,49.41461],[8.687872,49.420318]]',
      },
      fetchImpl,
    );
    expect(dir.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.authorization).toBe('ors-key');
    expect(new URL(calls[0].url).pathname).toBe('/v2/directions/driving-car/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ coordinates: [[8.681495, 49.41461], [8.687872, 49.420318]] });
    expect(stepOutput(dir, 'app.openrouteservice').output.main?.[0].json.summary.distance).toBe(1234);

    const geo = await runIntegrationNode(
      'app.openrouteservice',
      { operation: 'geocode', token: 'ors-key', query: 'Heidelberg', size: 3 },
      fetchImpl,
    );
    expect(geo.status).toBe('success');
    const geoUrl = new URL(calls[1].url);
    expect(geoUrl.pathname).toBe('/geocode/search');
    expect(geoUrl.searchParams.get('text')).toBe('Heidelberg');
    expect(geoUrl.searchParams.get('size')).toBe('3');
    expect(stepOutput(geo, 'app.openrouteservice').output.main?.[0].json.properties.label).toBe('Heidelberg');

    const iso = await runIntegrationNode(
      'app.openrouteservice',
      { operation: 'isochrones', token: 'ors-key', profile: 'foot-walking', locations: '[[8.681495,49.41461]]', range: 900 },
      fetchImpl,
    );
    expect(iso.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v2/isochrones/foot-walking');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ locations: [[8.681495, 49.41461]], range: [900] });
    expect(stepOutput(iso, 'app.openrouteservice').output.main?.[0].json.properties.value).toBe(600);
  });

  it('Sunrise Sunset returns sun times for a location without a key', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({
        results: {
          sunrise: '2027-01-01T07:20:00+00:00',
          sunset: '2027-01-01T16:40:00+00:00',
          day_length: 33600,
        },
        status: 'OK',
      }),
    );

    const run = await runIntegrationNode(
      'app.sunrise-sunset',
      { operation: 'getTimes', latitude: '40.7128', longitude: '-74.006', date: '2027-01-01', formatted: '0' },
      fetchImpl,
    );
    expect(run.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.sunrise-sunset.org/json');
    expect(url.searchParams.get('lat')).toBe('40.7128');
    expect(url.searchParams.get('lng')).toBe('-74.006');
    expect(url.searchParams.get('date')).toBe('2027-01-01');
    expect(stepOutput(run, 'app.sunrise-sunset').output.main?.[0].json.sunrise).toBe('2027-01-01T07:20:00+00:00');
    expect(stepOutput(run, 'app.sunrise-sunset').output.main?.[0].json.day_length).toBe(33600);
  });
});
