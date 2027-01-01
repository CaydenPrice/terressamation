import { A, J, N, S, T, leaf } from './base';
import type { IntegrationDef } from './base';

export const AI_SEARCH_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'exa',
    label: 'Exa',
    description: 'Search the web with AI-ranked results, read page contents, and get sourced answers from Exa.',
    icon: 'Sparkles',
    accent: 'iris',
    baseUrl: 'https://api.exa.ai',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Exa API key',
      tokenPlaceholder: 'exa-…',
      tokenHelp: 'Create an API key in the Exa dashboard. Stored in the workflow config; exports strip secrets.',
    },
    aliases: ['exa', 'ai search', 'neural search', 'research', 'web search'],
    operations: [
      {
        id: 'search',
        label: 'Search the web',
        method: 'POST',
        path: '/search',
        body: {
          query: leaf('query'),
          numResults: leaf('numResults', { as: 'number' }),
        },
        resultKey: 'results',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What to search for. Use a full question or a few clear words. Expressions like {{ $json.topic }} work.',
          }),
          N('numResults', 'Number of results', 5, {
            help: 'How many results to return, from 1 to 100. Smaller numbers cost less.',
          }),
        ],
      },
      {
        id: 'contents',
        label: 'Read page contents',
        method: 'POST',
        path: '/contents',
        body: {
          urls: leaf('urls', { as: 'json' }),
        },
        resultKey: 'results',
        fields: [
          A('urls', 'Page URLs (JSON array)', '["https://example.com"]', {
            rows: 3,
            required: true,
            help: 'A JSON array of page addresses to read, for example ["https://example.com/page"].',
          }),
        ],
      },
      {
        id: 'answer',
        label: 'Get an answer',
        method: 'POST',
        path: '/answer',
        body: {
          query: leaf('answerQuery'),
        },
        fields: [
          A('answerQuery', 'Question', '{{ $json.question }}', {
            rows: 3,
            required: true,
            help: 'A question for Exa to answer from web sources. The reply includes an answer and citations.',
          }),
        ],
      },
    ],
  },
  {
    id: 'serper',
    label: 'Serper',
    description: 'Run Google web, news, and image searches through Serper and get the result lists as items.',
    icon: 'Globe',
    accent: 'teal',
    baseUrl: 'https://google.serper.dev',
    auth: {
      kind: 'header',
      headerName: 'X-API-KEY',
      tokenLabel: 'Serper API key',
      tokenPlaceholder: '…',
      tokenHelp: 'Copy a key from serper.dev/api-keys. Stored in the workflow config; exports strip secrets.',
    },
    aliases: ['serper', 'google search', 'serp', 'web search', 'news search'],
    operations: [
      {
        id: 'search',
        label: 'Web search',
        method: 'POST',
        path: '/search',
        body: {
          q: leaf('query'),
          gl: leaf('gl'),
          hl: leaf('hl'),
          num: leaf('num', { as: 'number' }),
        },
        resultKey: 'organic',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What to search for on Google.',
          }),
          T('gl', 'Country code', 'us', {
            help: 'Two-letter country code for results, for example us or gb.',
          }),
          T('hl', 'Language code', 'en', {
            help: 'Two-letter language code for results, for example en or es.',
          }),
          N('num', 'Number of results', 10, { help: 'How many results to return.' }),
        ],
      },
      {
        id: 'news',
        label: 'News search',
        method: 'POST',
        path: '/news',
        body: {
          q: leaf('query'),
          gl: leaf('gl'),
          hl: leaf('hl'),
        },
        resultKey: 'news',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What news to search for on Google News.',
          }),
        ],
      },
      {
        id: 'images',
        label: 'Image search',
        method: 'POST',
        path: '/images',
        body: {
          q: leaf('query'),
          gl: leaf('gl'),
          hl: leaf('hl'),
        },
        resultKey: 'images',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What images to search for on Google Images.',
          }),
        ],
      },
    ],
  },
  {
    id: 'serpapi',
    label: 'SerpApi',
    description: 'Search Google and Google News through SerpApi and emit one item per result.',
    icon: 'Globe',
    accent: 'amber',
    baseUrl: 'https://serpapi.com',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'SerpApi API key', '', {
        required: true,
        help: 'Copy your private key from serpapi.com/manage-api-key. Sent as the api_key query parameter; exports strip secrets.',
      }),
    ],
    aliases: ['serpapi', 'google search', 'serp', 'search results', 'news search'],
    operations: [
      {
        id: 'googleSearch',
        label: 'Google search',
        method: 'GET',
        path: '/search.json',
        queryFixed: { engine: 'google' },
        query: {
          q: 'query',
          api_key: 'token',
          location: 'location',
          num: 'num',
          gl: 'gl',
          hl: 'hl',
        },
        resultKey: 'organic_results',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What to search for on Google.',
          }),
          T('location', 'Location', '', {
            help: 'Optional place to search from, for example Austin, Texas. Leave blank for default.',
          }),
          N('num', 'Number of results', 10, { help: 'How many results to ask for.' }),
          T('gl', 'Country code', 'us', { help: 'Two-letter country code, for example us or gb.' }),
          T('hl', 'Language code', 'en', { help: 'Two-letter language code, for example en or es.' }),
        ],
      },
      {
        id: 'googleNews',
        label: 'Google News search',
        method: 'GET',
        path: '/search.json',
        queryFixed: { engine: 'google_news' },
        query: {
          q: 'query',
          api_key: 'token',
          gl: 'gl',
          hl: 'hl',
        },
        resultKey: 'news_results',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What news to search for on Google News.',
          }),
        ],
      },
    ],
  },
  {
    id: 'brave-search',
    label: 'Brave Search',
    description: 'Search the web, news, and images with the independent Brave Search index.',
    icon: 'Globe',
    accent: 'coral',
    baseUrl: 'https://api.search.brave.com/res/v1',
    auth: {
      kind: 'header',
      headerName: 'X-Subscription-Token',
      tokenLabel: 'Brave Search API key',
      tokenPlaceholder: 'BSA…',
      tokenHelp: 'Create a key at api.search.brave.com/app/keys. Stored in the workflow config; exports strip secrets.',
    },
    aliases: ['brave', 'web search', 'news search', 'image search', 'search api'],
    operations: [
      {
        id: 'webSearch',
        label: 'Web search',
        method: 'GET',
        path: '/web/search',
        query: {
          q: 'query',
          count: 'count',
          country: 'country',
          search_lang: 'searchLang',
        },
        resultKey: 'web.results',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What to search for on the web.',
          }),
          N('count', 'Number of results', 10, { help: 'How many results to return.' }),
          T('country', 'Country code', 'US', { help: 'Two-letter country code, for example US or GB.' }),
          T('searchLang', 'Language code', 'en', { help: 'Two-letter language code, for example en or es.' }),
        ],
      },
      {
        id: 'newsSearch',
        label: 'News search',
        method: 'GET',
        path: '/news/search',
        query: {
          q: 'query',
          count: 'count',
          country: 'country',
          search_lang: 'searchLang',
        },
        resultKey: 'results',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What news to search for.',
          }),
        ],
      },
      {
        id: 'imageSearch',
        label: 'Image search',
        method: 'GET',
        path: '/images/search',
        query: {
          q: 'query',
          count: 'count',
          country: 'country',
          search_lang: 'searchLang',
        },
        resultKey: 'results',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What images to search for.',
          }),
        ],
      },
    ],
  },
  {
    id: 'firecrawl',
    label: 'Firecrawl',
    description: 'Scrape single pages, search the web with page content, and start site crawls with Firecrawl.',
    icon: 'ScrollText',
    accent: 'coral',
    baseUrl: 'https://api.firecrawl.dev/v2',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Firecrawl API key',
      tokenPlaceholder: 'fc-…',
      tokenHelp: 'Create a key at firecrawl.dev/app/api-keys. Stored in the workflow config; exports strip secrets. The v2 API needs a key for crawl jobs.',
    },
    aliases: ['firecrawl', 'scrape', 'crawl', 'web scrape', 'markdown'],
    operations: [
      {
        id: 'scrape',
        label: 'Scrape a page',
        method: 'POST',
        path: '/scrape',
        body: {
          url: leaf('url'),
          formats: leaf('formats', { as: 'json', optional: true }),
        },
        resultKey: 'data',
        fields: [
          T('url', 'Page URL', 'https://example.com', {
            required: true,
            help: 'The page to read, for example {{ $json.url }}.',
          }),
          A('formats', 'Formats (JSON array)', '["markdown"]', {
            rows: 2,
            help: 'What to return, for example ["markdown"] or ["markdown","links"]. Leave blank for the default.',
          }),
        ],
      },
      {
        id: 'search',
        label: 'Search the web',
        method: 'POST',
        path: '/search',
        body: {
          query: leaf('query'),
          limit: leaf('limit', { as: 'number' }),
        },
        resultKey: 'data',
        fields: [
          T('query', 'Search query', '{{ $json.query }}', {
            required: true,
            help: 'What to search for. Firecrawl returns titles, links, and snippets.',
          }),
          N('limit', 'Result limit', 5, { help: 'How many results to return, from 1 to 100.' }),
        ],
      },
      {
        id: 'crawl',
        label: 'Start a crawl',
        method: 'POST',
        path: '/crawl',
        body: {
          url: leaf('crawlUrl'),
          limit: leaf('crawlLimit', { as: 'number' }),
        },
        fields: [
          T('crawlUrl', 'Start URL', 'https://docs.example.com', {
            required: true,
            help: 'The page where the crawl starts. Firecrawl follows links on that site.',
          }),
          N('crawlLimit', 'Page limit', 10, { help: 'Maximum number of pages to crawl. Keep this small on large sites.' }),
        ],
      },
      {
        id: 'crawlStatus',
        label: 'Get crawl status',
        method: 'GET',
        path: '/crawl/{crawlId}',
        pathFields: { crawlId: 'crawlId' },
        resultKey: 'data',
        fields: [
          T('crawlId', 'Crawl job ID', '', {
            required: true,
            help: 'The ID returned by Start a crawl. Use it to check progress and read pages.',
          }),
        ],
      },
    ],
  },
  {
    id: 'apify',
    label: 'Apify',
    description: 'List Apify Actors, start Actor runs, check run status, and read dataset items.',
    icon: 'Workflow',
    accent: 'teal',
    baseUrl: 'https://api.apify.com/v2',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Apify API token',
      tokenPlaceholder: 'apify_api_…',
      tokenHelp: 'Copy a token from Apify Console under Settings → API & Integrations. Stored in the workflow config; exports strip secrets.',
    },
    aliases: ['apify', 'actor', 'scraper', 'dataset', 'crawler'],
    operations: [
      {
        id: 'listActors',
        label: 'List Actors',
        method: 'GET',
        path: '/acts',
        query: {
          limit: 'limit',
          search: 'search',
        },
        resultKey: 'data.items',
        fields: [
          N('limit', 'Number of Actors', 10, { help: 'How many Actors to list.' }),
          T('search', 'Search text', '', {
            help: 'Optional words to find in Actor names. Leave blank to list popular Actors.',
          }),
        ],
      },
      {
        id: 'runActor',
        label: 'Run an Actor',
        method: 'POST',
        path: '/acts/{actorId}/runs',
        pathFields: { actorId: 'actorId' },
        body: leaf('input', { as: 'json' }),
        resultKey: 'data',
        fields: [
          T('actorId', 'Actor ID', 'apify/web-scraper', {
            required: true,
            help: 'The Actor name like username~actor-name or its ID from Apify Console.',
          }),
          J('input', 'Actor input (JSON)', '{}', {
            rows: 4,
            help: 'JSON input for the Actor. Leave {} to use its default input. The run starts in the background.',
          }),
        ],
      },
      {
        id: 'getRun',
        label: 'Get a run',
        method: 'GET',
        path: '/actor-runs/{runId}',
        pathFields: { runId: 'runId' },
        resultKey: 'data',
        fields: [
          T('runId', 'Run ID', '', {
            required: true,
            help: 'The run ID returned by Run an Actor. The reply includes status and the default dataset ID.',
          }),
        ],
      },
      {
        id: 'datasetItems',
        label: 'Get dataset items',
        method: 'GET',
        path: '/datasets/{datasetId}/items',
        pathFields: { datasetId: 'datasetId' },
        query: {
          limit: 'limit',
          offset: 'offset',
        },
        emitArray: true,
        fields: [
          T('datasetId', 'Dataset ID', '', {
            required: true,
            help: 'The dataset ID from a run, for example {{ $json.defaultDatasetId }}.',
          }),
          N('limit', 'Number of items', 100, { help: 'How many rows to return.' }),
          N('offset', 'Start offset', 0, { help: 'Skip this many rows. Use 0 to start at the beginning.' }),
        ],
      },
    ],
  },
  {
    id: 'assemblyai',
    label: 'AssemblyAI',
    description: 'Turn audio and video links into text transcripts with AssemblyAI.',
    icon: 'ScanText',
    accent: 'amber',
    baseUrl: 'https://api.assemblyai.com/v2',
    auth: {
      kind: 'header',
      headerName: 'Authorization',
      tokenLabel: 'AssemblyAI API key',
      tokenPlaceholder: '…',
      tokenHelp: 'Copy the key from assemblyai.com/app/api-keys and paste it as-is. AssemblyAI wants the raw key with no Bearer prefix.',
    },
    aliases: ['assemblyai', 'transcribe', 'speech to text', 'audio', 'transcript'],
    operations: [
      {
        id: 'createTranscript',
        label: 'Transcribe audio',
        method: 'POST',
        path: '/transcript',
        body: {
          audio_url: leaf('audioUrl'),
          language_code: leaf('languageCode', { optional: true }),
        },
        fields: [
          T('audioUrl', 'Audio or video URL', '{{ $json.audioUrl }}', {
            required: true,
            help: 'A public link to an MP3, WAV, MP4, or other media file. The job runs in the background.',
          }),
          T('languageCode', 'Language code', '', {
            placeholder: 'en_us',
            help: 'Optional language code like en_us. Leave blank to let AssemblyAI detect the language.',
          }),
        ],
      },
      {
        id: 'getTranscript',
        label: 'Get a transcript',
        method: 'GET',
        path: '/transcript/{transcriptId}',
        pathFields: { transcriptId: 'transcriptId' },
        fields: [
          T('transcriptId', 'Transcript ID', '', {
            required: true,
            help: 'The ID returned by Transcribe audio. Poll this step until status is completed, then read text.',
          }),
        ],
      },
      {
        id: 'listTranscripts',
        label: 'List transcripts',
        method: 'GET',
        path: '/transcript',
        query: {
          limit: 'limit',
          status: 'status',
        },
        resultKey: 'transcripts',
        fields: [
          N('limit', 'Number of transcripts', 25, { help: 'How many recent transcripts to list.' }),
          S('status', 'Status filter', ['', 'queued', 'processing', 'completed', 'error'], '', {
            help: 'Optional status filter. Pick none to list every status.',
          }),
        ],
      },
    ],
  },
  {
    id: 'voyage-ai',
    label: 'Voyage AI',
    description: 'Create text embeddings and rerank documents with Voyage AI models for search and RAG.',
    icon: 'Sparkles',
    accent: 'cyan',
    baseUrl: 'https://api.voyageai.com/v1',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Voyage AI API key',
      tokenPlaceholder: 'pa-…',
      tokenHelp: 'Create a model API key at dashboard.voyageai.com/organization/api-keys. Stored in the workflow config; exports strip secrets.',
    },
    aliases: ['voyage', 'embeddings', 'rerank', 'vector', 'rag'],
    operations: [
      {
        id: 'embeddings',
        label: 'Create embeddings',
        method: 'POST',
        path: '/embeddings',
        body: {
          input: leaf('input'),
          model: leaf('model'),
        },
        resultKey: 'data',
        fields: [
          A('input', 'Input text', '{{ $json.text }}', {
            rows: 3,
            required: true,
            help: 'The text to turn into an embedding vector.',
          }),
          T('model', 'Embedding model', 'voyage-4-large', {
            required: true,
            help: 'The model name from Voyage docs, for example voyage-4-large or voyage-3.5-lite.',
          }),
        ],
      },
      {
        id: 'rerank',
        label: 'Rerank documents',
        method: 'POST',
        path: '/rerank',
        body: {
          query: leaf('query'),
          documents: leaf('documents', { as: 'json' }),
          model: leaf('rerankModel'),
        },
        resultKey: 'data',
        fields: [
          T('query', 'Query', '{{ $json.query }}', {
            required: true,
            help: 'The search question or phrase to rank documents against.',
          }),
          A('documents', 'Documents (JSON array)', '["First document","Second document"]', {
            rows: 3,
            required: true,
            help: 'A JSON array of document texts, for example ["Passage one","Passage two"].',
          }),
          T('rerankModel', 'Rerank model', 'rerank-2', {
            required: true,
            help: 'The reranker model name from Voyage docs, for example rerank-2.',
          }),
        ],
      },
    ],
  },
];
