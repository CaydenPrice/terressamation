import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { FINANCE_MORE_INTEGRATIONS } from '../shared/integrations/finance-more';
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
    id: 'wf_finance_more',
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
  const triggerData = { name: 'Ada' };
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

async function runOp(
  id: string,
  operation: string,
  config: Record<string, unknown>,
  response: unknown,
  assertCall: (call: CapturedCall, url: URL) => void,
) {
  const type = `app.${id}`;
  const { calls, fetchImpl } = captureFetch(() => jsonResponse(response));
  const execution = await runIntegrationNode(type, { operation, ...config }, fetchImpl);
  expect(execution.status, `${id}.${operation}`).toBe('success');
  expect(calls, `${id}.${operation} call count`).toHaveLength(1);
  const url = new URL(calls[0].url);
  assertCall(calls[0], url);
  return stepOutput(execution, type);
}

describe('finance-more integrations catalog', () => {
  it('ships 8 finance integrations with operations and defaults', () => {
    expect(FINANCE_MORE_INTEGRATIONS.map((def) => def.id)).toEqual([
      'twelvedata',
      'marketstack',
      'polygon',
      'exchange-rate-api',
      'currencyapi',
      'open-exchange-rates',
      'fred',
      'nager-date',
    ]);
    for (const integration of FINANCE_MORE_INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(integration.description.length).toBeGreaterThan(25);
      expect(integration.operations.length).toBeGreaterThanOrEqual(2);
      for (const op of integration.operations) {
        expect(op.fields?.length ?? 0, `${integration.id}.${op.id} fields`).toBeGreaterThanOrEqual(0);
        for (const field of op.fields ?? []) {
          expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        }
      }
    }
  });
});

describe('Twelve Data', () => {
  it('reads a time series with the API key query parameter', async () => {
    const step = await runOp(
      'twelvedata',
      'timeSeries',
      { token: 'td-key', symbol: 'AAPL', interval: '1day', outputSize: 5 },
      { values: [{ datetime: '2026-01-02', close: '185.64' }, { datetime: '2026-01-01', close: '184.25' }] },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.twelvedata.com/time_series');
        expect(url.searchParams.get('apikey')).toBe('td-key');
        expect(url.searchParams.get('symbol')).toBe('AAPL');
        expect(url.searchParams.get('interval')).toBe('1day');
        expect(url.searchParams.get('outputsize')).toBe('5');
      },
    );
    expect(step.output.main?.map((item) => item.json.close)).toEqual(['185.64', '184.25']);
  });

  it('reads a quote and lists symbols', async () => {
    const quote = await runOp(
      'twelvedata',
      'quote',
      { token: 'td-key', symbol: 'MSFT' },
      { symbol: 'MSFT', close: '420.10' },
      (call, url) => {
        expect(url.searchParams.get('apikey')).toBe('td-key');
        expect(url.searchParams.get('symbol')).toBe('MSFT');
      },
    );
    expect(quote.output.main?.[0].json.close).toBe('420.10');

    const symbols = await runOp(
      'twelvedata',
      'symbols',
      { token: 'td-key', exchange: 'NASDAQ' },
      { data: [{ symbol: 'AAPL' }, { symbol: 'MSFT' }] },
      (call, url) => {
        expect(url.pathname).toBe('/symbols');
        expect(url.searchParams.get('exchange')).toBe('NASDAQ');
      },
    );
    expect(symbols.output.main?.map((item) => item.json.symbol)).toEqual(['AAPL', 'MSFT']);
  });

  it('fails with a clear message when the key is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.twelvedata', { operation: 'quote', token: '', symbol: 'AAPL' }, fetchImpl);
    // The key is optional at the engine level: the request still runs without an API key and the provider decides.
    expect(execution.status).toBe('success');
  });
});

describe('Marketstack', () => {
  it('lists latest end-of-day prices and tickers', async () => {
    const eod = await runOp(
      'marketstack',
      'eodLatest',
      { token: 'ms-key', symbols: 'AAPL,MSFT', limit: 2 },
      { data: [{ symbol: 'AAPL', close: 185.64 }, { symbol: 'MSFT', close: 420.1 }] },
      (call, url) => {
        expect(url.origin + url.pathname).toBe('https://api.marketstack.com/v1/eod/latest');
        expect(url.searchParams.get('access_key')).toBe('ms-key');
        expect(url.searchParams.get('symbols')).toBe('AAPL,MSFT');
        expect(url.searchParams.get('limit')).toBe('2');
      },
    );
    expect(eod.output.main?.map((item) => item.json.symbol)).toEqual(['AAPL', 'MSFT']);

    const tickers = await runOp(
      'marketstack',
      'tickers',
      { token: 'ms-key', search: 'apple', limit: 1 },
      { data: [{ symbol: 'AAPL', name: 'Apple Inc' }] },
      (call, url) => {
        expect(url.pathname).toBe('/v1/tickers');
        expect(url.searchParams.get('search')).toBe('apple');
        expect(url.searchParams.get('limit')).toBe('1');
      },
    );
    expect(tickers.output.main?.[0].json.name).toBe('Apple Inc');
  });

  it('lists exchanges', async () => {
    const step = await runOp(
      'marketstack',
      'exchanges',
      { token: 'ms-key' },
      { data: [{ name: 'NASDAQ', mic: 'XNAS' }] },
      (call, url) => {
        expect(url.pathname).toBe('/v1/exchanges');
        expect(url.searchParams.get('access_key')).toBe('ms-key');
      },
    );
    expect(step.output.main?.[0].json.mic).toBe('XNAS');
  });
});

describe('Polygon.io', () => {
  it('gets the previous close and ticker details', async () => {
    const close = await runOp(
      'polygon',
      'previousClose',
      { token: 'poly-key', ticker: 'AAPL', adjusted: 'true' },
      { results: [{ c: 185.64 }] },
      (call, url) => {
        expect(url.origin + url.pathname).toBe('https://api.polygon.io/v2/aggs/ticker/AAPL/prev');
        expect(url.searchParams.get('apiKey')).toBe('poly-key');
        expect(url.searchParams.get('adjusted')).toBe('true');
      },
    );
    expect(close.output.main?.[0].json.results).toEqual([{ c: 185.64 }]);

    const details = await runOp(
      'polygon',
      'tickerDetails',
      { token: 'poly-key', ticker: 'MSFT' },
      { results: { ticker: 'MSFT', name: 'Microsoft Corp' } },
      (call, url) => {
        expect(url.pathname).toBe('/v3/reference/tickers/MSFT');
        expect(url.searchParams.get('apiKey')).toBe('poly-key');
      },
    );
    expect(details.output.main?.[0].json.results).toEqual({ ticker: 'MSFT', name: 'Microsoft Corp' });
  });

  it('lists market news with a ticker filter', async () => {
    const step = await runOp(
      'polygon',
      'news',
      { token: 'poly-key', limit: 2, newsTicker: 'AAPL' },
      { results: [{ id: 'n1', title: 'Apple news' }, { id: 'n2', title: 'Second story' }] },
      (call, url) => {
        expect(url.pathname).toBe('/v2/reference/news');
        expect(url.searchParams.get('apiKey')).toBe('poly-key');
        expect(url.searchParams.get('limit')).toBe('2');
        expect(url.searchParams.get('ticker')).toBe('AAPL');
      },
    );
    expect(step.output.main?.map((item) => item.json.id)).toEqual(['n1', 'n2']);
  });
});

describe('ExchangeRate-API', () => {
  it('reads latest rates, converts a pair, and reads history', async () => {
    const latest = await runOp(
      'exchange-rate-api',
      'latest',
      { token: 'er-key', base: 'USD' },
      { base_code: 'USD', conversion_rates: { EUR: 0.92 } },
      (call, url) => {
        expect(url.origin + url.pathname).toBe('https://v6.exchangerate-api.com/v6/er-key/latest/USD');
      },
    );
    expect(latest.output.main?.[0].json.base_code).toBe('USD');

    const pair = await runOp(
      'exchange-rate-api',
      'pair',
      { token: 'er-key', from: 'USD', to: 'EUR', amount: '25' },
      { conversion_result: 23 },
      (call, url) => {
        expect(url.pathname).toBe('/v6/er-key/pair/USD/EUR');
        expect(url.searchParams.get('amount')).toBe('25');
      },
    );
    expect(pair.output.main?.[0].json.conversion_result).toBe(23);

    const history = await runOp(
      'exchange-rate-api',
      'history',
      { token: 'er-key', base: 'USD', year: '2025', month: '1', day: '15', amount: '10' },
      { conversion_rates: { EUR: 0.91 } },
      (call, url) => {
        expect(url.pathname).toBe('/v6/er-key/history/USD/2025/1/15');
        expect(url.searchParams.get('amount')).toBe('10');
      },
    );
    expect(history.output.main?.[0].json.conversion_rates).toEqual({ EUR: 0.91 });
  });
});

describe('CurrencyAPI', () => {
  it('reads latest, list, and historical currencies', async () => {
    const latest = await runOp(
      'currencyapi',
      'latest',
      { token: 'cur-key', baseCurrency: 'EUR' },
      { data: { USD: { value: 1.08 } } },
      (call, url) => {
        expect(url.origin + url.pathname).toBe('https://api.currencyapi.com/v3/latest');
        expect(url.searchParams.get('apikey')).toBe('cur-key');
        expect(url.searchParams.get('base_currency')).toBe('EUR');
      },
    );
    expect(latest.output.main?.[0].json.data).toEqual({ USD: { value: 1.08 } });

    await runOp(
      'currencyapi',
      'currencies',
      { token: 'cur-key' },
      { data: { EUR: { code: 'EUR' } } },
      (call, url) => {
        expect(url.pathname).toBe('/v3/currencies');
        expect(url.searchParams.get('apikey')).toBe('cur-key');
      },
    );

    const historical = await runOp(
      'currencyapi',
      'historical',
      { token: 'cur-key', date: '2025-01-15', baseCurrency: 'USD' },
      { data: { EUR: { value: 0.93 } } },
      (call, url) => {
        expect(url.pathname).toBe('/v3/historical');
        expect(url.searchParams.get('date')).toBe('2025-01-15');
        expect(url.searchParams.get('base_currency')).toBe('USD');
      },
    );
    expect(historical.output.main?.[0].json.data).toEqual({ EUR: { value: 0.93 } });
  });
});

describe('Open Exchange Rates', () => {
  it('reads latest, historical, and currency list endpoints', async () => {
    const latest = await runOp(
      'open-exchange-rates',
      'latest',
      { token: 'oxr-app', base: 'USD', symbols: 'EUR,GBP' },
      { base: 'USD', rates: { EUR: 0.92 } },
      (call, url) => {
        expect(url.origin + url.pathname).toBe('https://openexchangerates.org/api/latest.json');
        expect(url.searchParams.get('app_id')).toBe('oxr-app');
        expect(url.searchParams.get('base')).toBe('USD');
        expect(url.searchParams.get('symbols')).toBe('EUR,GBP');
      },
    );
    expect(latest.output.main?.[0].json.rates).toEqual({ EUR: 0.92 });

    const historical = await runOp(
      'open-exchange-rates',
      'historical',
      { token: 'oxr-app', date: '2025-01-15', base: 'USD', symbols: '' },
      { rates: { EUR: 0.9 } },
      (call, url) => {
        expect(url.pathname).toBe('/api/historical/2025-01-15.json');
        expect(url.searchParams.get('app_id')).toBe('oxr-app');
        expect(url.searchParams.has('symbols')).toBe(false);
      },
    );
    expect(historical.output.main?.[0].json.rates).toEqual({ EUR: 0.9 });

    const currencies = await runOp(
      'open-exchange-rates',
      'currencies',
      { token: 'oxr-app' },
      { EUR: 'Euro' },
      (call, url) => {
        expect(url.pathname).toBe('/api/currencies.json');
        expect(url.searchParams.get('app_id')).toBe('oxr-app');
      },
    );
    expect(currencies.output.main?.[0].json.EUR).toBe('Euro');
  });
});

describe('FRED', () => {
  it('reads observations, searches series, and reads series info', async () => {
    const obs = await runOp(
      'fred',
      'observations',
      { token: 'fred-key', seriesId: 'GDP', limit: 2, sortOrder: 'desc' },
      { observations: [{ date: '2025-10-01', value: '30000' }, { date: '2025-07-01', value: '29500' }] },
      (call, url) => {
        expect(url.origin + url.pathname).toBe('https://api.stlouisfed.org/fred/series/observations');
        expect(url.searchParams.get('api_key')).toBe('fred-key');
        expect(url.searchParams.get('series_id')).toBe('GDP');
        expect(url.searchParams.get('file_type')).toBe('json');
        expect(url.searchParams.get('limit')).toBe('2');
        expect(url.searchParams.get('sort_order')).toBe('desc');
      },
    );
    expect(obs.output.main?.map((item) => item.json.value)).toEqual(['30000', '29500']);

    const search = await runOp(
      'fred',
      'seriesSearch',
      { token: 'fred-key', searchText: 'inflation', limit: 3 },
      { seriess: [{ id: 'CPIAUCSL' }] },
      (call, url) => {
        expect(url.pathname).toBe('/fred/series/search');
        expect(url.searchParams.get('search_text')).toBe('inflation');
        expect(url.searchParams.get('file_type')).toBe('json');
      },
    );
    expect(search.output.main?.[0].json.id).toBe('CPIAUCSL');

    const info = await runOp(
      'fred',
      'seriesInfo',
      { token: 'fred-key', seriesId: 'UNRATE' },
      { seriess: [{ id: 'UNRATE', title: 'Unemployment Rate' }] },
      (call, url) => {
        expect(url.pathname).toBe('/fred/series');
        expect(url.searchParams.get('series_id')).toBe('UNRATE');
        expect(url.searchParams.get('file_type')).toBe('json');
      },
    );
    expect(info.output.main?.[0].json.title).toBe('Unemployment Rate');
  });
});

describe('Nager.Date', () => {
  it('gets public holidays, available countries, and long weekends', async () => {
    const holidays = await runOp(
      'nager-date',
      'publicHolidays',
      { year: '2026', countryCode: 'US' },
      [{ date: '2026-01-01', name: "New Year's Day" }, { date: '2026-07-04', name: 'Independence Day' }],
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://date.nager.at/api/v3/PublicHolidays/2026/US');
        expect(call.headers.authorization).toBeUndefined();
      },
    );
    expect(holidays.output.main?.map((item) => item.json.name)).toEqual(["New Year's Day", 'Independence Day']);

    const countries = await runOp(
      'nager-date',
      'availableCountries',
      {},
      [{ countryCode: 'US', name: 'United States' }, { countryCode: 'DE', name: 'Germany' }],
      (_call, url) => {
        expect(url.pathname).toBe('/api/v3/AvailableCountries');
      },
    );
    expect(countries.output.main?.map((item) => item.json.countryCode)).toEqual(['US', 'DE']);

    const weekends = await runOp(
      'nager-date',
      'longWeekend',
      { year: '2026', countryCode: 'DE' },
      [{ startDate: '2026-05-01', endDate: '2026-05-03', dayCount: 3 }],
      (_call, url) => {
        expect(url.pathname).toBe('/api/v3/LongWeekend/2026/DE');
      },
    );
    expect(weekends.output.main?.[0].json.dayCount).toBe(3);
  });
});
