import { A, J, N, S, T, leaf } from './base';
import type { IntegrationDef } from './base';

export const ANALYTICS_ADS_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'plausible',
    label: 'Plausible Analytics',
    description: 'Read site traffic totals, time series, and current visitors from Plausible Analytics.',
    icon: 'Globe',
    accent: 'teal',
    baseUrl: 'https://plausible.io/api/v1',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Plausible Stats API key',
      tokenPlaceholder: '…',
      tokenHelp:
        'In Plausible, open Settings → API keys, create a Stats API key, and copy it. For self-hosted Plausible, use your own instance address in a saved connection or change the base URL in a custom API node.',
    },
    aliases: ['analytics', 'stats', 'traffic', 'pageviews', 'privacy analytics', 'web stats'],
    operations: [
      {
        id: 'aggregate',
        label: 'Get traffic totals',
        method: 'GET',
        path: '/stats/aggregate',
        query: { site_id: 'siteId', period: 'period', metrics: 'metrics', date: 'date' },
        fields: [
          T('siteId', 'Site domain', 'example.com', {
            required: true,
            placeholder: 'example.com',
            help: 'The domain exactly as shown in Plausible, for example example.com.',
          }),
          S('period', 'Period', ['day', '7d', '30d', 'month', '6mo', '12mo', 'custom'], '30d', {
            help: 'The date range to total. Pick custom to use the custom date range field.',
          }),
          T('metrics', 'Metrics', 'visitors,pageviews', {
            required: true,
            help: 'Comma-separated metrics: visitors, pageviews, bounce_rate, visit_duration.',
          }),
          T('date', 'Custom date range', '', {
            help: 'Only for the custom period. Use YYYY-MM-DD,YYYY-MM-DD.',
          }),
        ],
      },
      {
        id: 'timeseries',
        label: 'Get traffic over time',
        method: 'GET',
        path: '/stats/timeseries',
        query: { site_id: 'siteId', period: 'period', metrics: 'metrics', interval: 'interval', date: 'date' },
        fields: [
          T('siteId', 'Site domain', 'example.com', {
            required: true,
            placeholder: 'example.com',
            help: 'The domain exactly as shown in Plausible.',
          }),
          S('period', 'Period', ['day', '7d', '30d', 'month', '6mo', '12mo', 'custom'], '30d', {
            help: 'The date range to chart.',
          }),
          T('metrics', 'Metrics', 'visitors,pageviews', {
            required: true,
            help: 'Comma-separated metrics: visitors, pageviews, bounce_rate, visit_duration.',
          }),
          S('interval', 'Group by', ['day', 'month'], 'day', { help: 'Use month for longer periods.' }),
          T('date', 'Custom date range', '', { help: 'Only for the custom period. Use YYYY-MM-DD,YYYY-MM-DD.' }),
        ],
      },
      {
        id: 'realtime',
        label: 'Get current visitors',
        method: 'GET',
        path: '/stats/realtime/visitors',
        query: { site_id: 'siteId' },
        fields: [
          T('siteId', 'Site domain', 'example.com', {
            required: true,
            placeholder: 'example.com',
            help: 'The domain exactly as shown in Plausible.',
          }),
        ],
      },
    ],
  },
  {
    id: 'fathom',
    label: 'Fathom Analytics',
    description: 'Read traffic totals, live visitor counts, and site lists from Fathom Analytics.',
    icon: 'SlidersHorizontal',
    accent: 'iris',
    baseUrl: 'https://api.usefathom.com/v1',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Fathom API token',
      tokenPlaceholder: '…',
      tokenHelp:
        'In Fathom, open Settings → API, create a token with read access to your sites, and copy it. The token is shown once.',
    },
    aliases: ['analytics', 'stats', 'traffic', 'pageviews', 'privacy analytics', 'web stats'],
    operations: [
      {
        id: 'aggregations',
        label: 'Get a custom traffic report',
        method: 'GET',
        path: '/aggregations',
        query: {
          entity: 'entity',
          entity_id: 'siteId',
          aggregates: 'aggregates',
          date_from: 'dateFrom',
          date_to: 'dateTo',
          date_grouping: 'dateGrouping',
          field_grouping: 'fieldGrouping',
          sort_by: 'sortBy',
          limit: 'limit',
        },
        emitArray: true,
        fields: [
          S('entity', 'Report on', ['pageview', 'event'], 'pageview', {
            help: 'Use pageview for traffic and event for a named conversion event.',
          }),
          T('siteId', 'Site ID', '', {
            placeholder: 'CDBUGS',
            help: 'The short site ID from Fathom. Required for pageview reports; leave blank for event reports.',
          }),
          T('aggregates', 'Aggregates', 'pageviews', {
            required: true,
            help: 'Pageview values: visits, uniques, pageviews, avg_duration, bounce_rate. Event values: conversions, unique_conversions, value.',
          }),
          T('dateFrom', 'From date', '', { help: 'Optional. Use YYYY-MM-DD HH:MM:SS in your report timezone.' }),
          T('dateTo', 'Until date', '', { help: 'Optional. Use YYYY-MM-DD HH:MM:SS in your report timezone.' }),
          S('dateGrouping', 'Group by date', ['', 'hour', 'day', 'month', 'year'], '', {
            help: 'Leave blank for one total row, or pick a time grouping.',
          }),
          T('fieldGrouping', 'Group by field', '', {
            placeholder: 'pathname',
            help: 'Optional comma-separated fields such as pathname, referrer_source, country_code, or device_type.',
          }),
          T('sortBy', 'Sort by', '', { placeholder: 'pageviews:desc', help: 'Optional field and direction, for example pageviews:desc.' }),
          N('limit', 'Row limit', 100, { help: 'Use 1 to 1000. Applies to grouped reports.' }),
        ],
      },
      {
        id: 'currentVisitors',
        label: 'Get current visitors',
        method: 'GET',
        path: '/current_visitors',
        query: { site_id: 'siteId', detailed: 'detailed' },
        fields: [
          T('siteId', 'Site ID', 'CDBUGS', {
            required: true,
            placeholder: 'CDBUGS',
            help: 'The short site ID from Fathom.',
          }),
          S('detailed', 'Include top pages and referrers', ['false', 'true'], 'false', {
            help: 'Set to true to include the top 150 pages and referrers.',
          }),
        ],
      },
      {
        id: 'listSites',
        label: 'List sites',
        method: 'GET',
        path: '/sites',
        query: { limit: 'limit' },
        emitArray: true,
        fields: [N('limit', 'Sites to return', 50, { help: 'Use 1 to 100.' })],
      },
    ],
  },
  {
    id: 'matomo',
    label: 'Matomo Analytics',
    description: 'Read site lists and visit or page reports from a Matomo Analytics server.',
    icon: 'Calculator',
    accent: 'amber',
    baseUrl: 'https://your-matomo.example.com',
    baseUrlField: {
      key: 'matomoUrl',
      label: 'Matomo URL',
      defaultValue: '',
      help: 'Your Matomo address, for example https://analytics.example.com. Leave blank to use the placeholder; requests fail until a real URL is set.',
    },
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Matomo token_auth', '', {
        required: true,
        help: 'In Matomo, open Administration → Personal → Security → Auth tokens, create a token, and paste it here. Matomo receives it as the token_auth query parameter.',
      }),
    ],
    aliases: ['analytics', 'stats', 'traffic', 'pageviews', 'web stats', 'open source analytics'],
    operations: [
      {
        id: 'sites',
        label: 'List sites',
        method: 'GET',
        path: '/index.php',
        queryFixed: { module: 'API', format: 'JSON', method: 'SitesManager.getAllSites' },
        query: { token_auth: 'token' },
        emitArray: true,
        fields: [],
      },
      {
        id: 'visitsSummary',
        label: 'Get visit totals',
        method: 'GET',
        path: '/index.php',
        queryFixed: { module: 'API', format: 'JSON', method: 'VisitsSummary.get' },
        query: { token_auth: 'token', idSite: 'siteId', period: 'period', date: 'date' },
        fields: [
          T('siteId', 'Site ID', '1', { required: true, help: 'The numeric Matomo site ID, for example 1.' }),
          S('period', 'Period', ['day', 'week', 'month', 'year', 'range'], 'day', {
            help: 'Use range with a start date and end date.',
          }),
          T('date', 'Date', 'today', {
            required: true,
            help: 'Use today, yesterday, YYYY-MM-DD, or YYYY-MM-DD,YYYY-MM-DD for period range.',
          }),
        ],
      },
      {
        id: 'pageTitles',
        label: 'List page titles',
        method: 'GET',
        path: '/index.php',
        queryFixed: { module: 'API', format: 'JSON', method: 'Actions.getPageTitles' },
        query: { token_auth: 'token', idSite: 'siteId', period: 'period', date: 'date', filter_limit: 'limit' },
        emitArray: true,
        fields: [
          T('siteId', 'Site ID', '1', { required: true, help: 'The numeric Matomo site ID, for example 1.' }),
          S('period', 'Period', ['day', 'week', 'month', 'year', 'range'], 'day'),
          T('date', 'Date', 'today', { required: true, help: 'Use today, yesterday, or YYYY-MM-DD.' }),
          N('limit', 'Rows to return', 10, { help: 'How many page titles to return, most viewed first.' }),
        ],
      },
    ],
  },
  {
    id: 'posthog',
    label: 'PostHog',
    description: 'Read PostHog projects, insights, and dashboards, and run HogQL queries on event data.',
    icon: 'Fingerprint',
    accent: 'coral',
    baseUrl: 'https://us.posthog.com/api',
    baseUrlField: {
      key: 'apiBase',
      label: 'API base URL',
      defaultValue: '',
      help: 'Leave blank for PostHog US Cloud (https://us.posthog.com/api). Enter https://eu.posthog.com/api for EU Cloud or your self-hosted address followed by /api.',
    },
    auth: {
      kind: 'bearer',
      tokenLabel: 'PostHog personal API key',
      tokenPlaceholder: 'phx_…',
      tokenHelp:
        'In PostHog, open Settings → Personal API keys, create a key with read access to projects, insights, dashboards, and query, then copy it. The key starts with phx_.',
    },
    aliases: ['analytics', 'events', 'hogql', 'product analytics', 'dashboards', 'insights'],
    operations: [
      {
        id: 'listProjects',
        label: 'List projects',
        method: 'GET',
        path: '/projects/',
        query: { limit: 'limit', offset: 'offset' },
        resultKey: 'results',
        fields: [
          N('limit', 'Projects per page', 50, { help: 'Use 1 to 100.' }),
          N('offset', 'Start offset', 0, { help: 'Use 0 for the first page.' }),
        ],
      },
      {
        id: 'listInsights',
        label: 'List insights',
        method: 'GET',
        path: '/projects/{projectId}/insights/',
        pathFields: { projectId: 'projectId' },
        query: { limit: 'limit', offset: 'offset' },
        resultKey: 'results',
        fields: [
          T('projectId', 'Project ID', '', { required: true, placeholder: '12345', help: 'The numeric PostHog project ID.' }),
          N('limit', 'Insights per page', 25, { help: 'Use 1 to 100.' }),
          N('offset', 'Start offset', 0),
        ],
      },
      {
        id: 'listDashboards',
        label: 'List dashboards',
        method: 'GET',
        path: '/projects/{projectId}/dashboards/',
        pathFields: { projectId: 'projectId' },
        query: { limit: 'limit' },
        resultKey: 'results',
        fields: [
          T('projectId', 'Project ID', '', { required: true, placeholder: '12345', help: 'The numeric PostHog project ID.' }),
          N('limit', 'Dashboards per page', 25, { help: 'Use 1 to 100.' }),
        ],
      },
      {
        id: 'runQuery',
        label: 'Run a HogQL query',
        method: 'POST',
        path: '/projects/{projectId}/query/',
        pathFields: { projectId: 'projectId' },
        body: { query: { kind: 'HogQLQuery', query: leaf('sql') } },
        fields: [
          T('projectId', 'Project ID', '', { required: true, placeholder: '12345', help: 'The numeric PostHog project ID.' }),
          A('sql', 'HogQL query', 'select event, count() as events from events group by event order by events desc limit 10', {
            required: true,
            rows: 4,
            help: 'Write a HogQL (SQL) query against your PostHog events. Ask for at most 100 rows by default, or add your own LIMIT.',
          }),
        ],
      },
    ],
  },
  {
    id: 'amplitude',
    label: 'Amplitude',
    description: 'Read event counts and the list of event names from Amplitude projects.',
    icon: 'ClipboardList',
    accent: 'rose',
    baseUrl: 'https://amplitude.com/api/2',
    auth: {
      kind: 'basic',
      usernameLabel: 'Amplitude API key',
      usernamePlaceholder: '…',
      passwordLabel: 'Amplitude secret key',
      passwordPlaceholder: '…',
      help: 'In Amplitude, open Settings → Projects, select your project, and copy the API key and secret key from the General tab. Enter the API key as the username and the secret key as the password.',
    },
    aliases: ['analytics', 'events', 'charts', 'product analytics', 'dashboards'],
    operations: [
      {
        id: 'segmentation',
        label: 'Get event counts',
        method: 'GET',
        path: '/events/segmentation',
        query: { e: 'event', start: 'start', end: 'end', m: 'metric', i: 'interval' },
        fields: [
          T('event', 'Event filter JSON', '{"event_type":"Sign Up"}', {
            required: true,
            help: 'JSON with event_type and optional filters, for example {"event_type":"Sign Up"}.',
          }),
          T('start', 'Start date', '20260101', { required: true, help: 'Use YYYYMMDD.' }),
          T('end', 'End date', '20260107', { required: true, help: 'Use YYYYMMDD.' }),
          S('metric', 'Metric', ['totals', 'uniques', 'pct_dau', 'average', 'histogram', 'sum', 'sessions'], 'totals', {
            help: 'totals counts events; uniques counts users; average gives events per user.',
          }),
          S('interval', 'Interval', ['1', '7', '30'], '1', { help: '1 gives daily points, 7 weekly, and 30 monthly.' }),
        ],
      },
      {
        id: 'listEvents',
        label: 'List event types',
        method: 'GET',
        path: '/events/list',
        fields: [],
      },
    ],
  },
  {
    id: 'iterable',
    label: 'Iterable',
    description: 'Read Iterable marketing lists and user events, and track new custom events.',
    icon: 'Send',
    accent: 'cyan',
    baseUrl: 'https://api.iterable.com/api',
    baseUrlField: {
      key: 'apiBase',
      label: 'API base URL',
      defaultValue: '',
      help: 'Leave blank for US projects (https://api.iterable.com/api). Enter https://api.eu.iterable.com/api for EU data center projects.',
    },
    auth: {
      kind: 'header',
      headerName: 'Api-Key',
      tokenLabel: 'Iterable API key',
      tokenPlaceholder: '…',
      tokenHelp:
        'In Iterable, open Settings → API keys, create a server-side API key, and copy it. The key is sent in the Api-Key header and works only with the data center where it was created.',
    },
    aliases: ['email', 'marketing', 'lists', 'events', 'campaigns', 'growth'],
    operations: [
      {
        id: 'listLists',
        label: 'List lists',
        method: 'GET',
        path: '/lists',
        resultKey: 'lists',
        fields: [],
      },
      {
        id: 'userEvents',
        label: 'Get user events',
        method: 'GET',
        path: '/events/{email}',
        pathFields: { email: 'email' },
        resultKey: 'events',
        fields: [
          T('email', 'User email', '', {
            required: true,
            placeholder: 'user@example.com',
            help: 'The email address on the Iterable user profile.',
          }),
        ],
      },
      {
        id: 'trackEvent',
        label: 'Track custom event',
        method: 'POST',
        path: '/events/track',
        body: {
          email: leaf('email', { optional: true }),
          userId: leaf('userId', { optional: true }),
          eventName: leaf('eventName'),
          dataFields: leaf('dataFields', { as: 'json', optional: true }),
        },
        fields: [
          T('email', 'User email', '', { placeholder: 'user@example.com', help: 'Use email or user ID (or both) to find the user profile.' }),
          T('userId', 'User ID', '', { help: 'Optional Iterable user ID, for example an account number.' }),
          T('eventName', 'Event name', '', { required: true, placeholder: 'Order Placed', help: 'The event name sent to Iterable.' }),
          J('dataFields', 'Event data (JSON)', '{"source":"workflow"}', {
            rows: 3,
            help: 'Optional JSON object with extra fields for the event. Leave blank to send none.',
          }),
        ],
      },
    ],
  },
  {
    id: 'mixpanel',
    label: 'Mixpanel',
    description: 'Query event segmentation totals and top events from Mixpanel projects.',
    icon: 'ListTree',
    accent: 'ink',
    baseUrl: 'https://mixpanel.com/api/query',
    auth: {
      kind: 'basic',
      usernameLabel: 'Service account username',
      usernamePlaceholder: '…',
      passwordLabel: 'Service account secret',
      passwordPlaceholder: '…',
      help: 'In Mixpanel, open Settings → Service Accounts, create an account with access to your project, and copy its username and secret. Enter username as the username and secret as the password. Include the project ID in every query.',
    },
    aliases: ['analytics', 'events', 'funnels', 'product analytics', 'cohorts', 'insights'],
    operations: [
      {
        id: 'segmentation',
        label: 'Get event totals over time',
        method: 'GET',
        path: '/segmentation',
        query: {
          project_id: 'projectId',
          event: 'event',
          from_date: 'fromDate',
          to_date: 'toDate',
          unit: 'unit',
        },
        fields: [
          T('projectId', 'Project ID', '12345', {
            required: true,
            placeholder: '12345',
            help: 'The numeric Mixpanel project ID from project settings.',
          }),
          T('event', 'Event name', 'Sign Up', { required: true, help: 'The exact event name, for example Sign Up.' }),
          T('fromDate', 'From date', '2026-12-01', { required: true, help: 'Use YYYY-MM-DD; the start date is included.' }),
          T('toDate', 'To date', '2026-12-31', { required: true, help: 'Use YYYY-MM-DD; the end date is included.' }),
          S('unit', 'Time unit', ['day', 'week', 'month'], 'day', { help: 'How to group the counts.' }),
        ],
      },
      {
        id: 'topEvents',
        label: "Get today's top events",
        method: 'GET',
        path: '/events/top',
        query: { project_id: 'projectId', type: 'type', limit: 'limit' },
        fields: [
          T('projectId', 'Project ID', '12345', { required: true, placeholder: '12345', help: 'The numeric Mixpanel project ID.' }),
          S('type', 'Analysis type', ['general', 'unique', 'average'], 'general', {
            help: 'general counts events, unique counts users, and average gives events per user.',
          }),
          N('limit', 'Events to return', 10, { help: 'Use 1 to 100.' }),
        ],
      },
    ],
  },
  {
    id: 'google-analytics',
    label: 'Google Analytics 4',
    description: 'Run Google Analytics 4 reports, realtime reports, and metadata lookups with the Data API.',
    icon: 'Tags',
    accent: 'teal',
    baseUrl: 'https://analyticsdata.googleapis.com/v1beta',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Google OAuth access token',
      tokenPlaceholder: 'ya29…',
      tokenHelp:
        'Create an OAuth 2.0 access token with the analytics.readonly scope, for example with the OAuth 2.0 Playground. Access tokens expire after about an hour, so refresh them in your own flow.',
    },
    aliases: ['ga4', 'analytics', 'reports', 'traffic', 'web analytics', 'google analytics'],
    operations: [
      {
        id: 'runReport',
        label: 'Run a report',
        method: 'POST',
        path: '/properties/{propertyId}:runReport',
        pathFields: { propertyId: 'propertyId' },
        body: {
          dateRanges: leaf('dateRanges', { as: 'json' }),
          dimensions: leaf('dimensions', { as: 'json', optional: true }),
          metrics: leaf('metrics', { as: 'json' }),
        },
        fields: [
          T('propertyId', 'Property ID', '123456789', {
            required: true,
            placeholder: '123456789',
            help: 'The numeric GA4 property ID, not the G-XXXX measurement ID.',
          }),
          J('dateRanges', 'Date ranges (JSON)', '[{"startDate":"7daysAgo","endDate":"yesterday"}]', {
            rows: 2,
            required: true,
            help: 'JSON array of date ranges. Use 7daysAgo, yesterday, today, or YYYY-MM-DD dates.',
          }),
          J('dimensions', 'Dimensions (JSON)', '[{"name":"country"}]', {
            rows: 2,
            help: 'Optional JSON array of dimensions, for example [{"name":"country"}]. Leave blank for no breakdown.',
          }),
          J('metrics', 'Metrics (JSON)', '[{"name":"activeUsers"}]', {
            rows: 2,
            required: true,
            help: 'JSON array of metrics, for example [{"name":"activeUsers"}].',
          }),
        ],
      },
      {
        id: 'runRealtimeReport',
        label: 'Run a realtime report',
        method: 'POST',
        path: '/properties/{propertyId}:runRealtimeReport',
        pathFields: { propertyId: 'propertyId' },
        body: {
          dimensions: leaf('dimensions', { as: 'json', optional: true }),
          metrics: leaf('metrics', { as: 'json' }),
        },
        fields: [
          T('propertyId', 'Property ID', '123456789', {
            required: true,
            placeholder: '123456789',
            help: 'The numeric GA4 property ID.',
          }),
          J('dimensions', 'Dimensions (JSON)', '[{"name":"country"}]', {
            rows: 2,
            help: 'Optional JSON array of dimensions for the last 30 minutes of data.',
          }),
          J('metrics', 'Metrics (JSON)', '[{"name":"activeUsers"}]', {
            rows: 2,
            required: true,
            help: 'JSON array of metrics, for example [{"name":"activeUsers"}].',
          }),
        ],
      },
      {
        id: 'metadata',
        label: 'Get report metadata',
        method: 'GET',
        path: '/properties/{propertyId}/metadata',
        pathFields: { propertyId: 'propertyId' },
        fields: [
          T('propertyId', 'Property ID', '123456789', {
            required: true,
            placeholder: '123456789',
            help: 'The numeric GA4 property ID.',
          }),
        ],
      },
    ],
  },
];
