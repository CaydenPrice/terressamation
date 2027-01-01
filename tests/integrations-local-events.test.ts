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
    id: 'wf_local_events',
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

describe('local and events integrations', () => {
  it('Trustpilot finds a business, lists reviews, and lists categories with the apikey header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/business-units/find')) {
        return jsonResponse({ id: 'bu-1', displayName: 'Example', trustScore: 4.5 });
      }
      if (call.url.includes('/reviews')) {
        return jsonResponse({ reviews: [{ id: 'r1', stars: 5 }, { id: 'r2', stars: 4 }] });
      }
      return jsonResponse({ categories: [{ id: 'cat1', displayName: 'Shopping' }] });
    });

    const find = await runIntegrationNode(
      'app.trustpilot',
      { operation: 'findBusinessUnit', token: 'tp-key', name: 'example.com' },
      fetchImpl,
    );
    expect(find.status).toBe('success');
    const findUrl = new URL(calls[0].url);
    expect(findUrl.origin + findUrl.pathname).toBe('https://api.trustpilot.com/v1/business-units/find');
    expect(findUrl.searchParams.get('name')).toBe('example.com');
    expect(calls[0].headers.apikey).toBe('tp-key');
    expect(stepOutput(find, 'app.trustpilot').output.main?.[0].json.id).toBe('bu-1');

    const reviews = await runIntegrationNode(
      'app.trustpilot',
      { operation: 'listReviews', token: 'tp-key', businessUnitId: 'bu-1', page: 2, perPage: 5 },
      fetchImpl,
    );
    expect(reviews.status).toBe('success');
    const reviewUrl = new URL(calls[1].url);
    expect(reviewUrl.pathname).toBe('/v1/business-units/bu-1/reviews');
    expect(reviewUrl.searchParams.get('page')).toBe('2');
    expect(reviewUrl.searchParams.get('perPage')).toBe('5');
    expect(stepOutput(reviews, 'app.trustpilot').output.main?.map((item) => item.json.id)).toEqual(['r1', 'r2']);

    const categories = await runIntegrationNode(
      'app.trustpilot',
      { operation: 'listCategories', token: 'tp-key', country: 'US' },
      fetchImpl,
    );
    expect(categories.status).toBe('success');
    const categoriesUrl = new URL(calls[2].url);
    expect(categoriesUrl.pathname).toBe('/v1/categories');
    expect(categoriesUrl.searchParams.get('country')).toBe('US');
    expect(stepOutput(categories, 'app.trustpilot').output.main?.[0].json.displayName).toBe('Shopping');
  });

  it('Yelp searches businesses, gets a business, and lists its reviews with bearer auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/businesses/search')) {
        return jsonResponse({ businesses: [{ id: 'b1', name: 'Cafe One' }, { id: 'b2', name: 'Cafe Two' }] });
      }
      if (call.url.includes('/reviews')) {
        return jsonResponse({ reviews: [{ id: 'rev1', rating: 5, text: 'Great' }] });
      }
      return jsonResponse({ id: 'b1', name: 'Cafe One', rating: 4.6 });
    });

    const search = await runIntegrationNode(
      'app.yelp',
      { operation: 'searchBusinesses', token: 'yelp-key', term: 'coffee', location: 'San Francisco, CA', limit: 5 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.yelp.com/v3/businesses/search');
    expect(searchUrl.searchParams.get('term')).toBe('coffee');
    expect(searchUrl.searchParams.get('location')).toBe('San Francisco, CA');
    expect(searchUrl.searchParams.get('limit')).toBe('5');
    expect(calls[0].headers.authorization).toBe('Bearer yelp-key');
    expect(stepOutput(search, 'app.yelp').output.main?.map((item) => item.json.name)).toEqual(['Cafe One', 'Cafe Two']);

    const business = await runIntegrationNode(
      'app.yelp',
      { operation: 'getBusiness', token: 'yelp-key', businessId: 'b1' },
      fetchImpl,
    );
    expect(business.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v3/businesses/b1');
    expect(stepOutput(business, 'app.yelp').output.main?.[0].json.name).toBe('Cafe One');

    const reviews = await runIntegrationNode(
      'app.yelp',
      { operation: 'listReviews', token: 'yelp-key', businessId: 'b1' },
      fetchImpl,
    );
    expect(reviews.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v3/businesses/b1/reviews');
    expect(stepOutput(reviews, 'app.yelp').output.main?.[0].json.text).toBe('Great');
  });

  it('Foursquare searches places, reads details, and lists photos with the Bearer service key and API version header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/photos')) {
        return jsonResponse([{ id: 'p1' }, { id: 'p2' }]);
      }
      if (call.url.includes('/places/search')) {
        return jsonResponse({ results: [{ fsq_place_id: 'fsq1', name: 'Coffee Shop' }] });
      }
      return jsonResponse({ fsq_place_id: 'fsq1', name: 'Coffee Shop', latitude: 41.88 });
    });

    const search = await runIntegrationNode(
      'app.foursquare',
      { operation: 'searchPlaces', token: 'fsq-key', query: 'coffee', near: 'Chicago, IL', limit: 3 },
      fetchImpl,
    );
    expect(search.status).toBe('success');
    const searchUrl = new URL(calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://places-api.foursquare.com/places/search');
    expect(searchUrl.searchParams.get('query')).toBe('coffee');
    expect(searchUrl.searchParams.get('near')).toBe('Chicago, IL');
    expect(searchUrl.searchParams.get('limit')).toBe('3');
    expect(calls[0].headers.authorization).toBe('Bearer fsq-key');
    expect(calls[0].headers['x-places-api-version']).toBe('2025-06-17');
    expect(stepOutput(search, 'app.foursquare').output.main?.[0].json.name).toBe('Coffee Shop');

    const place = await runIntegrationNode(
      'app.foursquare',
      { operation: 'getPlace', token: 'fsq-key', fsqPlaceId: 'fsq1' },
      fetchImpl,
    );
    expect(place.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/places/fsq1');
    expect(stepOutput(place, 'app.foursquare').output.main?.[0].json.latitude).toBe(41.88);

    const photos = await runIntegrationNode(
      'app.foursquare',
      { operation: 'getPlacePhotos', token: 'fsq-key', fsqPlaceId: 'fsq1', limit: 2 },
      fetchImpl,
    );
    expect(photos.status).toBe('success');
    const photoUrl = new URL(calls[2].url);
    expect(photoUrl.pathname).toBe('/places/fsq1/photos');
    expect(photoUrl.searchParams.get('limit')).toBe('2');
    expect(stepOutput(photos, 'app.foursquare').output.main?.map((item) => item.json.id)).toEqual(['p1', 'p2']);
  });

  it('Open Brewery DB lists, gets, and reads totals without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/breweries/meta')) return jsonResponse({ total: 11959, by_state: { Oregon: 300 } });
      if (call.url.includes('/breweries/')) return jsonResponse({ id: 'brew-1', name: 'Hops House', city: 'Portland' });
      return jsonResponse([
        { id: 'brew-1', name: 'Hops House' },
        { id: 'brew-2', name: 'Malt Mill' },
      ]);
    });

    const list = await runIntegrationNode(
      'app.openbrewerydb',
      { operation: 'listBreweries', city: 'Portland', state: 'Oregon', perPage: 2 },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.openbrewerydb.org/v1/breweries');
    expect(listUrl.searchParams.get('by_city')).toBe('Portland');
    expect(listUrl.searchParams.get('by_state')).toBe('Oregon');
    expect(listUrl.searchParams.get('per_page')).toBe('2');
    expect(stepOutput(list, 'app.openbrewerydb').output.main?.map((item) => item.json.id)).toEqual(['brew-1', 'brew-2']);

    const get = await runIntegrationNode(
      'app.openbrewerydb',
      { operation: 'getBrewery', breweryId: 'brew-1' },
      fetchImpl,
    );
    expect(get.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v1/breweries/brew-1');
    expect(stepOutput(get, 'app.openbrewerydb').output.main?.[0].json.city).toBe('Portland');

    const meta = await runIntegrationNode('app.openbrewerydb', { operation: 'meta' }, fetchImpl);
    expect(meta.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v1/breweries/meta');
    expect(stepOutput(meta, 'app.openbrewerydb').output.main?.[0].json.total).toBe(11959);
  });

  it('BestTime creates a forecast and reads day and week data with the right keys', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/forecasts/day/raw')) {
        return jsonResponse({ status: 'OK', analysis: { day_info: { day_int: 2 }, day_raw: [10, 25] } });
      }
      if (call.url.includes('/forecasts/week')) {
        return jsonResponse({ status: 'OK', analysis: [{ day_info: { day_int: 0 } }] });
      }
      return jsonResponse({ status: 'OK', venue_info: { venue_id: 'ven-1', venue_name: 'Empire State Building' } });
    });

    const create = await runIntegrationNode(
      'app.besttime',
      {
        operation: 'createForecast',
        token: 'pri-key',
        venueName: 'Empire State Building',
        venueAddress: '20 W 34th St, New York, NY 10001',
      },
      fetchImpl,
    );
    expect(create.status).toBe('success');
    const createUrl = new URL(calls[0].url);
    expect(createUrl.origin + createUrl.pathname).toBe('https://besttime.app/api/v1/forecasts');
    expect(calls[0].method).toBe('POST');
    expect(createUrl.searchParams.get('api_key_private')).toBe('pri-key');
    expect(createUrl.searchParams.get('venue_name')).toBe('Empire State Building');
    expect(createUrl.searchParams.get('venue_address')).toBe('20 W 34th St, New York, NY 10001');
    expect(stepOutput(create, 'app.besttime').output.main?.[0].json.venue_info.venue_id).toBe('ven-1');

    const day = await runIntegrationNode(
      'app.besttime',
      { operation: 'dayRaw', publicToken: 'pub-key', venueId: 'ven-1', dayInt: 2 },
      fetchImpl,
    );
    expect(day.status).toBe('success');
    const dayUrl = new URL(calls[1].url);
    expect(dayUrl.pathname).toBe('/api/v1/forecasts/day/raw');
    expect(dayUrl.searchParams.get('api_key_public')).toBe('pub-key');
    expect(dayUrl.searchParams.get('venue_id')).toBe('ven-1');
    expect(dayUrl.searchParams.get('day_int')).toBe('2');

    const week = await runIntegrationNode(
      'app.besttime',
      { operation: 'weekForecast', publicToken: 'pub-key', venueId: 'ven-1' },
      fetchImpl,
    );
    expect(week.status).toBe('success');
    const weekUrl = new URL(calls[2].url);
    expect(weekUrl.pathname).toBe('/api/v1/forecasts/week');
    expect(weekUrl.searchParams.get('api_key_public')).toBe('pub-key');
    expect(stepOutput(week, 'app.besttime').output.main?.[0].json.status).toBe('OK');
  });

  it('SeatGeek searches events, performers, and venues with client_id', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/performers')) {
        return jsonResponse({ performers: [{ id: 1, name: 'Performer One' }] });
      }
      if (call.url.includes('/venues')) {
        return jsonResponse({ venues: [{ id: 2, name: 'Venue One' }] });
      }
      return jsonResponse({ events: [{ id: 3, title: 'Event One' }] });
    });

    const events = await runIntegrationNode(
      'app.seatgeek',
      { operation: 'searchEvents', token: 'sg-client', query: 'concert', perPage: 5 },
      fetchImpl,
    );
    expect(events.status).toBe('success');
    const eventsUrl = new URL(calls[0].url);
    expect(eventsUrl.origin + eventsUrl.pathname).toBe('https://api.seatgeek.com/2/events');
    expect(eventsUrl.searchParams.get('client_id')).toBe('sg-client');
    expect(eventsUrl.searchParams.get('q')).toBe('concert');
    expect(eventsUrl.searchParams.get('per_page')).toBe('5');
    expect(stepOutput(events, 'app.seatgeek').output.main?.[0].json.title).toBe('Event One');

    const performers = await runIntegrationNode(
      'app.seatgeek',
      { operation: 'searchPerformers', token: 'sg-client', query: 'comedy', perPage: 10 },
      fetchImpl,
    );
    expect(performers.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/2/performers');
    expect(stepOutput(performers, 'app.seatgeek').output.main?.[0].json.name).toBe('Performer One');

    const venues = await runIntegrationNode(
      'app.seatgeek',
      { operation: 'searchVenues', token: 'sg-client', query: 'arena', perPage: 10 },
      fetchImpl,
    );
    expect(venues.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/2/venues');
    expect(stepOutput(venues, 'app.seatgeek').output.main?.[0].json.name).toBe('Venue One');
  });

  it('Ticketmaster searches events, attractions, and venues with apikey', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/attractions.json')) {
        return jsonResponse({ _embedded: { attractions: [{ id: 'a1', name: 'Attraction One' }] } });
      }
      if (call.url.includes('/venues.json')) {
        return jsonResponse({ _embedded: { venues: [{ id: 'v1', name: 'Venue One' }] } });
      }
      return jsonResponse({ _embedded: { events: [{ id: 'e1', name: 'Event One' }] } });
    });

    const events = await runIntegrationNode(
      'app.ticketmaster',
      { operation: 'searchEvents', token: 'tm-key', keyword: 'concert', city: 'Chicago', size: 5, page: 1 },
      fetchImpl,
    );
    expect(events.status).toBe('success');
    const eventsUrl = new URL(calls[0].url);
    expect(eventsUrl.origin + eventsUrl.pathname).toBe('https://app.ticketmaster.com/discovery/v2/events.json');
    expect(eventsUrl.searchParams.get('apikey')).toBe('tm-key');
    expect(eventsUrl.searchParams.get('keyword')).toBe('concert');
    expect(eventsUrl.searchParams.get('city')).toBe('Chicago');
    expect(eventsUrl.searchParams.get('size')).toBe('5');
    expect(eventsUrl.searchParams.get('page')).toBe('1');
    expect(stepOutput(events, 'app.ticketmaster').output.main?.[0].json.name).toBe('Event One');

    const attractions = await runIntegrationNode(
      'app.ticketmaster',
      { operation: 'searchAttractions', token: 'tm-key', keyword: 'comedy', size: 5 },
      fetchImpl,
    );
    expect(attractions.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/discovery/v2/attractions.json');
    expect(stepOutput(attractions, 'app.ticketmaster').output.main?.[0].json.name).toBe('Attraction One');

    const venues = await runIntegrationNode(
      'app.ticketmaster',
      { operation: 'searchVenues', token: 'tm-key', keyword: 'arena', city: 'Chicago', size: 5 },
      fetchImpl,
    );
    expect(venues.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/discovery/v2/venues.json');
    expect(stepOutput(venues, 'app.ticketmaster').output.main?.[0].json.name).toBe('Venue One');
  });

  it('Bandsintown gets an artist and lists events with app_id', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/events')) {
        return jsonResponse([
          { id: 'ev1', title: 'Show One', datetime: '2027-05-01T20:00:00' },
          { id: 'ev2', title: 'Show Two', datetime: '2027-06-01T20:00:00' },
        ]);
      }
      return jsonResponse({ name: 'Taylor Swift', url: 'https://www.bandsintown.com/a/1', tracker_count: 100 });
    });

    const artist = await runIntegrationNode(
      'app.bandsintown',
      { operation: 'getArtist', token: 'bit-app', artistName: 'Taylor Swift' },
      fetchImpl,
    );
    expect(artist.status).toBe('success');
    const artistUrl = new URL(calls[0].url);
    expect(artistUrl.origin + artistUrl.pathname).toBe('https://rest.bandsintown.com/artists/Taylor%20Swift');
    expect(artistUrl.searchParams.get('app_id')).toBe('bit-app');
    expect(stepOutput(artist, 'app.bandsintown').output.main?.[0].json.name).toBe('Taylor Swift');

    const events = await runIntegrationNode(
      'app.bandsintown',
      { operation: 'getArtistEvents', token: 'bit-app', artistName: 'Taylor Swift', date: 'upcoming' },
      fetchImpl,
    );
    expect(events.status).toBe('success');
    const eventsUrl = new URL(calls[1].url);
    expect(eventsUrl.pathname).toBe('/artists/Taylor%20Swift/events');
    expect(eventsUrl.searchParams.get('app_id')).toBe('bit-app');
    expect(eventsUrl.searchParams.get('date')).toBe('upcoming');
    expect(stepOutput(events, 'app.bandsintown').output.main?.map((item) => item.json.title)).toEqual([
      'Show One',
      'Show Two',
    ]);
  });
});
