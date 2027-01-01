import { N, S, T } from './base';
import type { IntegrationDef } from './base';

export const LOCAL_EVENTS_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'trustpilot',
    label: 'Trustpilot',
    description: 'Find a business on Trustpilot, read its reviews, and list review categories.',
    icon: 'LifeBuoy',
    accent: 'teal',
    baseUrl: 'https://api.trustpilot.com/v1',
    auth: {
      kind: 'header',
      headerName: 'apikey',
      tokenLabel: 'Trustpilot API key',
      tokenPlaceholder: 'Your API key (Client ID)',
      tokenHelp: 'Find it in Trustpilot Business under Integrations → API → Applications. The public API sends it in the apikey header.',
    },
    aliases: ['reviews', 'ratings', 'trust', 'reputation', 'company', 'feedback'],
    operations: [
      {
        id: 'findBusinessUnit',
        label: 'Find business unit',
        method: 'GET',
        path: '/business-units/find',
        query: { name: 'name' },
        fields: [
          T('name', 'Domain name', 'example.com', {
            required: true,
            help: 'The base domain of the business, without https:// or a page path.',
          }),
        ],
      },
      {
        id: 'listReviews',
        label: 'List reviews',
        method: 'GET',
        path: '/business-units/{businessUnitId}/reviews',
        pathFields: { businessUnitId: 'businessUnitId' },
        query: { page: 'page', perPage: 'perPage' },
        resultKey: 'reviews',
        fields: [
          T('businessUnitId', 'Business unit ID', '', {
            required: true,
            help: 'Copy the id from the Find business unit step.',
          }),
          N('page', 'Page', 1, { help: 'Page of reviews to return. Start at 1.' }),
          N('perPage', 'Reviews per page', 10, { help: 'Use 1 to 100.' }),
        ],
      },
      {
        id: 'listCategories',
        label: 'List categories',
        method: 'GET',
        path: '/categories',
        query: { country: 'country' },
        resultKey: 'categories',
        fields: [
          S(
            'country',
            'Country',
            ['', 'US', 'GB', 'CA', 'AU', 'DE', 'FR', 'DK'],
            '',
            { help: 'Optional two-letter country code for translated category names.' },
          ),
        ],
      },
    ],
  },
  {
    id: 'yelp',
    label: 'Yelp',
    description: 'Search local businesses and read business details and reviews from Yelp.',
    icon: 'ListTodo',
    accent: 'coral',
    baseUrl: 'https://api.yelp.com/v3',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Yelp API key',
      tokenPlaceholder: 'Your Fusion API key',
      tokenHelp: 'Create an app at yelp.com/developers and copy the API Key. Yelp sends it as a Bearer token.',
    },
    aliases: ['local', 'restaurants', 'reviews', 'businesses', 'places'],
    operations: [
      {
        id: 'searchBusinesses',
        label: 'Search businesses',
        method: 'GET',
        path: '/businesses/search',
        query: { term: 'term', location: 'location', limit: 'limit' },
        resultKey: 'businesses',
        fields: [
          T('term', 'Search term', 'coffee', { help: 'What to search for, such as coffee or plumber.' }),
          T('location', 'Location', 'San Francisco, CA', {
            required: true,
            help: 'City, address, or postal code to search near.',
          }),
          N('limit', 'Results to return', 10, { help: 'Use 1 to 50.' }),
        ],
      },
      {
        id: 'getBusiness',
        label: 'Get business',
        method: 'GET',
        path: '/businesses/{businessId}',
        pathFields: { businessId: 'businessId' },
        fields: [
          T('businessId', 'Business ID', 'Yelp business ID', {
            required: true,
            help: 'Copy the id from a Search businesses result.',
          }),
        ],
      },
      {
        id: 'listReviews',
        label: 'List reviews',
        method: 'GET',
        path: '/businesses/{businessId}/reviews',
        pathFields: { businessId: 'businessId' },
        resultKey: 'reviews',
        fields: [
          T('businessId', 'Business ID', '', {
            required: true,
            help: 'Copy the id from a Search businesses result.',
          }),
        ],
      },
    ],
  },
  {
    id: 'foursquare',
    label: 'Foursquare Places',
    description: 'Search places, read place details, and list photos with the Foursquare Places API.',
    icon: 'Globe',
    accent: 'iris',
    baseUrl: 'https://places-api.foursquare.com',
    headers: { 'X-Places-Api-Version': '2025-06-17' },
    auth: {
      kind: 'bearer',
      tokenLabel: 'Foursquare service key',
      tokenPlaceholder: 'fsq3…',
      tokenHelp: 'Create a service key in the Foursquare Developer Console. The current Places API sends it as a Bearer token.',
    },
    aliases: ['places', 'local', 'venues', 'nearby', 'search', 'poi'],
    operations: [
      {
        id: 'searchPlaces',
        label: 'Search places',
        method: 'GET',
        path: '/places/search',
        query: { query: 'query', near: 'near', limit: 'limit' },
        resultKey: 'results',
        fields: [
          T('query', 'Search text', 'coffee', { help: 'What kind of place to look for.' }),
          T('near', 'Near', 'Chicago, IL', {
            required: true,
            help: 'City, address, or postal code to search near.',
          }),
          N('limit', 'Results to return', 10, { help: 'Use 1 to 50.' }),
        ],
      },
      {
        id: 'getPlace',
        label: 'Get place details',
        method: 'GET',
        path: '/places/{fsqPlaceId}',
        pathFields: { fsqPlaceId: 'fsqPlaceId' },
        fields: [
          T('fsqPlaceId', 'Place ID', '', {
            required: true,
            help: 'Copy the fsq_place_id from a Search places result.',
          }),
        ],
      },
      {
        id: 'getPlacePhotos',
        label: 'Get place photos',
        method: 'GET',
        path: '/places/{fsqPlaceId}/photos',
        pathFields: { fsqPlaceId: 'fsqPlaceId' },
        query: { limit: 'limit' },
        emitArray: true,
        fields: [
          T('fsqPlaceId', 'Place ID', '', {
            required: true,
            help: 'Copy the fsq_place_id from a Search places result.',
          }),
          N('limit', 'Photos to return', 10, { help: 'Use 1 to 50.' }),
        ],
      },
    ],
  },
  {
    id: 'openbrewerydb',
    label: 'Open Brewery DB',
    description: 'Browse and look up breweries, cideries, and brewpubs with no API key.',
    icon: 'Table',
    accent: 'amber',
    baseUrl: 'https://api.openbrewerydb.org/v1',
    auth: { kind: 'none' },
    aliases: ['breweries', 'beer', 'local', 'directory', 'places'],
    operations: [
      {
        id: 'listBreweries',
        label: 'List breweries',
        method: 'GET',
        path: '/breweries',
        query: { by_city: 'city', by_state: 'state', per_page: 'perPage' },
        emitArray: true,
        fields: [
          T('city', 'City', '', { help: 'Optional city filter, for example Portland.' }),
          T('state', 'State or region', '', { help: 'Optional state or region filter.' }),
          N('perPage', 'Results to return', 10, { help: 'Use 1 to 200.' }),
        ],
      },
      {
        id: 'getBrewery',
        label: 'Get brewery',
        method: 'GET',
        path: '/breweries/{breweryId}',
        pathFields: { breweryId: 'breweryId' },
        fields: [
          T('breweryId', 'Brewery ID', '', {
            required: true,
            help: 'Copy the id from a List breweries result.',
          }),
        ],
      },
      {
        id: 'meta',
        label: 'Get brewery totals',
        method: 'GET',
        path: '/breweries/meta',
      },
    ],
  },
  {
    id: 'besttime',
    label: 'BestTime',
    description: 'Forecast how busy a venue is by hour with BestTime foot-traffic data.',
    icon: 'Clock3',
    accent: 'teal',
    baseUrl: 'https://besttime.app/api/v1',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'BestTime private key', '', {
        placeholder: 'pri_…',
        help: 'Create a key set in BestTime account settings. The private key creates new forecasts and is sent as the api_key_private query parameter.',
      }),
      T('publicToken', 'BestTime public key', '', {
        placeholder: 'pub_…',
        help: 'Used to read forecasts that already exist, sent as api_key_public.',
      }),
    ],
    aliases: ['foot traffic', 'busy', 'popular times', 'venue', 'forecast', 'local'],
    operations: [
      {
        id: 'createForecast',
        label: 'Create venue forecast',
        method: 'POST',
        path: '/forecasts',
        query: { api_key_private: 'token', venue_name: 'venueName', venue_address: 'venueAddress' },
        fields: [
          T('venueName', 'Venue name', 'Empire State Building', {
            required: true,
            help: 'Name of the place to forecast.',
          }),
          T('venueAddress', 'Venue address', '20 W 34th St, New York, NY 10001', {
            required: true,
            help: 'Full street address so BestTime can find the right venue.',
          }),
        ],
      },
      {
        id: 'dayRaw',
        label: 'Get hourly busyness for a day',
        method: 'GET',
        path: '/forecasts/day/raw',
        query: { api_key_public: 'publicToken', venue_id: 'venueId', day_int: 'dayInt' },
        fields: [
          T('venueId', 'Venue ID', '', {
            required: true,
            help: 'The venue_id returned by Create venue forecast.',
          }),
          N('dayInt', 'Day of week', 0, { help: '0 is Monday, 1 is Tuesday, and so on to 6 for Sunday.' }),
        ],
      },
      {
        id: 'weekForecast',
        label: 'Get weekly forecast',
        method: 'GET',
        path: '/forecasts/week',
        query: { api_key_public: 'publicToken', venue_id: 'venueId' },
        fields: [
          T('venueId', 'Venue ID', '', {
            required: true,
            help: 'The venue_id returned by Create venue forecast.',
          }),
        ],
      },
    ],
  },
  {
    id: 'seatgeek',
    label: 'SeatGeek',
    description: 'Search live events, performers, and venues with the SeatGeek Platform API.',
    icon: 'CalendarRange',
    accent: 'rose',
    baseUrl: 'https://api.seatgeek.com/2',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'SeatGeek client ID', '', {
        placeholder: 'Your client_id',
        help: 'Create an app at seatgeek.com/account/develop and copy the client ID. It is sent as the client_id query parameter.',
      }),
    ],
    aliases: ['events', 'tickets', 'concerts', 'sports', 'venues', 'performers'],
    operations: [
      {
        id: 'searchEvents',
        label: 'Search events',
        method: 'GET',
        path: '/events',
        query: { client_id: 'token', q: 'query', 'per_page': 'perPage' },
        resultKey: 'events',
        fields: [
          T('query', 'Search text', 'concert', { help: 'Event, artist, team, or venue text to look for.' }),
          N('perPage', 'Results to return', 10, { help: 'Use 1 to 100.' }),
        ],
      },
      {
        id: 'searchPerformers',
        label: 'Search performers',
        method: 'GET',
        path: '/performers',
        query: { client_id: 'token', q: 'query', 'per_page': 'perPage' },
        resultKey: 'performers',
        fields: [
          T('query', 'Search text', 'comedy', { help: 'Performer or team name to search for.' }),
          N('perPage', 'Results to return', 10, { help: 'Use 1 to 100.' }),
        ],
      },
      {
        id: 'searchVenues',
        label: 'Search venues',
        method: 'GET',
        path: '/venues',
        query: { client_id: 'token', q: 'query', 'per_page': 'perPage' },
        resultKey: 'venues',
        fields: [
          T('query', 'Search text', 'arena', { help: 'Venue name or city to search for.' }),
          N('perPage', 'Results to return', 10, { help: 'Use 1 to 100.' }),
        ],
      },
    ],
  },
  {
    id: 'ticketmaster',
    label: 'Ticketmaster',
    description: 'Search Ticketmaster events, attractions, and venues by keyword, city, or date.',
    icon: 'CalendarDays',
    accent: 'coral',
    baseUrl: 'https://app.ticketmaster.com/discovery/v2',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Ticketmaster API key', '', {
        placeholder: 'Consumer Key',
        help: 'Register at developer.ticketmaster.com and copy the Consumer Key from your default app. It is sent as the apikey query parameter.',
      }),
    ],
    aliases: ['events', 'tickets', 'concerts', 'sports', 'venues', 'attractions'],
    operations: [
      {
        id: 'searchEvents',
        label: 'Search events',
        method: 'GET',
        path: '/events.json',
        query: { apikey: 'token', keyword: 'keyword', city: 'city', size: 'size', page: 'page' },
        resultKey: '_embedded.events',
        fields: [
          T('keyword', 'Keyword', 'concert', { help: 'Words to match in the event name.' }),
          T('city', 'City', '', { help: 'Optional city to narrow the search.' }),
          N('size', 'Results per page', 10, { help: 'Use 1 to 200.' }),
          N('page', 'Page', 0, { help: 'Page number starting at 0.' }),
        ],
      },
      {
        id: 'searchAttractions',
        label: 'Search attractions',
        method: 'GET',
        path: '/attractions.json',
        query: { apikey: 'token', keyword: 'keyword', size: 'size' },
        resultKey: '_embedded.attractions',
        fields: [
          T('keyword', 'Keyword', 'comedy', { help: 'Artist, team, or attraction name to search for.' }),
          N('size', 'Results per page', 10, { help: 'Use 1 to 200.' }),
        ],
      },
      {
        id: 'searchVenues',
        label: 'Search venues',
        method: 'GET',
        path: '/venues.json',
        query: { apikey: 'token', keyword: 'keyword', city: 'city', size: 'size' },
        resultKey: '_embedded.venues',
        fields: [
          T('keyword', 'Keyword', 'arena', { help: 'Venue name to search for.' }),
          T('city', 'City', '', { help: 'Optional city to narrow the search.' }),
          N('size', 'Results per page', 10, { help: 'Use 1 to 200.' }),
        ],
      },
    ],
  },
  {
    id: 'bandsintown',
    label: 'Bandsintown',
    description: 'Read artist profiles and upcoming tour dates from the Bandsintown API.',
    icon: 'Video',
    accent: 'iris',
    baseUrl: 'https://rest.bandsintown.com',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Bandsintown app ID', '', {
        placeholder: 'Your app_id',
        help: 'Get an app ID from Bandsintown for Artists under Settings → General → API Key, or through their partner program. It is sent as the app_id query parameter.',
      }),
    ],
    aliases: ['concerts', 'tour', 'music', 'events', 'artists'],
    operations: [
      {
        id: 'getArtist',
        label: 'Get artist',
        method: 'GET',
        path: '/artists/{artistName}',
        pathFields: { artistName: 'artistName' },
        query: { app_id: 'token' },
        fields: [
          T('artistName', 'Artist name', 'Taylor Swift', {
            required: true,
            help: 'Artist name as it appears on Bandsintown.',
          }),
        ],
      },
      {
        id: 'getArtistEvents',
        label: 'Get artist events',
        method: 'GET',
        path: '/artists/{artistName}/events',
        pathFields: { artistName: 'artistName' },
        query: { app_id: 'token', date: 'date' },
        emitArray: true,
        fields: [
          T('artistName', 'Artist name', 'Taylor Swift', {
            required: true,
            help: 'Artist name as it appears on Bandsintown.',
          }),
          S('date', 'Which events', ['upcoming', 'past', 'all'], 'upcoming', {
            help: 'Choose upcoming, past, or all events.',
          }),
        ],
      },
    ],
  },
];
