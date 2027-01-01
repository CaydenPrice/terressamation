import { N, T } from './base';
import type { IntegrationDef } from './base';

export const TRAVEL_TRANSPORT_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'aviationstack',
    label: 'AviationStack',
    description: 'Track real-time flights and look up airports, airlines, and routes with AviationStack.',
    icon: 'Send',
    accent: 'cyan',
    baseUrl: 'https://api.aviationstack.com/v1',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'API access key', '', {
        required: true,
        placeholder: 'your aviationstack access key',
        help: 'Create a free key at aviationstack.com and paste the access key here.',
      }),
      N('limit', 'Max results', 10, { help: 'How many records to return. The free plan allows small limits.' }),
      N('offset', 'Offset', 0, { help: 'How many records to skip. Use 0 for the first page.' }),
    ],
    aliases: ['flights', 'flight status', 'airline', 'airport', 'aviation', 'track flight'],
    operations: [
      {
        id: 'flights',
        label: 'List flights',
        method: 'GET',
        path: '/flights',
        query: {
          access_key: 'token',
          limit: 'limit',
          offset: 'offset',
          flight_iata: 'flightIata',
          dep_iata: 'depIata',
          arr_iata: 'arrIata',
        },
        resultKey: 'data',
        sliceField: 'limit',
        fields: [
          T('flightIata', 'Flight IATA (optional)', '', {
            placeholder: 'AA100',
            help: 'Filter by flight number, for example AA100. Leave blank to list many flights.',
          }),
          T('depIata', 'Departure airport (optional)', '', {
            placeholder: 'JFK',
            help: 'Three-letter departure airport code, for example JFK.',
          }),
          T('arrIata', 'Arrival airport (optional)', '', {
            placeholder: 'LAX',
            help: 'Three-letter arrival airport code, for example LAX.',
          }),
        ],
      },
      {
        id: 'airports',
        label: 'List airports',
        method: 'GET',
        path: '/airports',
        query: { access_key: 'token', limit: 'limit', offset: 'offset', search: 'search' },
        resultKey: 'data',
        sliceField: 'limit',
        fields: [
          T('search', 'Search (optional)', '', {
            placeholder: 'Kennedy',
            help: 'Part of an airport name or code. Leave blank to list airports.',
          }),
        ],
      },
      {
        id: 'airlines',
        label: 'List airlines',
        method: 'GET',
        path: '/airlines',
        query: { access_key: 'token', limit: 'limit', offset: 'offset', search: 'search' },
        resultKey: 'data',
        sliceField: 'limit',
        fields: [
          T('search', 'Search (optional)', '', {
            placeholder: 'Delta',
            help: 'Part of an airline name or code. Leave blank to list airlines.',
          }),
        ],
      },
      {
        id: 'routes',
        label: 'List routes',
        method: 'GET',
        path: '/routes',
        query: {
          access_key: 'token',
          limit: 'limit',
          offset: 'offset',
          dep_iata: 'depIata',
          arr_iata: 'arrIata',
        },
        resultKey: 'data',
        sliceField: 'limit',
        fields: [
          T('depIata', 'Departure airport (optional)', '', {
            placeholder: 'JFK',
            help: 'Three-letter departure airport code, for example JFK.',
          }),
          T('arrIata', 'Arrival airport (optional)', '', {
            placeholder: 'LAX',
            help: 'Three-letter arrival airport code, for example LAX.',
          }),
        ],
      },
    ],
  },
  {
    id: 'opensky',
    label: 'OpenSky Network',
    description: 'Read live aircraft positions and flight history from the free OpenSky Network API.',
    icon: 'Globe',
    accent: 'teal',
    baseUrl: 'https://opensky-network.org/api',
    auth: { kind: 'none' },
    aliases: ['ads-b', 'flight radar', 'aircraft', 'plane tracker', 'opensky'],
    operations: [
      {
        id: 'states',
        label: 'Live aircraft states',
        method: 'GET',
        path: '/states/all',
        query: {
          lamin: 'lamin',
          lamax: 'lamax',
          lomin: 'lomin',
          lomax: 'lomax',
        },
        fields: [
          T('lamin', 'South latitude (optional)', '', {
            placeholder: '45.8',
            help: 'Southern edge of the map area. Fill all four bounds or leave all four blank.',
          }),
          T('lamax', 'North latitude (optional)', '', {
            placeholder: '47.9',
            help: 'Northern edge of the map area.',
          }),
          T('lomin', 'West longitude (optional)', '', {
            placeholder: '5.9',
            help: 'Western edge of the map area.',
          }),
          T('lomax', 'East longitude (optional)', '', {
            placeholder: '10.5',
            help: 'Eastern edge of the map area.',
          }),
        ],
      },
      {
        id: 'aircraftFlights',
        label: 'Flights by aircraft',
        method: 'GET',
        path: '/flights/aircraft',
        query: { icao24: 'icao24', begin: 'begin', end: 'end' },
        emitArray: true,
        fields: [
          T('icao24', 'Aircraft ICAO24 code', '', {
            required: true,
            placeholder: '3c6444',
            help: 'Six-character hex code from the aircraft transponder.',
          }),
          T('begin', 'Start time (Unix seconds)', '', {
            required: true,
            placeholder: '1704067200',
            help: 'Start of the time range as Unix seconds, for example 2024-01-01 is 1704067200.',
          }),
          T('end', 'End time (Unix seconds)', '', {
            required: true,
            placeholder: '1704153600',
            help: 'End of the time range as Unix seconds. Keep ranges short.',
          }),
        ],
      },
      {
        id: 'arrivals',
        label: 'Arrivals at airport',
        method: 'GET',
        path: '/flights/arrival',
        query: { airport: 'airport', begin: 'begin', end: 'end' },
        emitArray: true,
        fields: [
          T('airport', 'Airport ICAO code', '', {
            required: true,
            placeholder: 'EDDF',
            help: 'Four-letter ICAO airport code, for example EDDF.',
          }),
          T('begin', 'Start time (Unix seconds)', '', {
            required: true,
            placeholder: '1704067200',
            help: 'Start of the time range as Unix seconds, for example 2024-01-01 is 1704067200.',
          }),
          T('end', 'End time (Unix seconds)', '', {
            required: true,
            placeholder: '1704153600',
            help: 'End of the time range as Unix seconds. Keep ranges short.',
          }),
        ],
      },
    ],
  },
  {
    id: 'aviationweather',
    label: 'Aviation Weather',
    description:
      'Read METAR observations and TAF forecasts from the free NOAA Aviation Weather Center API. No key is needed. NOAA may block browser cross-origin requests, so use the server edition if a browser call fails.',
    icon: 'CloudSun',
    accent: 'amber',
    baseUrl: 'https://aviationweather.gov/api/data',
    auth: { kind: 'none' },
    aliases: ['metar', 'taf', 'noaa', 'aviation weather', 'pilot weather'],
    operations: [
      {
        id: 'metar',
        label: 'Get METAR reports',
        method: 'GET',
        path: '/metar',
        queryFixed: { format: 'json' },
        query: { ids: 'ids', hours: 'hours' },
        emitArray: true,
        fields: [
          T('ids', 'Station IDs', 'KMCI', {
            required: true,
            placeholder: 'KMCI,KORD',
            help: 'ICAO station codes separated by commas, for example KMCI,KORD.',
          }),
          N('hours', 'Hours back', 2, { help: 'How many hours of reports to return.' }),
        ],
      },
      {
        id: 'taf',
        label: 'Get TAF forecasts',
        method: 'GET',
        path: '/taf',
        queryFixed: { format: 'json' },
        query: { ids: 'ids' },
        emitArray: true,
        fields: [
          T('ids', 'Station IDs', 'KMCI', {
            required: true,
            placeholder: 'KMCI,KORD',
            help: 'ICAO station codes separated by commas, for example KMCI,KORD.',
          }),
        ],
      },
    ],
  },
  {
    id: 'adsbdb',
    label: 'ADSBDB',
    description:
      'Look up aircraft details and flight routes by registration, Mode-S hex code, or callsign. No API key is needed.',
    icon: 'Cloud',
    accent: 'iris',
    baseUrl: 'https://api.adsbdb.com/v0',
    auth: { kind: 'none' },
    aliases: ['aircraft', 'flight route', 'callsign', 'plane lookup', 'adsb'],
    operations: [
      {
        id: 'aircraft',
        label: 'Look up aircraft',
        method: 'GET',
        path: '/aircraft/{aircraft}',
        pathFields: { aircraft: 'aircraft' },
        query: { callsign: 'withCallsign' },
        resultKey: 'response.aircraft',
        fields: [
          T('aircraft', 'Registration or Mode-S hex', 'G-EUUU', {
            required: true,
            placeholder: 'G-EUUU',
            help: 'Aircraft registration (for example G-EUUU) or Mode-S hex code (for example 4009F4).',
          }),
          T('withCallsign', 'Callsign to include (optional)', '', {
            placeholder: 'BAW123',
            help: 'Add a callsign to also get the current flight route in the response.',
          }),
        ],
      },
      {
        id: 'callsign',
        label: 'Look up flight route by callsign',
        method: 'GET',
        path: '/callsign/{callsign}',
        pathFields: { callsign: 'callsign' },
        resultKey: 'response.flightroute',
        fields: [
          T('callsign', 'Callsign (ICAO or IATA)', 'BAW123', {
            required: true,
            placeholder: 'BAW123',
            help: 'Flight callsign, for example BAW123 or BA123.',
          }),
        ],
      },
    ],
  },
  {
    id: 'tomtom',
    label: 'TomTom Maps',
    description: 'Geocode addresses, reverse geocode coordinates, and plan routes with the TomTom Maps API.',
    icon: 'Globe',
    accent: 'coral',
    baseUrl: 'https://api.tomtom.com',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'TomTom API key', '', {
        required: true,
        placeholder: 'your TomTom key',
        help: 'Create a key in the TomTom developer portal at developer.tomtom.com and paste it here.',
      }),
    ],
    aliases: ['maps', 'directions', 'routing', 'geocode', 'address lookup'],
    operations: [
      {
        id: 'geocode',
        label: 'Geocode an address',
        method: 'GET',
        path: '/search/2/geocode/{query}.json',
        pathFields: { query: 'query' },
        query: { key: 'token', limit: 'limit', countrySet: 'countrySet' },
        resultKey: 'results',
        sliceField: 'limit',
        fields: [
          T('query', 'Address or place', '1600 Pennsylvania Ave NW, Washington, DC', {
            required: true,
            help: 'The street address, city, or place name to find.',
          }),
          N('limit', 'Max results', 5, { help: 'How many matching places to return.' }),
          T('countrySet', 'Country filter (optional)', '', {
            placeholder: 'US,CA',
            help: 'Comma-separated country codes such as US,CA. Leave blank to search all countries.',
          }),
        ],
      },
      {
        id: 'reverseGeocode',
        label: 'Reverse geocode a point',
        method: 'GET',
        path: '/search/2/reverseGeocode/{position}.json',
        pathFields: { position: 'position' },
        query: { key: 'token' },
        resultKey: 'addresses',
        fields: [
          T('position', 'Latitude,longitude', '52.3731,4.8922', {
            required: true,
            placeholder: '52.3731,4.8922',
            help: 'Latitude and longitude separated by a comma.',
          }),
        ],
      },
      {
        id: 'route',
        label: 'Plan a route',
        method: 'GET',
        path: '/routing/1/calculateRoute/{locations}/json',
        pathFields: { locations: 'locations' },
        query: { key: 'token', travelMode: 'travelMode' },
        resultKey: 'routes',
        fields: [
          T('locations', 'Start and end points', '52.3731,4.8922:52.3740,4.8897', {
            required: true,
            placeholder: '52.3731,4.8922:52.3740,4.8897',
            help: 'Start and end points separated by a colon. Each point is latitude,longitude.',
          }),
          T('travelMode', 'Travel mode (optional)', '', {
            placeholder: 'car',
            help: 'car, truck, taxi, bus, van, motorcycle, bicycle, or pedestrian. Leave blank for car.',
          }),
        ],
      },
    ],
  },
  {
    id: 'what3words',
    label: 'what3words',
    description: 'Convert between three-word addresses and latitude/longitude, and suggest three-word addresses as you type.',
    icon: 'Link2',
    accent: 'teal',
    baseUrl: 'https://api.what3words.com/v3',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'what3words API key', '', {
        required: true,
        placeholder: 'your what3words key',
        help: 'Get a free key at accounts.what3words.com. The free plan covers autosuggest; paid plans unlock conversions.',
      }),
    ],
    aliases: ['3 word address', 'three words', 'geocode', 'location', 'w3w'],
    operations: [
      {
        id: 'convertToCoordinates',
        label: 'Convert three words to coordinates',
        method: 'GET',
        path: '/convert-to-coordinates',
        query: { key: 'token', words: 'words' },
        fields: [
          T('words', 'Three-word address', 'filled.count.soap', {
            required: true,
            placeholder: 'filled.count.soap',
            help: 'Enter three words with dots, for example filled.count.soap. The /// prefix is optional.',
          }),
        ],
      },
      {
        id: 'convertTo3wa',
        label: 'Convert coordinates to three words',
        method: 'GET',
        path: '/convert-to-3wa',
        query: { key: 'token', coordinates: 'coordinates', language: 'language' },
        fields: [
          T('coordinates', 'Latitude,longitude', '51.520847,-0.195521', {
            required: true,
            placeholder: '51.520847,-0.195521',
            help: 'Latitude and longitude separated by a comma.',
          }),
          T('language', 'Language code', 'en', {
            placeholder: 'en',
            help: 'Two-letter language code for the returned words, for example en.',
          }),
        ],
      },
      {
        id: 'autosuggest',
        label: 'Suggest three-word addresses',
        method: 'GET',
        path: '/autosuggest',
        query: { key: 'token', input: 'input', focus: 'focus' },
        fields: [
          T('input', 'Partial three-word address', 'filled.count.soa', {
            required: true,
            placeholder: 'filled.count.soa',
            help: 'Start typing three words with dots to get valid suggestions.',
          }),
          T('focus', 'Focus point (optional)', '', {
            placeholder: '51.520847,-0.195521',
            help: 'Latitude,longitude to prefer nearby suggestions.',
          }),
        ],
      },
    ],
  },
  {
    id: 'openchargemap',
    label: 'Open Charge Map',
    description: 'Find electric vehicle charging stations and lookup reference data from the Open Charge Map API.',
    icon: 'Globe',
    accent: 'amber',
    baseUrl: 'https://api.openchargemap.io/v3',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Open Charge Map API key', '', {
        required: true,
        placeholder: 'your Open Charge Map key',
        help: 'Create a free API key at openchargemap.org and paste it here.',
      }),
    ],
    aliases: ['ev charger', 'electric vehicle', 'charging station', 'charge point'],
    operations: [
      {
        id: 'listPois',
        label: 'Find charging stations',
        method: 'GET',
        path: '/poi',
        query: {
          key: 'token',
          latitude: 'latitude',
          longitude: 'longitude',
          distance: 'distance',
          maxresults: 'maxResults',
        },
        emitArray: true,
        sliceField: 'maxResults',
        fields: [
          T('latitude', 'Latitude (optional)', '', {
            placeholder: '51.5074',
            help: 'Center latitude for a nearby search, for example 51.5074.',
          }),
          T('longitude', 'Longitude (optional)', '', {
            placeholder: '-0.1278',
            help: 'Center longitude for a nearby search, for example -0.1278.',
          }),
          N('distance', 'Radius in km', 20, { help: 'Search radius around the latitude and longitude, in kilometers.' }),
          N('maxResults', 'Max results', 10, { help: 'How many charging stations to return.' }),
        ],
      },
      {
        id: 'referenceData',
        label: 'Get reference data',
        method: 'GET',
        path: '/referencedata',
        query: { key: 'token' },
      },
    ],
  },
  {
    id: 'transitland',
    label: 'Transitland',
    description: 'Search public transit feeds, stops, and routes by city or name with the Transitland v2 REST API.',
    icon: 'GitBranch',
    accent: 'teal',
    baseUrl: 'https://transit.land/api/v2/rest',
    auth: {
      kind: 'header',
      headerName: 'apikey',
      tokenLabel: 'Transitland API key',
      tokenPlaceholder: 'your Transitland key',
      tokenHelp: 'Create an API key at transit.land. It is sent in the apikey header on each request.',
    },
    aliases: ['public transit', 'gtfs', 'bus', 'train', 'stops', 'routes'],
    operations: [
      {
        id: 'feeds',
        label: 'Search transit feeds',
        method: 'GET',
        path: '/feeds',
        query: { spec: 'spec', search: 'search' },
        resultKey: 'feeds',
        fields: [
          T('spec', 'Feed type (optional)', '', {
            placeholder: 'gtfs',
            help: 'gtfs, gtfs-rt, gbfs, or mds. Leave blank to list all feed types.',
          }),
          T('search', 'Search text (optional)', '', {
            placeholder: 'BART',
            help: 'Part of a feed name or location. Leave blank to list feeds.',
          }),
        ],
      },
      {
        id: 'stops',
        label: 'Find transit stops',
        method: 'GET',
        path: '/stops',
        query: { search: 'search', lat: 'latitude', lon: 'longitude', radius: 'radius' },
        resultKey: 'stops',
        fields: [
          T('search', 'Search text (optional)', '', {
            placeholder: 'Madison Ave',
            help: 'Stop name or code to search for.',
          }),
          T('latitude', 'Latitude (optional)', '', {
            placeholder: '37.7792',
            help: 'Latitude for a nearby stop search. Fill latitude, longitude, and radius together.',
          }),
          T('longitude', 'Longitude (optional)', '', {
            placeholder: '-122.4191',
            help: 'Longitude for a nearby stop search.',
          }),
          N('radius', 'Radius in meters', 300, {
            help: 'Search radius in meters when latitude and longitude are set. The maximum is 10000.',
          }),
        ],
      },
      {
        id: 'routes',
        label: 'Search transit routes',
        method: 'GET',
        path: '/routes',
        query: { search: 'search', feed_onestop_id: 'feedOnestopId' },
        resultKey: 'routes',
        fields: [
          T('search', 'Search text (optional)', '', {
            placeholder: 'BART',
            help: 'Route name or short name to search for.',
          }),
          T('feedOnestopId', 'Feed Onestop ID (optional)', '', {
            placeholder: 'f-9q9-bart',
            help: 'Limit results to one feed, for example f-9q9-bart.',
          }),
        ],
      },
    ],
  },
];
