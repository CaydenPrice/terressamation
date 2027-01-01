import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { COMMERCE_INTEGRATIONS } from '../shared/integrations/commerce';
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
    id: 'wf_commerce',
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

describe('commerce integrations catalog', () => {
  it('ships 8 commerce integrations with operations and defaults', () => {
    expect(COMMERCE_INTEGRATIONS.map((def) => def.id)).toEqual([
      'mollie',
      'coingecko',
      'coinmarketcap',
      'binance',
      'alpha-vantage',
      'finnhub',
      'frankfurter',
      'coinbase',
    ]);
    for (const integration of COMMERCE_INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      expect(integration.description.length).toBeGreaterThan(25);
      expect(integration.operations.length).toBeGreaterThanOrEqual(2);
      for (const op of integration.operations) {
        for (const field of op.fields ?? []) {
          expect(field.defaultValue, `${integration.id}.${op.id}.${field.key}`).not.toBeUndefined();
        }
      }
    }
  });
});

describe('Mollie', () => {
  it('lists payments with bearer auth and a limit query', async () => {
    const step = await runOp(
      'mollie',
      'listPayments',
      { token: 'test_mollie_key', limit: 5 },
      { _embedded: { payments: [{ id: 'tr_1' }, { id: 'tr_2' }] } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.mollie.com/v2/payments');
        expect(url.searchParams.get('limit')).toBe('5');
        expect(call.headers.authorization).toBe('Bearer test_mollie_key');
      },
    );
    expect(step.output.main?.map((item) => item.json.id)).toEqual(['tr_1', 'tr_2']);
  });

  it('creates a payment with nested amount fields and omits blank optional values', async () => {
    const step = await runOp(
      'mollie',
      'createPayment',
      {
        token: 'test_mollie_key',
        currency: 'USD',
        value: '12.50',
        description: 'Order 42',
        redirectUrl: 'https://example.com/thanks',
        metadata: '{"order":42}',
      },
      { id: 'tr_9', status: 'open' },
      (call, url) => {
        expect(call.method).toBe('POST');
        expect(url.pathname).toBe('/v2/payments');
        expect(call.headers.authorization).toBe('Bearer test_mollie_key');
        expect(JSON.parse(call.body ?? '{}')).toEqual({
          amount: { currency: 'USD', value: '12.50' },
          description: 'Order 42',
          redirectUrl: 'https://example.com/thanks',
          metadata: { order: 42 },
        });
      },
    );
    expect(step.output.main?.[0].json.id).toBe('tr_9');

    const minimal = await runOp(
      'mollie',
      'createPayment',
      { token: 'test_mollie_key', description: 'No extras' },
      { id: 'tr_10' },
      (call) => {
        expect(JSON.parse(call.body ?? '{}')).toEqual({
          amount: { currency: 'EUR', value: '10.00' },
          description: 'No extras',
        });
      },
    );
    expect(minimal.output.main?.[0].json.id).toBe('tr_10');
  });

  it('lists and creates customers', async () => {
    const list = await runOp(
      'mollie',
      'listCustomers',
      { token: 'test_mollie_key', limit: 2 },
      { _embedded: { customers: [{ id: 'cst_1' }] } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.pathname).toBe('/v2/customers');
        expect(url.searchParams.get('limit')).toBe('2');
      },
    );
    expect(list.output.main?.[0].json.id).toBe('cst_1');

    const create = await runOp(
      'mollie',
      'createCustomer',
      { token: 'test_mollie_key', name: 'Ada Lovelace', email: 'ada@example.com' },
      { id: 'cst_2', name: 'Ada Lovelace' },
      (call, url) => {
        expect(call.method).toBe('POST');
        expect(url.pathname).toBe('/v2/customers');
        expect(JSON.parse(call.body ?? '{}')).toEqual({ name: 'Ada Lovelace', email: 'ada@example.com' });
      },
    );
    expect(create.output.main?.[0].json.id).toBe('cst_2');
  });
});

describe('CoinGecko', () => {
  it('gets simple prices without auth', async () => {
    const step = await runOp(
      'coingecko',
      'simplePrice',
      {},
      { bitcoin: { usd: 100000 }, ethereum: { usd: 3000 } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.coingecko.com/api/v3/simple/price');
        expect(url.searchParams.get('ids')).toBe('bitcoin,ethereum');
        expect(url.searchParams.get('vs_currencies')).toBe('usd');
        expect(call.headers.authorization).toBeUndefined();
      },
    );
    expect(step.output.main?.[0].json.bitcoin).toEqual({ usd: 100000 });
  });

  it('lists markets with fixed currency and paging query', async () => {
    const step = await runOp(
      'coingecko',
      'markets',
      { perPage: 2, page: 1 },
      [{ id: 'bitcoin' }, { id: 'ethereum' }],
      (call, url) => {
        expect(url.pathname).toBe('/api/v3/coins/markets');
        expect(url.searchParams.get('vs_currency')).toBe('usd');
        expect(url.searchParams.get('order')).toBe('market_cap_desc');
        expect(url.searchParams.get('per_page')).toBe('2');
        expect(url.searchParams.get('page')).toBe('1');
      },
    );
    expect(step.output.main?.map((item) => item.json.id)).toEqual(['bitcoin', 'ethereum']);
  });

  it('gets one coin by id', async () => {
    const step = await runOp(
      'coingecko',
      'coinById',
      { coinId: 'solana' },
      { id: 'solana', symbol: 'sol' },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.pathname).toBe('/api/v3/coins/solana');
      },
    );
    expect(step.output.main?.[0].json.symbol).toBe('sol');
  });
});

describe('CoinMarketCap', () => {
  it('reads latest quotes with the API key header', async () => {
    const step = await runOp(
      'coinmarketcap',
      'latestQuotes',
      { token: 'cmc-key', symbol: 'BTC', convert: 'USD' },
      { data: { BTC: { id: 1, symbol: 'BTC' } } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest');
        expect(url.searchParams.get('symbol')).toBe('BTC');
        expect(url.searchParams.get('convert')).toBe('USD');
        expect(call.headers['x-cmc_pro_api_key']).toBe('cmc-key');
      },
    );
    expect((step.output.main?.[0].json as { BTC: { symbol: string } }).BTC.symbol).toBe('BTC');
  });

  it('lists coins from data as one item per record', async () => {
    const step = await runOp(
      'coinmarketcap',
      'listings',
      { token: 'cmc-key', limit: 2 },
      { data: [{ id: 1 }, { id: 2 }] },
      (call, url) => {
        expect(url.pathname).toBe('/v1/cryptocurrency/listings/latest');
        expect(url.searchParams.get('limit')).toBe('2');
        expect(call.headers['x-cmc_pro_api_key']).toBe('cmc-key');
      },
    );
    expect(step.output.main?.map((item) => item.json.id)).toEqual([1, 2]);
  });
});

describe('Binance', () => {
  it('reads a ticker price and a 24 hour ticker without auth', async () => {
    const price = await runOp(
      'binance',
      'tickerPrice',
      { symbol: 'BTCUSDT' },
      { symbol: 'BTCUSDT', price: '100000' },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.binance.com/api/v3/ticker/price');
        expect(url.searchParams.get('symbol')).toBe('BTCUSDT');
        expect(call.headers.authorization).toBeUndefined();
      },
    );
    expect(price.output.main?.[0].json.price).toBe('100000');

    const ticker = await runOp(
      'binance',
      'ticker24h',
      { symbol: 'ETHUSDT' },
      { symbol: 'ETHUSDT', priceChangePercent: '2.5' },
      (_call, url) => {
        expect(url.pathname).toBe('/api/v3/ticker/24hr');
        expect(url.searchParams.get('symbol')).toBe('ETHUSDT');
      },
    );
    expect(ticker.output.main?.[0].json.priceChangePercent).toBe('2.5');
  });

  it('reads klines and wraps array candles as items', async () => {
    const step = await runOp(
      'binance',
      'klines',
      { symbol: 'BTCUSDT', interval: '1h', limit: 2 },
      [
        [1, '10'],
        [2, '11'],
      ],
      (call, url) => {
        expect(url.pathname).toBe('/api/v3/klines');
        expect(url.searchParams.get('symbol')).toBe('BTCUSDT');
        expect(url.searchParams.get('interval')).toBe('1h');
        expect(url.searchParams.get('limit')).toBe('2');
      },
    );
    expect(step.output.main).toHaveLength(2);
    expect(step.output.main?.[0].json.value).toEqual([1, '10']);
  });
});

describe('Alpha Vantage', () => {
  it('reads a global quote with the apikey query field', async () => {
    const step = await runOp(
      'alpha-vantage',
      'globalQuote',
      { token: 'demo-token', symbol: 'MSFT' },
      { 'Global Quote': { '01. symbol': 'MSFT' } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://www.alphavantage.co/query');
        expect(url.searchParams.get('function')).toBe('GLOBAL_QUOTE');
        expect(url.searchParams.get('symbol')).toBe('MSFT');
        expect(url.searchParams.get('apikey')).toBe('demo-token');
      },
    );
    expect((step.output.main?.[0].json as { 'Global Quote': Record<string, string> })['Global Quote']['01. symbol']).toBe('MSFT');
  });

  it('reads daily series and company overview', async () => {
    const series = await runOp(
      'alpha-vantage',
      'dailySeries',
      { token: 'demo-token', symbol: 'IBM', outputSize: 'full' },
      { 'Time Series (Daily)': { '2027-01-01': { '1. open': '1' } } },
      (_call, url) => {
        expect(url.searchParams.get('function')).toBe('TIME_SERIES_DAILY');
        expect(url.searchParams.get('symbol')).toBe('IBM');
        expect(url.searchParams.get('outputsize')).toBe('full');
        expect(url.searchParams.get('apikey')).toBe('demo-token');
      },
    );
    expect(series.output.main?.[0].json['Time Series (Daily)']).toBeDefined();

    const overview = await runOp(
      'alpha-vantage',
      'overview',
      { token: 'demo-token', symbol: 'IBM' },
      { Symbol: 'IBM', Name: 'IBM Corp' },
      (_call, url) => {
        expect(url.searchParams.get('function')).toBe('OVERVIEW');
        expect(url.searchParams.get('symbol')).toBe('IBM');
        expect(url.searchParams.get('apikey')).toBe('demo-token');
      },
    );
    expect(overview.output.main?.[0].json.Name).toBe('IBM Corp');
  });
});

describe('Finnhub', () => {
  it('reads a quote with symbol and token query fields', async () => {
    const step = await runOp(
      'finnhub',
      'quote',
      { token: 'fh-key', symbol: 'AAPL' },
      { c: 190, h: 192 },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://finnhub.io/api/v1/quote');
        expect(url.searchParams.get('symbol')).toBe('AAPL');
        expect(url.searchParams.get('token')).toBe('fh-key');
      },
    );
    expect(step.output.main?.[0].json.c).toBe(190);
  });

  it('reads a company profile', async () => {
    const step = await runOp(
      'finnhub',
      'profile',
      { token: 'fh-key', symbol: 'MSFT' },
      { name: 'Microsoft', ticker: 'MSFT' },
      (_call, url) => {
        expect(url.pathname).toBe('/api/v1/stock/profile2');
        expect(url.searchParams.get('symbol')).toBe('MSFT');
        expect(url.searchParams.get('token')).toBe('fh-key');
      },
    );
    expect(step.output.main?.[0].json.ticker).toBe('MSFT');
  });

  it('searches symbols and emits result records', async () => {
    const step = await runOp(
      'finnhub',
      'search',
      { token: 'fh-key', query: 'Apple' },
      { count: 1, result: [{ symbol: 'AAPL', description: 'APPLE INC' }] },
      (_call, url) => {
        expect(url.pathname).toBe('/api/v1/search');
        expect(url.searchParams.get('q')).toBe('Apple');
        expect(url.searchParams.get('token')).toBe('fh-key');
      },
    );
    expect(step.output.main?.[0].json.symbol).toBe('AAPL');
  });
});

describe('Frankfurter', () => {
  it('reads latest rates', async () => {
    const step = await runOp(
      'frankfurter',
      'latest',
      { from: 'USD', to: 'EUR' },
      { base: 'USD', rates: { EUR: 0.9 } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.frankfurter.app/latest');
        expect(url.searchParams.get('from')).toBe('USD');
        expect(url.searchParams.get('to')).toBe('EUR');
        expect(call.headers.authorization).toBeUndefined();
      },
    );
    expect((step.output.main?.[0].json as { rates: Record<string, number> }).rates.EUR).toBe(0.9);
  });

  it('converts an amount', async () => {
    const step = await runOp(
      'frankfurter',
      'convert',
      { amount: 10, from: 'USD', to: 'EUR' },
      { amount: 10, base: 'USD', rates: { EUR: 9 } },
      (_call, url) => {
        expect(url.pathname).toBe('/latest');
        expect(url.searchParams.get('amount')).toBe('10');
        expect(url.searchParams.get('from')).toBe('USD');
        expect(url.searchParams.get('to')).toBe('EUR');
      },
    );
    expect((step.output.main?.[0].json as { rates: Record<string, number> }).rates.EUR).toBe(9);
  });

  it('lists currencies', async () => {
    const step = await runOp(
      'frankfurter',
      'currencies',
      {},
      { USD: 'United States Dollar', EUR: 'Euro' },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.frankfurter.app/currencies');
      },
    );
    expect(step.output.main?.[0].json.USD).toBe('United States Dollar');
  });
});

describe('Coinbase', () => {
  it('reads exchange rates', async () => {
    const step = await runOp(
      'coinbase',
      'exchangeRates',
      { currency: 'USD' },
      { data: { currency: 'USD', rates: { EUR: '0.9' } } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.coinbase.com/v2/exchange-rates');
        expect(url.searchParams.get('currency')).toBe('USD');
        expect(call.headers.authorization).toBeUndefined();
      },
    );
    expect((step.output.main?.[0].json as { data: { rates: Record<string, string> } }).data.rates.EUR).toBe('0.9');
  });

  it('lists currencies as items', async () => {
    const step = await runOp(
      'coinbase',
      'currencies',
      {},
      { data: [{ id: 'BTC' }, { id: 'ETH' }] },
      (_call, url) => {
        expect(url.origin + url.pathname).toBe('https://api.coinbase.com/v2/currencies');
      },
    );
    expect(step.output.main?.map((item) => item.json.id)).toEqual(['BTC', 'ETH']);
  });

  it('reads a spot price for a pair', async () => {
    const step = await runOp(
      'coinbase',
      'spotPrice',
      { pair: 'BTC-USD', currency: 'USD' },
      { data: { amount: '100000', base: 'BTC', currency: 'USD' } },
      (call, url) => {
        expect(call.method).toBe('GET');
        expect(url.origin + url.pathname).toBe('https://api.coinbase.com/v2/prices/BTC-USD/spot');
        expect(url.searchParams.get('currency')).toBe('USD');
      },
    );
    expect((step.output.main?.[0].json as { data: { amount: string } }).data.amount).toBe('100000');
  });
});
