import { N, T } from './base';
import type { IntegrationDef } from './base';

/**
 * Weather, air quality, space, and climate services.
 *
 * Services that take their key as a query parameter use auth kind "none" plus
 * a shared token field, and map that field to the provider's key parameter.
 */
export const WEATHER_ENV_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'weatherapi',
    label: 'WeatherAPI',
    description: 'Read current weather, forecasts, and city search results from WeatherAPI.com.',
    icon: 'CloudSun',
    accent: 'teal',
    baseUrl: 'https://api.weatherapi.com/v1',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'API key', '', {
        required: true,
        help: 'Create a free key in the WeatherAPI.com dashboard. The key is sent as the key query parameter.',
      }),
    ],
    aliases: ['weather', 'forecast', 'temperature', 'climate'],
    operations: [
      {
        id: 'current',
        label: 'Current weather',
        method: 'GET',
        path: '/current.json',
        query: { key: 'token', q: 'location' },
        fields: [T('location', 'Location', 'London', { required: true, help: 'City, coordinates, or ZIP code.' })],
      },
      {
        id: 'forecast',
        label: 'Forecast',
        method: 'GET',
        path: '/forecast.json',
        query: { key: 'token', q: 'location', days: 'days' },
        fields: [
          T('location', 'Location', 'London', { required: true }),
          N('days', 'Days', 3, { help: 'Use 1 to 10 days on most plans.' }),
        ],
      },
      {
        id: 'search',
        label: 'Search locations',
        method: 'GET',
        path: '/search.json',
        query: { key: 'token', q: 'query' },
        emitArray: true,
        fields: [T('query', 'Search text', 'London', { required: true })],
      },
    ],
  },
  {
    id: 'visual-crossing',
    label: 'Visual Crossing Weather',
    description: 'Get daily and hourly weather records for a place or date range from Visual Crossing.',
    icon: 'Cloud',
    accent: 'cyan',
    baseUrl: 'https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'API key', '', {
        required: true,
        help: 'Create a free key in the Visual Crossing account page. The key is sent as the key query parameter.',
      }),
    ],
    aliases: ['weather', 'forecast', 'history', 'temperature'],
    operations: [
      {
        id: 'timeline',
        label: 'Timeline for a location',
        method: 'GET',
        path: '/timeline/{location}',
        pathFields: { location: 'location' },
        query: { key: 'token', unitGroup: 'unitGroup', include: 'include' },
        queryFixed: { contentType: 'json' },
        fields: [
          T('location', 'Location', 'London', { required: true, help: 'City, address, or latitude,longitude.' }),
          T('unitGroup', 'Units', 'metric', { help: 'metric, us, uk, or base.' }),
          T('include', 'Include', 'current', { help: 'Optional extra data, such as current or hours.' }),
        ],
      },
      {
        id: 'timelineRange',
        label: 'Timeline for a date range',
        method: 'GET',
        path: '/timeline/{location}/{startDate}/{endDate}',
        pathFields: { location: 'location', startDate: 'startDate', endDate: 'endDate' },
        query: { key: 'token', unitGroup: 'unitGroup' },
        queryFixed: { contentType: 'json' },
        fields: [
          T('location', 'Location', 'London', { required: true }),
          T('startDate', 'Start date', '2026-01-01', { required: true, help: 'Use YYYY-MM-DD.' }),
          T('endDate', 'End date', '2026-01-03', { required: true, help: 'Use YYYY-MM-DD.' }),
          T('unitGroup', 'Units', 'metric'),
        ],
      },
    ],
  },
  {
    id: 'airnow',
    label: 'AirNow',
    description: 'Read current air quality observations and forecasts from the US AirNow API.',
    icon: 'CloudSun',
    accent: 'amber',
    baseUrl: 'https://www.airnowapi.org/aq',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'API key', '', {
        required: true,
        help: 'Create a free AirNow API key at docs.airnowapi.org. It is sent as the API_KEY query parameter.',
      }),
    ],
    aliases: ['air quality', 'aqi', 'smoke', 'pollution', 'weather'],
    operations: [
      {
        id: 'forecastByZip',
        label: 'Forecast by ZIP code',
        method: 'GET',
        path: '/forecast/zipCode/',
        query: { zipCode: 'zipCode', API_KEY: 'token', distance: 'distance' },
        queryFixed: { format: 'application/json' },
        emitArray: true,
        fields: [
          T('zipCode', 'ZIP code', '10001', { required: true }),
          N('distance', 'Radius in miles', 25),
        ],
      },
      {
        id: 'observationsByZip',
        label: 'Current observations by ZIP code',
        method: 'GET',
        path: '/observation/current/zipCode/',
        query: { zipCode: 'zipCode', API_KEY: 'token', distance: 'distance' },
        queryFixed: { format: 'application/json' },
        emitArray: true,
        fields: [
          T('zipCode', 'ZIP code', '10001', { required: true }),
          N('distance', 'Radius in miles', 25),
        ],
      },
      {
        id: 'forecastByLatLong',
        label: 'Forecast by latitude and longitude',
        method: 'GET',
        path: '/forecast/latLong/',
        query: { latitude: 'latitude', longitude: 'longitude', API_KEY: 'token', distance: 'distance' },
        queryFixed: { format: 'application/json' },
        emitArray: true,
        fields: [
          T('latitude', 'Latitude', '40.7128', { required: true }),
          T('longitude', 'Longitude', '-74.006', { required: true }),
          N('distance', 'Radius in miles', 25),
        ],
      },
    ],
  },
  {
    id: 'nasa',
    label: 'NASA Open APIs',
    description: 'Read NASA astronomy pictures, Mars rover photos, and near-Earth objects.',
    icon: 'Sparkles',
    accent: 'iris',
    baseUrl: 'https://api.nasa.gov',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'NASA API key', 'DEMO_KEY', {
        required: true,
        help: 'Use DEMO_KEY for quick tests, or get a free key at api.nasa.gov. The key is sent as api_key.',
      }),
    ],
    aliases: ['space', 'apod', 'mars', 'asteroid', 'astronomy'],
    operations: [
      {
        id: 'apod',
        label: 'Astronomy picture of the day',
        method: 'GET',
        path: '/planetary/apod',
        query: { api_key: 'token', date: 'date' },
        fields: [T('date', 'Date', '', { help: 'Optional YYYY-MM-DD. Leave blank for today.' })],
      },
      {
        id: 'marsPhotos',
        label: 'Mars rover photos',
        method: 'GET',
        path: '/mars-photos/api/v1/rovers/{rover}/photos',
        pathFields: { rover: 'rover' },
        query: { api_key: 'token', sol: 'sol', camera: 'camera' },
        resultKey: 'photos',
        fields: [
          T('rover', 'Rover', 'curiosity', { required: true, help: 'curiosity, opportunity, spirit, or perseverance.' }),
          N('sol', 'Sol (Mars day)', 1000, { help: 'Use 1000 for the latest available photos on most rovers.' }),
          T('camera', 'Camera', '', { help: 'Optional camera code, such as FHAZ or MAST.' }),
        ],
      },
      {
        id: 'neoFeed',
        label: 'Near-Earth objects feed',
        method: 'GET',
        path: '/neo/rest/v1/feed',
        query: { api_key: 'token', start_date: 'startDate', end_date: 'endDate' },
        fields: [
          T('startDate', 'Start date', '', { help: 'Optional YYYY-MM-DD.' }),
          T('endDate', 'End date', '', { help: 'Optional YYYY-MM-DD. Use up to 7 days after the start date.' }),
        ],
      },
    ],
  },
  {
    id: 'usgs-earthquake',
    label: 'USGS Earthquakes',
    description: 'Search earthquake events and read live summary feeds from the USGS Earthquake API.',
    icon: 'Globe',
    accent: 'coral',
    baseUrl: 'https://earthquake.usgs.gov',
    auth: { kind: 'none' },
    aliases: ['earthquake', 'seismic', 'geology', 'usgs'],
    operations: [
      {
        id: 'query',
        label: 'Search earthquake events',
        method: 'GET',
        path: '/fdsnws/event/1/query',
        query: {
          starttime: 'startTime',
          endtime: 'endTime',
          minmagnitude: 'minMagnitude',
          limit: 'limit',
        },
        queryFixed: { format: 'geojson', orderby: 'time' },
        fields: [
          T('startTime', 'Start time', '2026-01-01', { help: 'Optional ISO date or date and time.' }),
          T('endTime', 'End time', '', { help: 'Optional ISO date or date and time.' }),
          N('minMagnitude', 'Minimum magnitude', 4),
          N('limit', 'Limit', 20),
        ],
      },
      {
        id: 'significantWeek',
        label: 'Significant earthquakes this week',
        method: 'GET',
        path: '/earthquakes/feed/v1.0/summary/significant_week.geojson',
      },
      {
        id: 'magnitude45Day',
        label: 'Magnitude 4.5+ earthquakes today',
        method: 'GET',
        path: '/earthquakes/feed/v1.0/summary/4.5_day.geojson',
      },
    ],
  },
  {
    id: 'carbon-intensity',
    label: 'UK Carbon Intensity',
    description: 'Read UK electricity carbon intensity, generation mix, and forecasts from the free API.',
    icon: 'Cloud',
    accent: 'teal',
    baseUrl: 'https://api.carbonintensity.org.uk',
    auth: { kind: 'none' },
    aliases: ['carbon', 'energy', 'grid', 'electricity', 'climate'],
    operations: [
      {
        id: 'current',
        label: 'Current carbon intensity',
        method: 'GET',
        path: '/intensity',
      },
      {
        id: 'generation',
        label: 'Current generation mix',
        method: 'GET',
        path: '/generation',
      },
      {
        id: 'forecast',
        label: '24 hour intensity forecast',
        method: 'GET',
        path: '/intensity/{from}/fw24h',
        pathFields: { from: 'from' },
        fields: [T('from', 'From time', '2026-01-01T00:00Z', { required: true, help: 'Use an ISO time ending in Z.' })],
      },
    ],
  },
  {
    id: 'iqair',
    label: 'IQAir',
    description: 'Look up air quality by nearest sensor, city, and country with the IQAir AirVisual API.',
    icon: 'CloudSun',
    accent: 'amber',
    baseUrl: 'https://api.airvisual.com/v2',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'API key', '', {
        required: true,
        help: 'Create a free API key in the IQAir AirVisual dashboard. It is sent as the key query parameter.',
      }),
    ],
    aliases: ['air quality', 'aqi', 'pollution', 'weather'],
    operations: [
      {
        id: 'nearestCity',
        label: 'Nearest city air quality',
        method: 'GET',
        path: '/nearest_city',
        query: { key: 'token', city: 'city', state: 'state', country: 'country' },
        fields: [
          T('city', 'City', '', { help: 'Optional city name. Leave blank to use the IP location.' }),
          T('state', 'State', '', { help: 'Optional state name.' }),
          T('country', 'Country', '', { help: 'Optional country name.' }),
        ],
      },
      {
        id: 'city',
        label: 'City air quality',
        method: 'GET',
        path: '/city',
        query: { key: 'token', city: 'city', state: 'state', country: 'country' },
        fields: [
          T('city', 'City', 'London', { required: true }),
          T('state', 'State', 'England', { required: true }),
          T('country', 'Country', 'United Kingdom', { required: true }),
        ],
      },
      {
        id: 'countries',
        label: 'List countries',
        method: 'GET',
        path: '/countries',
        query: { key: 'token' },
      },
    ],
  },
  {
    id: 'tomorrow-io',
    label: 'Tomorrow.io',
    description: 'Get realtime weather and weather forecasts from the Tomorrow.io v4 API.',
    icon: 'CloudSun',
    accent: 'cyan',
    baseUrl: 'https://api.tomorrow.io/v4',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'API key', '', {
        required: true,
        help: 'Create an API key in the Tomorrow.io developer console. It is sent as the apikey query parameter.',
      }),
    ],
    aliases: ['weather', 'forecast', 'temperature', 'rain'],
    operations: [
      {
        id: 'realtime',
        label: 'Realtime weather',
        method: 'GET',
        path: '/weather/realtime',
        query: { apikey: 'token', location: 'location', units: 'units' },
        fields: [
          T('location', 'Location', '40.7128,-74.006', {
            required: true,
            help: 'Use latitude,longitude or a place name.',
          }),
          T('units', 'Units', 'metric', { help: 'metric or imperial.' }),
        ],
      },
      {
        id: 'forecast',
        label: 'Weather forecast',
        method: 'GET',
        path: '/weather/forecast',
        query: { apikey: 'token', location: 'location', units: 'units', timesteps: 'timesteps' },
        fields: [
          T('location', 'Location', '40.7128,-74.006', { required: true }),
          T('units', 'Units', 'metric'),
          T('timesteps', 'Timesteps', '1h', { help: 'hourly: 1h, 1d, or a comma-separated list.' }),
        ],
      },
    ],
  },
];
