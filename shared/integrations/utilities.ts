import { J, N, S, T, leaf } from './base';
import type { IntegrationDef } from './base';

export const UTILITIES_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'bitly',
    label: 'Bitly',
    description: 'Shorten long links with Bitly and read the click count for a bitlink.',
    icon: 'Link2',
    accent: 'teal',
    baseUrl: 'https://api-ssl.bitly.com/v4',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Bitly access token',
      tokenPlaceholder: '…',
      tokenHelp:
        'Create a Generic Access Token in Bitly under Settings → Developer settings → API. Paste the token here. The node sends it as a Bearer token.',
    },
    aliases: ['short link', 'url shortener', 'link', 'bitly', 'shorten'],
    operations: [
      {
        id: 'shorten',
        label: 'Shorten a link',
        method: 'POST',
        path: '/shorten',
        body: { long_url: leaf('longUrl') },
        fields: [
          T('longUrl', 'Long URL', 'https://example.com', {
            required: true,
            help: 'The full web address to shorten. Use {{ $json.field }} to shorten a link from an earlier step.',
          }),
        ],
      },
      {
        id: 'getBitlink',
        label: 'Get bitlink details',
        method: 'GET',
        path: '/bitlinks/{bitlink}',
        pathFields: { bitlink: 'bitlink' },
        fields: [
          T('bitlink', 'Bitlink', 'bit.ly/example', {
            required: true,
            help: 'The short link without https://, for example bit.ly/example. Get it from the Shorten a link output.',
          }),
        ],
      },
      {
        id: 'clicksSummary',
        label: 'Get click summary',
        method: 'GET',
        path: '/bitlinks/{bitlink}/clicks/summary',
        pathFields: { bitlink: 'bitlink' },
        query: { unit: 'unit', unit_reference: 'unitReference' },
        fields: [
          T('bitlink', 'Bitlink', 'bit.ly/example', {
            required: true,
            help: 'The short link without https://, for example bit.ly/example.',
          }),
          S('unit', 'Time unit', ['day', 'week', 'month'], 'day', {
            help: 'Count clicks per day, week, or month.',
          }),
          T('unitReference', 'Reference time', '', {
            help: 'Optional ISO date or time to count back from. Leave blank for now.',
          }),
        ],
      },
    ],
  },
  {
    id: 'rebrandly',
    label: 'Rebrandly',
    description: 'Create branded short links with Rebrandly and list your existing links.',
    icon: 'Link2',
    accent: 'iris',
    baseUrl: 'https://api.rebrandly.com/v1',
    auth: {
      kind: 'header',
      headerName: 'apikey',
      tokenLabel: 'Rebrandly API key',
      tokenPlaceholder: '…',
      tokenHelp:
        'Create an API key in Rebrandly under Account settings → API keys. Paste the key here. The node sends it in the apikey header.',
    },
    aliases: ['short link', 'branded link', 'url shortener', 'rebrandly'],
    operations: [
      {
        id: 'listLinks',
        label: 'List links',
        method: 'GET',
        path: '/links',
        query: { limit: 'limit', orderBy: 'orderBy' },
        emitArray: true,
        fields: [
          N('limit', 'Limit', 25, { help: 'How many links to return, from 1 to 100.' }),
          S('orderBy', 'Order by', ['createdAt', 'clicks', 'lastClick'], 'createdAt', {
            help: 'Which field to sort the links by.',
          }),
        ],
      },
      {
        id: 'createLink',
        label: 'Create link',
        method: 'POST',
        path: '/links',
        body: {
          destination: leaf('destination'),
          title: leaf('title', { optional: true }),
          slashtag: leaf('slashtag', { optional: true }),
        },
        fields: [
          T('destination', 'Destination URL', 'https://example.com', {
            required: true,
            help: 'The full web address the short link should open.',
          }),
          T('title', 'Title', '', { help: 'Optional label to help you find the link later.' }),
          T('slashtag', 'Custom ending', '', {
            help: 'Optional custom ending for the short link, for example summer-sale. Leave blank to let Rebrandly pick one.',
          }),
        ],
      },
    ],
  },
  {
    id: 'short-io',
    label: 'Short.io',
    description: 'Create and list branded short links and domains with the Short.io API.',
    icon: 'Link2',
    accent: 'cyan',
    baseUrl: 'https://api.short.io',
    auth: {
      kind: 'header',
      headerName: 'Authorization',
      tokenLabel: 'Short.io API key',
      tokenPlaceholder: '…',
      tokenHelp:
        'Create a secret API key in Short.io under Integrations & API → API. Paste the raw key here. The node sends it as the Authorization header with no Bearer prefix.',
    },
    aliases: ['short link', 'url shortener', 'short.io', 'shortio'],
    operations: [
      {
        id: 'createLink',
        label: 'Create link',
        method: 'POST',
        path: '/links',
        body: {
          originalURL: leaf('originalUrl'),
          domain: leaf('domain'),
          path: leaf('path', { optional: true }),
          title: leaf('title', { optional: true }),
        },
        fields: [
          T('originalUrl', 'Long URL', 'https://example.com', {
            required: true,
            help: 'The full web address to shorten.',
          }),
          T('domain', 'Short domain', 'example.short.gy', {
            required: true,
            help: 'One of your verified Short.io domains, for example example.short.gy. Copy it from the Domains page.',
          }),
          T('path', 'Custom path', '', {
            help: 'Optional ending for the short link, for example spring-sale. Leave blank to generate one.',
          }),
          T('title', 'Title', '', { help: 'Optional name for the link.' }),
        ],
      },
      {
        id: 'listLinks',
        label: 'List links',
        method: 'GET',
        path: '/links',
        query: { limit: 'limit' },
        emitArray: true,
        fields: [N('limit', 'Limit', 25, { help: 'How many links to return.' })],
      },
      {
        id: 'listDomains',
        label: 'List domains',
        method: 'GET',
        path: '/domains',
        emitArray: true,
      },
    ],
  },
  {
    id: 'ipapi-co',
    label: 'ipapi.co',
    description: 'Look up the city, country, timezone, and network of an IP address without a key.',
    icon: 'Globe',
    accent: 'teal',
    baseUrl: 'https://ipapi.co',
    auth: { kind: 'none' },
    aliases: ['ip', 'geolocation', 'ip lookup', 'ipapi', 'location'],
    operations: [
      {
        id: 'lookupIp',
        label: 'Look up an IP address',
        method: 'GET',
        path: '/{ip}/json/',
        pathFields: { ip: 'ip' },
        fields: [
          T('ip', 'IP address', '8.8.8.8', {
            required: true,
            help: 'The IPv4 or IPv6 address to locate, for example 8.8.8.8. Use {{ $json.ip }} to read it from a form or log.',
          }),
        ],
      },
      {
        id: 'lookupMe',
        label: 'Look up this computer',
        method: 'GET',
        path: '/json/',
      },
    ],
  },
  {
    id: 'timeapi-io',
    label: 'TimeAPI.io',
    description: 'Read the current time in any timezone and convert times between zones.',
    icon: 'Clock3',
    accent: 'amber',
    baseUrl: 'https://timeapi.io/api',
    auth: { kind: 'none' },
    aliases: ['time', 'timezone', 'clock', 'convert time', 'timeapi'],
    operations: [
      {
        id: 'currentTime',
        label: 'Get current time in a timezone',
        method: 'GET',
        path: '/Time/current/zone',
        query: { timeZone: 'timeZone' },
        fields: [
          T('timeZone', 'Time zone', 'UTC', {
            required: true,
            help: 'Use an IANA time zone name, for example America/New_York or Europe/London.',
          }),
        ],
      },
      {
        id: 'currentByIp',
        label: 'Get current time by IP address',
        method: 'GET',
        path: '/Time/current/ip',
        query: { ipAddress: 'ipAddress' },
        fields: [
          T('ipAddress', 'IP address', '8.8.8.8', {
            required: true,
            help: 'The IPv4 address used to find the timezone.',
          }),
        ],
      },
      {
        id: 'convert',
        label: 'Convert time between timezones',
        method: 'POST',
        path: '/Conversion/ConvertTimeZone',
        body: {
          fromTimeZone: leaf('fromTimeZone'),
          dateTime: leaf('dateTime'),
          toTimeZone: leaf('toTimeZone'),
          dstAmbiguity: leaf('dstAmbiguity', { optional: true }),
        },
        fields: [
          T('fromTimeZone', 'From time zone', 'Europe/London', {
            required: true,
            help: 'IANA name of the starting timezone, for example Europe/London.',
          }),
          T('dateTime', 'Date and time', '2027-01-15 10:00:00', {
            required: true,
            help: 'Time in the starting zone, written as YYYY-MM-DD HH:mm:ss.',
          }),
          T('toTimeZone', 'To time zone', 'America/New_York', {
            required: true,
            help: 'IANA name of the target timezone, for example America/New_York.',
          }),
        ],
      },
      {
        id: 'availableTimeZones',
        label: 'List time zones',
        method: 'GET',
        path: '/TimeZone/AvailableTimeZones',
        emitArray: true,
      },
    ],
  },
  {
    id: 'zippopotam',
    label: 'Zippopotam.us',
    description: 'Turn a postal code into a place name, region, and coordinates, or find postal codes for a city.',
    icon: 'Globe',
    accent: 'amber',
    baseUrl: 'https://api.zippopotam.us',
    auth: { kind: 'none' },
    aliases: ['zip', 'postal code', 'postcode', 'zip code', 'location'],
    operations: [
      {
        id: 'lookupPostalCode',
        label: 'Look up a postal code',
        method: 'GET',
        path: '/{country}/{postalCode}',
        pathFields: { country: 'country', postalCode: 'postalCode' },
        fields: [
          T('country', 'Country code', 'us', {
            required: true,
            help: 'Two-letter ISO country code, for example us, gb, ca, or de.',
          }),
          T('postalCode', 'Postal code', '90210', {
            required: true,
            help: 'The ZIP or postal code to look up, for example 90210.',
          }),
        ],
      },
      {
        id: 'lookupPlace',
        label: 'Look up postal codes for a city',
        method: 'GET',
        path: '/{country}/{state}/{place}',
        pathFields: { country: 'country', state: 'state', place: 'place' },
        fields: [
          T('country', 'Country code', 'us', {
            required: true,
            help: 'Two-letter ISO country code, for example us.',
          }),
          T('state', 'State or province', 'ma', {
            required: true,
            help: 'Two-letter state or province abbreviation, for example ma.',
          }),
          T('place', 'City or place', 'belmont', {
            required: true,
            help: 'Name of the city or place, for example belmont.',
          }),
        ],
      },
      {
        id: 'nearby',
        label: 'Find places near a postal code',
        method: 'GET',
        path: '/nearby/{country}/{postalCode}',
        pathFields: { country: 'country', postalCode: 'postalCode' },
        fields: [
          T('country', 'Country code', 'us', {
            required: true,
            help: 'Two-letter ISO country code, for example us.',
          }),
          T('postalCode', 'Postal code', '90210', {
            required: true,
            help: 'The postal code to search near.',
          }),
        ],
      },
    ],
  },
  {
    id: 'cloudconvert',
    label: 'CloudConvert',
    description: 'Convert files between formats with CloudConvert jobs and read job status.',
    icon: 'FileText',
    accent: 'iris',
    baseUrl: 'https://api.cloudconvert.com/v2',
    auth: {
      kind: 'bearer',
      tokenLabel: 'CloudConvert API key',
      tokenPlaceholder: '…',
      tokenHelp:
        'Create an API key in CloudConvert under Dashboard → API keys. Give it the task.read and task.write scopes. The node sends it as a Bearer token.',
    },
    aliases: ['convert file', 'pdf', 'file conversion', 'cloudconvert', 'document'],
    operations: [
      {
        id: 'listJobs',
        label: 'List jobs',
        method: 'GET',
        path: '/jobs',
        resultKey: 'data',
        fields: [N('limit', 'Limit', 10, { help: 'How many jobs to return.' })],
        query: { per_page: 'limit' },
      },
      {
        id: 'getJob',
        label: 'Get job',
        method: 'GET',
        path: '/jobs/{jobId}',
        pathFields: { jobId: 'jobId' },
        resultKey: 'data',
        fields: [
          T('jobId', 'Job ID', '', {
            required: true,
            help: 'The job ID returned by Create job or shown on the CloudConvert Jobs page.',
          }),
        ],
      },
      {
        id: 'createJob',
        label: 'Create conversion job',
        method: 'POST',
        path: '/jobs',
        resultKey: 'data',
        body: { tasks: leaf('tasks', { as: 'json' }) },
        fields: [
          J(
            'tasks',
            'Tasks (JSON)',
            '{\n  "import-file": {\n    "operation": "import/url",\n    "url": "https://example.com/file.docx"\n  },\n  "convert-file": {\n    "operation": "convert",\n    "input": "import-file",\n    "output_format": "pdf"\n  },\n  "export-file": {\n    "operation": "export/url",\n    "input": "convert-file"\n  }\n}',
            {
              rows: 12,
              help: 'The CloudConvert tasks object. Use import/url with your file URL, convert with the output format, and export/url to get a download link. Build and test payloads with the CloudConvert Job Builder.',
            },
          ),
        ],
      },
    ],
  },
  {
    id: 'cloudinary',
    label: 'Cloudinary',
    description: 'List images, videos, and tagged assets in your Cloudinary media library.',
    icon: 'Cloud',
    accent: 'cyan',
    baseUrl: 'https://api.cloudinary.com/v1_1/{cloudName}',
    baseUrlFields: { cloudName: 'cloudName' },
    auth: {
      kind: 'basic',
      usernameLabel: 'API key',
      usernamePlaceholder: '…',
      passwordLabel: 'API secret',
      passwordPlaceholder: '…',
      help: 'Open the Cloudinary Console → Dashboard → API keys. Use the API key as the username and the API secret as the password. The cloud name goes in the Cloud name setting.',
    },
    sharedFields: [
      T('cloudName', 'Cloud name', '', {
        required: true,
        help: 'Your Cloudinary cloud name from the Console Dashboard, for example demo. It is part of the API address.',
      }),
    ],
    aliases: ['images', 'media library', 'assets', 'cloudinary', 'video'],
    operations: [
      {
        id: 'listResources',
        label: 'List resources',
        method: 'GET',
        path: '/resources/{resourceType}/{type}',
        pathFields: { resourceType: 'resourceType', type: 'type' },
        query: { max_results: 'maxResults', prefix: 'prefix' },
        resultKey: 'resources',
        fields: [
          S('resourceType', 'Resource type', ['image', 'video', 'raw'], 'image', {
            help: 'Pick image, video, or raw for other file types.',
          }),
          S('type', 'Delivery type', ['upload', 'private', 'authenticated', 'fetch'], 'upload', {
            help: 'Usually upload. Pick another type only if you stored assets that way.',
          }),
          N('maxResults', 'Max results', 10, { help: 'How many assets to return, from 1 to 500.' }),
          T('prefix', 'Public ID prefix', '', {
            help: 'Optional start of the public ID to filter assets, for example folder/summer.',
          }),
        ],
      },
      {
        id: 'listByTag',
        label: 'List resources by tag',
        method: 'GET',
        path: '/resources/{resourceType}/tags/{tag}',
        pathFields: { resourceType: 'resourceType', tag: 'tag' },
        query: { max_results: 'maxResults' },
        resultKey: 'resources',
        fields: [
          S('resourceType', 'Resource type', ['image', 'video', 'raw'], 'image', {
            help: 'Pick image, video, or raw for other file types.',
          }),
          T('tag', 'Tag', '', {
            required: true,
            help: 'The exact tag on the assets to list. Tags are set in the Cloudinary Media Library.',
          }),
          N('maxResults', 'Max results', 10, { help: 'How many assets to return.' }),
        ],
      },
      {
        id: 'usage',
        label: 'Get account usage',
        method: 'GET',
        path: '/usage',
      },
    ],
  },
];
