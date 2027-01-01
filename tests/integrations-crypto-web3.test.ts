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
    id: 'wf_crypto',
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
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"name":"Ada"}' });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Crypto test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

describe('crypto and blockchain integrations', () => {
  it('Etherscan reads a wallet balance, transaction list, and gas prices with query key and chain ID', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      const url = new URL(call.url);
      const action = url.searchParams.get('action');
      if (action === 'balance') return jsonResponse({ status: '1', message: 'OK', result: '1500000000000000000' });
      if (action === 'txlist') {
        return jsonResponse({
          status: '1',
          message: 'OK',
          result: [
            { hash: '0xaaa', value: '100' },
            { hash: '0xbbb', value: '200' },
          ],
        });
      }
      return jsonResponse({
        status: '1',
        message: 'OK',
        result: { LastBlock: '19000000', SafeGasPrice: '20', ProposeGasPrice: '22', FastGasPrice: '30' },
      });
    });

    const balance = await runIntegrationNode(
      'app.etherscan',
      { operation: 'balance', token: 'eth-key', address: '0xabc', tag: 'latest' },
      fetchImpl,
    );
    expect(balance.status).toBe('success');
    const balanceUrl = new URL(calls[0].url);
    expect(balanceUrl.origin + balanceUrl.pathname).toBe('https://api.etherscan.io/v2/api');
    expect(balanceUrl.searchParams.get('chainid')).toBe('1');
    expect(balanceUrl.searchParams.get('module')).toBe('account');
    expect(balanceUrl.searchParams.get('action')).toBe('balance');
    expect(balanceUrl.searchParams.get('address')).toBe('0xabc');
    expect(balanceUrl.searchParams.get('tag')).toBe('latest');
    expect(balanceUrl.searchParams.get('apikey')).toBe('eth-key');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(stepOutput(balance, 'app.etherscan').output.main?.[0].json.value).toBe('1500000000000000000');

    const txs = await runIntegrationNode(
      'app.etherscan',
      { operation: 'txlist', token: 'eth-key', chainid: '137', address: '0xabc', page: 2, offset: 5, sort: 'asc' },
      fetchImpl,
    );
    expect(txs.status).toBe('success');
    const txUrl = new URL(calls[1].url);
    expect(txUrl.searchParams.get('chainid')).toBe('137');
    expect(txUrl.searchParams.get('action')).toBe('txlist');
    expect(txUrl.searchParams.get('page')).toBe('2');
    expect(txUrl.searchParams.get('offset')).toBe('5');
    expect(txUrl.searchParams.get('sort')).toBe('asc');
    expect(stepOutput(txs, 'app.etherscan').output.main?.map((item) => item.json.hash)).toEqual(['0xaaa', '0xbbb']);

    const gas = await runIntegrationNode('app.etherscan', { operation: 'gasOracle', token: 'eth-key' }, fetchImpl);
    expect(gas.status).toBe('success');
    const gasUrl = new URL(calls[2].url);
    expect(gasUrl.searchParams.get('module')).toBe('gastracker');
    expect(gasUrl.searchParams.get('action')).toBe('gasoracle');
    expect(stepOutput(gas, 'app.etherscan').output.main?.[0].json.FastGasPrice).toBe('30');
  });

  it('Blockfrost reads blocks, addresses, and pools with the project_id header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/blocks/latest')) return jsonResponse({ height: 987654, hash: 'abc' });
      if (call.url.includes('/addresses/')) return jsonResponse({ address: 'addr1test', amount: [{ quantity: '42' }] });
      return jsonResponse({ pool_id: 'pool1test', live_stake: '1000000' });
    });

    const block = await runIntegrationNode('app.blockfrost', { operation: 'latestBlock', token: 'mainnet-1' }, fetchImpl);
    expect(block.status).toBe('success');
    expect(calls[0].url).toBe('https://cardano-mainnet.blockfrost.io/api/v0/blocks/latest');
    expect(calls[0].headers.project_id).toBe('mainnet-1');
    expect(stepOutput(block, 'app.blockfrost').output.main?.[0].json.height).toBe(987654);

    const address = await runIntegrationNode(
      'app.blockfrost',
      { operation: 'addressInfo', token: 'mainnet-1', address: 'addr1test' },
      fetchImpl,
    );
    expect(address.status).toBe('success');
    expect(calls[1].url).toBe('https://cardano-mainnet.blockfrost.io/api/v0/addresses/addr1test');
    expect(stepOutput(address, 'app.blockfrost').output.main?.[0].json.address).toBe('addr1test');

    const pool = await runIntegrationNode(
      'app.blockfrost',
      { operation: 'poolInfo', token: 'mainnet-1', poolId: 'pool1abc' },
      fetchImpl,
    );
    expect(pool.status).toBe('success');
    expect(calls[2].url).toBe('https://cardano-mainnet.blockfrost.io/api/v0/pools/pool1abc');
    expect(stepOutput(pool, 'app.blockfrost').output.main?.[0].json.pool_id).toBe('pool1test');
  });

  it('BlockCypher reads chain info and address data with optional token support', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/balance')) return jsonResponse({ address: '1Boat', balance: 5000, total_received: 9000 });
      if (call.url.endsWith('/btc/main')) return jsonResponse({ name: 'BTC.main', height: 800000 });
      return jsonResponse({ address: '1Boat', balance: 5000, n_tx: 3, txs: [] });
    });

    const main = await runIntegrationNode('app.blockcypher', { operation: 'btcMain' }, fetchImpl);
    expect(main.status).toBe('success');
    expect(calls[0].url).toBe('https://api.blockcypher.com/v1/btc/main');
    expect(new URL(calls[0].url).search).toBe('');
    expect(stepOutput(main, 'app.blockcypher').output.main?.[0].json.height).toBe(800000);

    const balance = await runIntegrationNode(
      'app.blockcypher',
      { operation: 'addressBalance', address: '1Boat', token: 'bc-token' },
      fetchImpl,
    );
    expect(balance.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v1/btc/main/addrs/1Boat/balance');
    expect(new URL(calls[1].url).searchParams.get('token')).toBe('bc-token');
    expect(stepOutput(balance, 'app.blockcypher').output.main?.[0].json.balance).toBe(5000);

    const details = await runIntegrationNode(
      'app.blockcypher',
      { operation: 'addressDetails', address: '1Boat', limit: 5 },
      fetchImpl,
    );
    expect(details.status).toBe('success');
    const detailUrl = new URL(calls[2].url);
    expect(detailUrl.pathname).toBe('/v1/btc/main/addrs/1Boat');
    expect(detailUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(details, 'app.blockcypher').output.main?.[0].json.n_tx).toBe(3);
  });

  it('Blockchain.com reads ticker, stats, and address data without auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/ticker')) return jsonResponse({ USD: { last: 45000 } });
      if (call.url.endsWith('/stats')) return jsonResponse({ market_price_usd: 45000, n_tx: 300000 });
      return jsonResponse({ address: '1Boat', n_tx: 3, txs: [] });
    });

    const ticker = await runIntegrationNode('app.blockchain-info', { operation: 'ticker' }, fetchImpl);
    expect(ticker.status).toBe('success');
    expect(calls[0].url).toBe('https://blockchain.info/ticker');
    expect(stepOutput(ticker, 'app.blockchain-info').output.main?.[0].json.USD.last).toBe(45000);

    const stats = await runIntegrationNode('app.blockchain-info', { operation: 'stats' }, fetchImpl);
    expect(stats.status).toBe('success');
    expect(calls[1].url).toBe('https://blockchain.info/stats');
    expect(stepOutput(stats, 'app.blockchain-info').output.main?.[0].json.n_tx).toBe(300000);

    const address = await runIntegrationNode(
      'app.blockchain-info',
      { operation: 'rawAddress', address: '1Boat', limit: 10 },
      fetchImpl,
    );
    expect(address.status).toBe('success');
    const addressUrl = new URL(calls[2].url);
    expect(addressUrl.origin + addressUrl.pathname).toBe('https://blockchain.info/rawaddr/1Boat');
    expect(addressUrl.searchParams.get('limit')).toBe('10');
    expect(stepOutput(address, 'app.blockchain-info').output.main?.[0].json.address).toBe('1Boat');
  });

  it('mempool.space reads fees, difficulty, and address data without auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/fees/')) return jsonResponse({ fastestFee: 30, halfHourFee: 20, economyFee: 5 });
      if (call.url.includes('/difficulty-adjustment')) return jsonResponse({ progressPercent: 50, difficultyChange: 1.2 });
      return jsonResponse({ address: 'bc1test', chain_stats: { funded_txo_count: 2 } });
    });

    const fees = await runIntegrationNode('app.mempool-space', { operation: 'recommendedFees' }, fetchImpl);
    expect(fees.status).toBe('success');
    expect(calls[0].url).toBe('https://mempool.space/api/v1/fees/recommended');
    expect(stepOutput(fees, 'app.mempool-space').output.main?.[0].json.fastestFee).toBe(30);

    const diff = await runIntegrationNode('app.mempool-space', { operation: 'difficultyAdjustment' }, fetchImpl);
    expect(diff.status).toBe('success');
    expect(calls[1].url).toBe('https://mempool.space/api/v1/difficulty-adjustment');
    expect(stepOutput(diff, 'app.mempool-space').output.main?.[0].json.progressPercent).toBe(50);

    const address = await runIntegrationNode(
      'app.mempool-space',
      { operation: 'address', address: 'bc1test' },
      fetchImpl,
    );
    expect(address.status).toBe('success');
    expect(calls[2].url).toBe('https://mempool.space/api/address/bc1test');
    expect(stepOutput(address, 'app.mempool-space').output.main?.[0].json.address).toBe('bc1test');
  });

  it('CryptoCompare reads price, full market data, and history without auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/pricemultifull')) return jsonResponse({ RAW: { BTC: { USD: { PRICE: 45000 } } } });
      if (call.url.includes('/v2/histoday')) return jsonResponse({ Response: 'Success', Data: [{ close: 45000 }] });
      return jsonResponse({ USD: 45000, EUR: 41000 });
    });

    const price = await runIntegrationNode(
      'app.cryptocompare',
      { operation: 'price', fsym: 'BTC', tsyms: 'USD,EUR' },
      fetchImpl,
    );
    expect(price.status).toBe('success');
    const priceUrl = new URL(calls[0].url);
    expect(priceUrl.origin + priceUrl.pathname).toBe('https://min-api.cryptocompare.com/data/price');
    expect(priceUrl.searchParams.get('fsym')).toBe('BTC');
    expect(priceUrl.searchParams.get('tsyms')).toBe('USD,EUR');
    expect(stepOutput(price, 'app.cryptocompare').output.main?.[0].json.USD).toBe(45000);

    const full = await runIntegrationNode(
      'app.cryptocompare',
      { operation: 'priceMultiFull', fsym: 'BTC', tsyms: 'USD' },
      fetchImpl,
    );
    expect(full.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/data/pricemultifull');
    expect(stepOutput(full, 'app.cryptocompare').output.main?.[0].json.RAW.BTC.USD.PRICE).toBe(45000);

    const history = await runIntegrationNode(
      'app.cryptocompare',
      { operation: 'dailyHistory', fsym: 'BTC', tsym: 'USD', limit: 5 },
      fetchImpl,
    );
    expect(history.status).toBe('success');
    const historyUrl = new URL(calls[2].url);
    expect(historyUrl.pathname).toBe('/data/v2/histoday');
    expect(historyUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(history, 'app.cryptocompare').output.main?.[0].json.Data[0].close).toBe(45000);
  });

  it('Kraken reads ticker, asset pairs, and recent trades from the result key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/Ticker')) return jsonResponse({ error: [], result: { XXBTZUSD: { c: ['45000.0'] } } });
      if (call.url.includes('/AssetPairs')) return jsonResponse({ error: [], result: { XXBTZUSD: { base: 'XXBT' } } });
      return jsonResponse({ error: [], result: { XXBTZUSD: [{ price: '45001.0', vol: '0.1' }] } });
    });

    const ticker = await runIntegrationNode('app.kraken', { operation: 'ticker', pair: 'XBTUSD' }, fetchImpl);
    expect(ticker.status).toBe('success');
    const tickerUrl = new URL(calls[0].url);
    expect(tickerUrl.origin + tickerUrl.pathname).toBe('https://api.kraken.com/0/public/Ticker');
    expect(tickerUrl.searchParams.get('pair')).toBe('XBTUSD');
    expect(stepOutput(ticker, 'app.kraken').output.main?.[0].json.XXBTZUSD.c[0]).toBe('45000.0');

    const pairs = await runIntegrationNode('app.kraken', { operation: 'assetPairs', asset: '' }, fetchImpl);
    expect(pairs.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/0/public/AssetPairs');
    expect(new URL(calls[1].url).searchParams.has('asset')).toBe(false);
    expect(stepOutput(pairs, 'app.kraken').output.main?.[0].json.XXBTZUSD.base).toBe('XXBT');

    const trades = await runIntegrationNode(
      'app.kraken',
      { operation: 'recentTrades', pair: 'XBTUSD', count: 5 },
      fetchImpl,
    );
    expect(trades.status).toBe('success');
    const tradesUrl = new URL(calls[2].url);
    expect(tradesUrl.pathname).toBe('/0/public/Trades');
    expect(tradesUrl.searchParams.get('count')).toBe('5');
    expect(stepOutput(trades, 'app.kraken').output.main?.[0].json.XXBTZUSD[0].price).toBe('45001.0');
  });

  it('OpenSea lists collections, gets one collection, and lists wallet NFTs with the X-API-KEY header', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      const pathname = new URL(call.url).pathname;
      if (pathname.includes('/account/')) {
        return jsonResponse({ nfts: [{ identifier: '1', name: 'One' }, { identifier: '2', name: 'Two' }] });
      }
      if (pathname === '/api/v2/collections') {
        return jsonResponse({ collections: [{ slug: 'alpha' }, { slug: 'beta' }], next: null });
      }
      return jsonResponse({ collection: { slug: 'doodles-official', name: 'Doodles' } });
    });

    const list = await runIntegrationNode(
      'app.opensea',
      { operation: 'listCollections', token: 'os-key', chain: 'ethereum', limit: 20 },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.opensea.io/api/v2/collections');
    expect(listUrl.searchParams.get('chain')).toBe('ethereum');
    expect(listUrl.searchParams.get('limit')).toBe('20');
    expect(calls[0].headers['x-api-key']).toBe('os-key');
    expect(stepOutput(list, 'app.opensea').output.main?.map((item) => item.json.slug)).toEqual(['alpha', 'beta']);

    const one = await runIntegrationNode(
      'app.opensea',
      { operation: 'getCollection', token: 'os-key', collectionSlug: 'doodles-official' },
      fetchImpl,
    );
    expect(one.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/api/v2/collections/doodles-official');
    expect(stepOutput(one, 'app.opensea').output.main?.[0].json.collection.name).toBe('Doodles');

    const nfts = await runIntegrationNode(
      'app.opensea',
      { operation: 'accountNfts', token: 'os-key', chain: 'ethereum', address: '0xabc', limit: 10 },
      fetchImpl,
    );
    expect(nfts.status).toBe('success');
    const nftsUrl = new URL(calls[2].url);
    expect(nftsUrl.pathname).toBe('/api/v2/chain/ethereum/account/0xabc/nfts');
    expect(nftsUrl.searchParams.get('limit')).toBe('10');
    expect(stepOutput(nfts, 'app.opensea').output.main?.[0].json.identifier).toBe('1');
    expect(stepOutput(nfts, 'app.opensea').output.main).toHaveLength(2);
  });
});
