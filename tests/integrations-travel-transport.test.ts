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

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  settings: WorkflowSettings = {},
): Workflow {
  return {
    id: 'wf_travel',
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

describe('travel and transport integrations', () => {
  it('AviationStack lists flights, airports, airlines, and routes with an access key query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/airports')) {
        return jsonResponse({ data: [{ airport_name: 'John F Kennedy Intl', iata_code: 'JFK' }] });
      }
      if (call.url.includes('/airlines')) {
        return jsonResponse({ data: [{ airline_name: 'Delta Air Lines', iata_code: 'DL' }] });
      }
      if (call.url.includes('/routes')) {
        return jsonResponse({ data: [{ departure: { iata: 'JFK' }, arrival: { iata: 'LAX' } }] });
      }
      return jsonResponse({
        data: [
          { flight: { iata: 'AA100' }, flight_status: 'scheduled' },
          { flight: { iata: 'AA101' }, flight_status: 'active' },
        ],
      });
    });

    const flights = await runIntegrationNode(
      'app.aviationstack',
      { operation: 'flights', token: 'av-key', flightIata: 'AA100', limit: 5, offset: 0 },
      fetchImpl,
    );
    expect(flights.status).toBe('success');
    const flightsUrl = new URL(calls[0].url);
    expect(flightsUrl.origin + flightsUrl.pathname).toBe('https://api.aviationstack.com/v1/flights');
    expect(flightsUrl.searchParams.get('access_key')).toBe('av-key');
    expect(flightsUrl.searchParams.get('flight_iata')).toBe('AA100');
    expect(flightsUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(flights, 'app.aviationstack').output.main?.map((item) => item.json.flight.iata)).toEqual([
      'AA100',
      'AA101',
    ]);

    const airports = await runIntegrationNode(
      'app.aviationstack',
      { operation: 'airports', token: 'av-key', search: 'Kennedy', limit: 3 },
      fetchImpl,
    );
    expect(airports.status).toBe('success');
    const airportsUrl = new URL(calls[1].url);
    expect(airportsUrl.pathname).toBe('/v1/airports');
    expect(airportsUrl.searchParams.get('search')).toBe('Kennedy');
    expect(stepOutput(airports, 'app.aviationstack').output.main?.[0].json.iata_code).toBe('JFK');

    const airlines = await runIntegrationNode(
      'app.aviationstack',
      { operation: 'airlines', token: 'av-key', search: 'Delta' },
      fetchImpl,
    );
    expect(airlines.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v1/airlines');
    expect(new URL(calls[2].url).searchParams.get('access_key')).toBe('av-key');
    expect(stepOutput(airlines, 'app.aviationstack').output.main?.[0].json.airline_name).toBe('Delta Air Lines');

    const routes = await runIntegrationNode(
      'app.aviationstack',
      { operation: 'routes', token: 'av-key', depIata: 'JFK', arrIata: 'LAX', limit: 2 },
      fetchImpl,
    );
    expect(routes.status).toBe('success');
    const routesUrl = new URL(calls[3].url);
    expect(routesUrl.pathname).toBe('/v1/routes');
    expect(routesUrl.searchParams.get('dep_iata')).toBe('JFK');
    expect(routesUrl.searchParams.get('arr_iata')).toBe('LAX');
    expect(stepOutput(routes, 'app.aviationstack').output.main?.[0].json.departure.iata).toBe('JFK');
  });

  it('OpenSky reads live states and flight history without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/flights/aircraft')) {
        return jsonResponse([{ icao24: '3c6444', callsign: 'DLH123 ' }]);
      }
      if (call.url.includes('/flights/arrival')) {
        return jsonResponse([{ callsign: 'DLH1', estArrivalAirport: 'EDDF' }]);
      }
      return jsonResponse({ time: 1700000000, states: [['abc123', 'BAW123 ']] });
    });

    const states = await runIntegrationNode(
      'app.opensky',
      { operation: 'states', lamin: '45.8', lamax: '47.9', lomin: '5.9', lomax: '10.5' },
      fetchImpl,
    );
    expect(states.status).toBe('success');
    const statesUrl = new URL(calls[0].url);
    expect(statesUrl.origin + statesUrl.pathname).toBe('https://opensky-network.org/api/states/all');
    expect(statesUrl.searchParams.get('lamin')).toBe('45.8');
    expect(statesUrl.searchParams.get('lomax')).toBe('10.5');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(stepOutput(states, 'app.opensky').output.main?.[0].json.time).toBe(1700000000);
    expect(stepOutput(states, 'app.opensky').output.main?.[0].json.states).toHaveLength(1);

    const aircraft = await runIntegrationNode(
      'app.opensky',
      { operation: 'aircraftFlights', icao24: '3c6444', begin: '1704067200', end: '1704153600' },
      fetchImpl,
    );
    expect(aircraft.status).toBe('success');
    const aircraftUrl = new URL(calls[1].url);
    expect(aircraftUrl.pathname).toBe('/api/flights/aircraft');
    expect(aircraftUrl.searchParams.get('icao24')).toBe('3c6444');
    expect(aircraftUrl.searchParams.get('begin')).toBe('1704067200');
    expect(stepOutput(aircraft, 'app.opensky').output.main?.[0].json.icao24).toBe('3c6444');

    const arrivals = await runIntegrationNode(
      'app.opensky',
      { operation: 'arrivals', airport: 'EDDF', begin: '1704067200', end: '1704153600' },
      fetchImpl,
    );
    expect(arrivals.status).toBe('success');
    const arrivalsUrl = new URL(calls[2].url);
    expect(arrivalsUrl.pathname).toBe('/api/flights/arrival');
    expect(arrivalsUrl.searchParams.get('airport')).toBe('EDDF');
    expect(stepOutput(arrivals, 'app.opensky').output.main?.[0].json.estArrivalAirport).toBe('EDDF');
  });

  it('Aviation Weather returns METAR and TAF reports without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/taf')) {
        return jsonResponse([{ icaoId: 'KMCI', rawTAF: 'TAF KMCI 010500Z' }]);
      }
      return jsonResponse([{ icaoId: 'KMCI', rawOb: 'METAR KMCI 010453Z' }]);
    });

    const metar = await runIntegrationNode(
      'app.aviationweather',
      { operation: 'metar', ids: 'KMCI,KORD', hours: 2 },
      fetchImpl,
    );
    expect(metar.status).toBe('success');
    const metarUrl = new URL(calls[0].url);
    expect(metarUrl.origin + metarUrl.pathname).toBe('https://aviationweather.gov/api/data/metar');
    expect(metarUrl.searchParams.get('ids')).toBe('KMCI,KORD');
    expect(metarUrl.searchParams.get('hours')).toBe('2');
    expect(metarUrl.searchParams.get('format')).toBe('json');
    expect(stepOutput(metar, 'app.aviationweather').output.main?.[0].json.icaoId).toBe('KMCI');

    const taf = await runIntegrationNode('app.aviationweather', { operation: 'taf', ids: 'KMCI' }, fetchImpl);
    expect(taf.status).toBe('success');
    const tafUrl = new URL(calls[1].url);
    expect(tafUrl.pathname).toBe('/api/data/taf');
    expect(tafUrl.searchParams.get('format')).toBe('json');
    expect(stepOutput(taf, 'app.aviationweather').output.main?.[0].json.rawTAF).toBe('TAF KMCI 010500Z');
  });

  it('ADSBDB looks up aircraft and flight routes without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/callsign/')) {
        return jsonResponse({
          response: {
            flightroute: {
              callsign: 'BAW123',
              origin: { iata_code: 'LHR' },
              destination: { iata_code: 'JFK' },
            },
          },
        });
      }
      return jsonResponse({
        response: {
          aircraft: { registration: 'G-EUUU', type: 'A320', mode_s: '4009F4' },
          flightroute: { callsign: 'BAW123' },
        },
      });
    });

    const aircraft = await runIntegrationNode(
      'app.adsbdb',
      { operation: 'aircraft', aircraft: 'G-EUUU', withCallsign: 'BAW123' },
      fetchImpl,
    );
    expect(aircraft.status).toBe('success');
    const aircraftUrl = new URL(calls[0].url);
    expect(aircraftUrl.origin + aircraftUrl.pathname).toBe('https://api.adsbdb.com/v0/aircraft/G-EUUU');
    expect(aircraftUrl.searchParams.get('callsign')).toBe('BAW123');
    expect(stepOutput(aircraft, 'app.adsbdb').output.main?.[0].json.registration).toBe('G-EUUU');

    const callsign = await runIntegrationNode('app.adsbdb', { operation: 'callsign', callsign: 'BAW123' }, fetchImpl);
    expect(callsign.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v0/callsign/BAW123');
    expect(stepOutput(callsign, 'app.adsbdb').output.main?.[0].json.origin.iata_code).toBe('LHR');
  });

  it('TomTom geocodes, reverse geocodes, and routes with a key query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/reverseGeocode/')) {
        return jsonResponse({ addresses: [{ address: { freeformAddress: 'Damrak 1, Amsterdam' } }] });
      }
      if (call.url.includes('/calculateRoute/')) {
        return jsonResponse({ routes: [{ summary: { lengthInMeters: 1234, travelTimeInSeconds: 400 } }] });
      }
      return jsonResponse({
        results: [{ position: { lat: 38.8977, lon: -77.0365 }, address: { freeformAddress: '1600 Penn Ave' } }],
      });
    });

    const geo = await runIntegrationNode(
      'app.tomtom',
      { operation: 'geocode', token: 'tt-key', query: '1600 Pennsylvania Ave NW', limit: 3, countrySet: 'US' },
      fetchImpl,
    );
    expect(geo.status).toBe('success');
    const geoUrl = new URL(calls[0].url);
    expect(decodeURIComponent(geoUrl.pathname)).toBe('/search/2/geocode/1600 Pennsylvania Ave NW.json');
    expect(geoUrl.searchParams.get('key')).toBe('tt-key');
    expect(geoUrl.searchParams.get('limit')).toBe('3');
    expect(geoUrl.searchParams.get('countrySet')).toBe('US');
    expect(stepOutput(geo, 'app.tomtom').output.main?.[0].json.position.lat).toBe(38.8977);

    const reverse = await runIntegrationNode(
      'app.tomtom',
      { operation: 'reverseGeocode', token: 'tt-key', position: '52.3731,4.8922' },
      fetchImpl,
    );
    expect(reverse.status).toBe('success');
    const reverseUrl = new URL(calls[1].url);
    expect(decodeURIComponent(reverseUrl.pathname)).toBe('/search/2/reverseGeocode/52.3731,4.8922.json');
    expect(reverseUrl.searchParams.get('key')).toBe('tt-key');
    expect(stepOutput(reverse, 'app.tomtom').output.main?.[0].json.address.freeformAddress).toBe('Damrak 1, Amsterdam');

    const route = await runIntegrationNode(
      'app.tomtom',
      { operation: 'route', token: 'tt-key', locations: '52.3731,4.8922:52.3740,4.8897', travelMode: 'car' },
      fetchImpl,
    );
    expect(route.status).toBe('success');
    const routeUrl = new URL(calls[2].url);
    expect(decodeURIComponent(routeUrl.pathname)).toBe('/routing/1/calculateRoute/52.3731,4.8922:52.3740,4.8897/json');
    expect(routeUrl.searchParams.get('key')).toBe('tt-key');
    expect(routeUrl.searchParams.get('travelMode')).toBe('car');
    expect(stepOutput(route, 'app.tomtom').output.main?.[0].json.summary.lengthInMeters).toBe(1234);
  });

  it('what3words converts addresses and shows autosuggestions with a key query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/convert-to-3wa')) {
        return jsonResponse({ words: 'filled.count.soap', coordinates: { lat: 51.520847, lng: -0.195521 } });
      }
      if (call.url.includes('/autosuggest')) {
        return jsonResponse({ suggestions: [{ words: 'filled.count.soap', nearestPlace: 'Bayswater, London' }] });
      }
      return jsonResponse({
        words: 'filled.count.soap',
        coordinates: { lat: 51.520847, lng: -0.195521 },
        nearestPlace: 'Bayswater, London',
      });
    });

    const toCoords = await runIntegrationNode(
      'app.what3words',
      { operation: 'convertToCoordinates', token: 'w3w-key', words: 'filled.count.soap' },
      fetchImpl,
    );
    expect(toCoords.status).toBe('success');
    const coordsUrl = new URL(calls[0].url);
    expect(coordsUrl.origin + coordsUrl.pathname).toBe('https://api.what3words.com/v3/convert-to-coordinates');
    expect(coordsUrl.searchParams.get('key')).toBe('w3w-key');
    expect(coordsUrl.searchParams.get('words')).toBe('filled.count.soap');
    expect(stepOutput(toCoords, 'app.what3words').output.main?.[0].json.coordinates.lat).toBe(51.520847);

    const toWords = await runIntegrationNode(
      'app.what3words',
      { operation: 'convertTo3wa', token: 'w3w-key', coordinates: '51.520847,-0.195521', language: 'en' },
      fetchImpl,
    );
    expect(toWords.status).toBe('success');
    const wordsUrl = new URL(calls[1].url);
    expect(wordsUrl.pathname).toBe('/v3/convert-to-3wa');
    expect(wordsUrl.searchParams.get('coordinates')).toBe('51.520847,-0.195521');
    expect(wordsUrl.searchParams.get('language')).toBe('en');
    expect(stepOutput(toWords, 'app.what3words').output.main?.[0].json.words).toBe('filled.count.soap');

    const suggest = await runIntegrationNode(
      'app.what3words',
      { operation: 'autosuggest', token: 'w3w-key', input: 'filled.count.soa', focus: '51.52,-0.19' },
      fetchImpl,
    );
    expect(suggest.status).toBe('success');
    const suggestUrl = new URL(calls[2].url);
    expect(suggestUrl.pathname).toBe('/v3/autosuggest');
    expect(suggestUrl.searchParams.get('input')).toBe('filled.count.soa');
    expect(suggestUrl.searchParams.get('focus')).toBe('51.52,-0.19');
    expect(stepOutput(suggest, 'app.what3words').output.main?.[0].json.suggestions[0].words).toBe('filled.count.soap');
  });

  it('Open Charge Map finds charging stations and reference data with a key query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/referencedata')) {
        return jsonResponse({ ConnectionTypes: [{ ID: 1, Title: 'Type 2' }] });
      }
      return jsonResponse([
        { ID: 1, AddressInfo: { Title: 'Station A' } },
        { ID: 2, AddressInfo: { Title: 'Station B' } },
        { ID: 3, AddressInfo: { Title: 'Station C' } },
      ]);
    });

    const pois = await runIntegrationNode(
      'app.openchargemap',
      {
        operation: 'listPois',
        token: 'ocm-key',
        latitude: '51.5074',
        longitude: '-0.1278',
        distance: 10,
        maxResults: 2,
      },
      fetchImpl,
    );
    expect(pois.status).toBe('success');
    const poiUrl = new URL(calls[0].url);
    expect(poiUrl.origin + poiUrl.pathname).toBe('https://api.openchargemap.io/v3/poi');
    expect(poiUrl.searchParams.get('key')).toBe('ocm-key');
    expect(poiUrl.searchParams.get('latitude')).toBe('51.5074');
    expect(poiUrl.searchParams.get('longitude')).toBe('-0.1278');
    expect(poiUrl.searchParams.get('distance')).toBe('10');
    expect(poiUrl.searchParams.get('maxresults')).toBe('2');
    expect(stepOutput(pois, 'app.openchargemap').output.main?.map((item) => item.json.ID)).toEqual([1, 2]);

    const reference = await runIntegrationNode(
      'app.openchargemap',
      { operation: 'referenceData', token: 'ocm-key' },
      fetchImpl,
    );
    expect(reference.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v3/referencedata');
    expect(stepOutput(reference, 'app.openchargemap').output.main?.[0].json.ConnectionTypes[0].Title).toBe('Type 2');
  });

  it('Transitland searches feeds, stops, and routes with an apikey header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/stops')) {
        return jsonResponse({ stops: [{ stop_name: 'Madison Av/E 68 St', stop_id: '400029' }], meta: {} });
      }
      if (call.url.includes('/routes')) {
        return jsonResponse({ routes: [{ route_short_name: 'Red', onestop_id: 'r-9q9-red' }], meta: {} });
      }
      return jsonResponse({ feeds: [{ id: 1, onestop_id: 'f-9q9-bart', name: 'BART' }], meta: {} });
    });

    const feeds = await runIntegrationNode(
      'app.transitland',
      { operation: 'feeds', token: 'tl-key', spec: 'gtfs', search: 'BART' },
      fetchImpl,
    );
    expect(feeds.status).toBe('success');
    const feedsUrl = new URL(calls[0].url);
    expect(feedsUrl.origin + feedsUrl.pathname).toBe('https://transit.land/api/v2/rest/feeds');
    expect(calls[0].headers.apikey).toBe('tl-key');
    expect(feedsUrl.searchParams.get('spec')).toBe('gtfs');
    expect(feedsUrl.searchParams.get('search')).toBe('BART');
    expect(stepOutput(feeds, 'app.transitland').output.main?.[0].json.onestop_id).toBe('f-9q9-bart');

    const stops = await runIntegrationNode(
      'app.transitland',
      {
        operation: 'stops',
        token: 'tl-key',
        search: 'Madison',
        latitude: '37.7792',
        longitude: '-122.4191',
        radius: 300,
      },
      fetchImpl,
    );
    expect(stops.status).toBe('success');
    const stopsUrl = new URL(calls[1].url);
    expect(stopsUrl.pathname).toBe('/api/v2/rest/stops');
    expect(stopsUrl.searchParams.get('search')).toBe('Madison');
    expect(stopsUrl.searchParams.get('lat')).toBe('37.7792');
    expect(stopsUrl.searchParams.get('lon')).toBe('-122.4191');
    expect(stopsUrl.searchParams.get('radius')).toBe('300');
    expect(calls[1].headers.apikey).toBe('tl-key');
    expect(stepOutput(stops, 'app.transitland').output.main?.[0].json.stop_id).toBe('400029');

    const routes = await runIntegrationNode(
      'app.transitland',
      { operation: 'routes', token: 'tl-key', search: 'BART', feedOnestopId: 'f-9q9-bart' },
      fetchImpl,
    );
    expect(routes.status).toBe('success');
    const routesUrl = new URL(calls[2].url);
    expect(routesUrl.pathname).toBe('/api/v2/rest/routes');
    expect(routesUrl.searchParams.get('search')).toBe('BART');
    expect(routesUrl.searchParams.get('feed_onestop_id')).toBe('f-9q9-bart');
    expect(stepOutput(routes, 'app.transitland').output.main?.[0].json.route_short_name).toBe('Red');
  });

  it('asks for the Transitland API key when it is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({ feeds: [] }));
    const execution = await runIntegrationNode('app.transitland', { operation: 'feeds', token: '' }, fetchImpl);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Transitland API key/);
  });
});
