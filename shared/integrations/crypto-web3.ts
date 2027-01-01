import { N, S, T } from './base';
import type { IntegrationDef } from './base';

const ETHERSCAN_CHAIN_HELP =
  'Chain ID to query. Use 1 for Ethereum, 137 for Polygon, 42161 for Arbitrum, or 10 for Optimism.';

export const CRYPTO_WEB3_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'etherscan',
    label: 'Etherscan',
    description: 'Read EVM wallet balances, recent transactions, and gas prices from Etherscan.',
    icon: 'Globe',
    accent: 'cyan',
    baseUrl: 'https://api.etherscan.io/v2/api',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Etherscan API key', '', {
        required: true,
        help: 'Create a free key at etherscan.io/myapikey. The key is sent as the apikey query parameter.',
      }),
      T('chainid', 'Chain ID', '1', { help: ETHERSCAN_CHAIN_HELP }),
    ],
    aliases: ['ethereum', 'eth', 'evm', 'gas', 'wallet', 'blockchain', 'explorer'],
    operations: [
      {
        id: 'balance',
        label: 'Get wallet balance',
        method: 'GET',
        path: '/',
        queryFixed: { module: 'account', action: 'balance' },
        query: { chainid: 'chainid', address: 'address', tag: 'tag', apikey: 'token' },
        resultKey: 'result',
        fields: [
          T('address', 'Wallet address', '', {
            required: true,
            placeholder: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
            help: 'The public wallet address to check. The result is the balance in wei.',
          }),
          S('tag', 'Block tag', ['latest', 'pending', 'safe', 'finalized'], 'latest', {
            help: 'Which block to read the balance at. latest is the current balance.',
          }),
        ],
      },
      {
        id: 'txlist',
        label: 'List wallet transactions',
        method: 'GET',
        path: '/',
        queryFixed: { module: 'account', action: 'txlist' },
        query: {
          chainid: 'chainid',
          address: 'address',
          page: 'page',
          offset: 'offset',
          sort: 'sort',
          apikey: 'token',
        },
        resultKey: 'result',
        fields: [
          T('address', 'Wallet address', '', {
            required: true,
            help: 'The public wallet address whose transactions you want to read.',
          }),
          N('page', 'Page', 1, { help: 'Page number to read. Start at 1.' }),
          N('offset', 'Transactions per page', 10, { help: 'How many transactions to return, up to 100.' }),
          S('sort', 'Sort order', ['desc', 'asc'], 'desc', { help: 'Newest first or oldest first.' }),
        ],
      },
      {
        id: 'gasOracle',
        label: 'Get gas prices',
        method: 'GET',
        path: '/',
        queryFixed: { module: 'gastracker', action: 'gasoracle' },
        query: { chainid: 'chainid', apikey: 'token' },
        resultKey: 'result',
        fields: [],
      },
    ],
  },
  {
    id: 'blockfrost',
    label: 'Blockfrost',
    description: 'Read Cardano blocks, addresses, and stake pools through the Blockfrost API.',
    icon: 'Link2',
    accent: 'iris',
    baseUrl: 'https://cardano-mainnet.blockfrost.io/api/v0',
    auth: {
      kind: 'header',
      headerName: 'project_id',
      tokenLabel: 'Blockfrost project ID',
      tokenPlaceholder: 'mainnet…',
      tokenHelp: 'Create a project in the Blockfrost dashboard and copy its project ID. Mainnet IDs start with mainnet.',
    },
    aliases: ['cardano', 'ada', 'blockchain', 'block', 'stake pool'],
    operations: [
      {
        id: 'latestBlock',
        label: 'Get latest block',
        method: 'GET',
        path: '/blocks/latest',
        fields: [],
      },
      {
        id: 'addressInfo',
        label: 'Get address info',
        method: 'GET',
        path: '/addresses/{address}',
        pathFields: { address: 'address' },
        fields: [
          T('address', 'Cardano address', '', {
            required: true,
            placeholder: 'addr1…',
            help: 'The public Cardano address to look up.',
          }),
        ],
      },
      {
        id: 'poolInfo',
        label: 'Get stake pool info',
        method: 'GET',
        path: '/pools/{poolId}',
        pathFields: { poolId: 'poolId' },
        fields: [
          T('poolId', 'Pool ID', '', {
            required: true,
            placeholder: 'pool1…',
            help: 'The stake pool ID, starting with pool.',
          }),
        ],
      },
    ],
  },
  {
    id: 'blockcypher',
    label: 'BlockCypher',
    description: 'Look up Bitcoin blocks, address balances, and address details with BlockCypher.',
    icon: 'Binary',
    accent: 'amber',
    baseUrl: 'https://api.blockcypher.com/v1',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'BlockCypher token (optional)', '', {
        help: 'Leave blank for the free public limits. Add a token from blockcypher.com to raise rate limits.',
      }),
    ],
    aliases: ['bitcoin', 'btc', 'blockchain', 'wallet'],
    operations: [
      {
        id: 'btcMain',
        label: 'Get Bitcoin main chain',
        method: 'GET',
        path: '/btc/main',
        query: { token: 'token' },
        fields: [],
      },
      {
        id: 'addressBalance',
        label: 'Get address balance',
        method: 'GET',
        path: '/btc/main/addrs/{address}/balance',
        pathFields: { address: 'address' },
        query: { token: 'token' },
        fields: [
          T('address', 'Bitcoin address', '', {
            required: true,
            placeholder: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
            help: 'The public Bitcoin address to check. The result is in satoshis.',
          }),
        ],
      },
      {
        id: 'addressDetails',
        label: 'Get address details',
        method: 'GET',
        path: '/btc/main/addrs/{address}',
        pathFields: { address: 'address' },
        query: { limit: 'limit', token: 'token' },
        fields: [
          T('address', 'Bitcoin address', '', {
            required: true,
            help: 'The public Bitcoin address to inspect.',
          }),
          N('limit', 'Transactions to include', 10, { help: 'How many recent transactions to include.' }),
        ],
      },
    ],
  },
  {
    id: 'blockchain-info',
    label: 'Blockchain.com',
    description: 'Read Bitcoin prices, network stats, and address data from Blockchain.com.',
    icon: 'Table2',
    accent: 'teal',
    baseUrl: 'https://blockchain.info',
    auth: { kind: 'none' },
    aliases: ['bitcoin', 'btc', 'ticker', 'stats', 'blockchain'],
    operations: [
      {
        id: 'ticker',
        label: 'Get market ticker',
        method: 'GET',
        path: '/ticker',
        fields: [],
      },
      {
        id: 'stats',
        label: 'Get network stats',
        method: 'GET',
        path: '/stats',
        fields: [],
      },
      {
        id: 'rawAddress',
        label: 'Get address data',
        method: 'GET',
        path: '/rawaddr/{address}',
        pathFields: { address: 'address' },
        query: { limit: 'limit' },
        fields: [
          T('address', 'Bitcoin address', '', {
            required: true,
            placeholder: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
            help: 'The public Bitcoin address to read.',
          }),
          N('limit', 'Transactions to include', 10, { help: 'How many recent transactions to include.' }),
        ],
      },
    ],
  },
  {
    id: 'mempool-space',
    label: 'mempool.space',
    description: 'Check Bitcoin fees, difficulty adjustments, and address activity with mempool.space.',
    icon: 'Timer',
    accent: 'amber',
    baseUrl: 'https://mempool.space/api',
    auth: { kind: 'none' },
    aliases: ['bitcoin', 'btc', 'fees', 'mempool', 'mining'],
    operations: [
      {
        id: 'recommendedFees',
        label: 'Get recommended fees',
        method: 'GET',
        path: '/v1/fees/recommended',
        fields: [],
      },
      {
        id: 'difficultyAdjustment',
        label: 'Get difficulty adjustment',
        method: 'GET',
        path: '/v1/difficulty-adjustment',
        fields: [],
      },
      {
        id: 'address',
        label: 'Get address info',
        method: 'GET',
        path: '/address/{address}',
        pathFields: { address: 'address' },
        fields: [
          T('address', 'Bitcoin address', '', {
            required: true,
            placeholder: 'bc1…',
            help: 'The public Bitcoin address to look up.',
          }),
        ],
      },
    ],
  },
  {
    id: 'cryptocompare',
    label: 'CryptoCompare',
    description: 'Get crypto prices, full market data, and daily price history from CryptoCompare.',
    icon: 'CreditCard',
    accent: 'cyan',
    baseUrl: 'https://min-api.cryptocompare.com/data',
    auth: { kind: 'none' },
    aliases: ['crypto', 'price', 'market', 'history', 'coins'],
    operations: [
      {
        id: 'price',
        label: 'Get price',
        method: 'GET',
        path: '/price',
        query: { fsym: 'fsym', tsyms: 'tsyms' },
        fields: [
          T('fsym', 'Coin symbol', 'BTC', { required: true, help: 'The coin to price, for example BTC or ETH.' }),
          T('tsyms', 'Currency symbols', 'USD,EUR', {
            required: true,
            help: 'One or more target currencies separated by commas.',
          }),
        ],
      },
      {
        id: 'priceMultiFull',
        label: 'Get full price data',
        method: 'GET',
        path: '/pricemultifull',
        query: { fsym: 'fsym', tsyms: 'tsyms' },
        fields: [
          T('fsym', 'Coin symbol', 'BTC', { required: true, help: 'The coin to look up, for example BTC.' }),
          T('tsyms', 'Currency symbols', 'USD,EUR', {
            required: true,
            help: 'Target currencies separated by commas.',
          }),
        ],
      },
      {
        id: 'dailyHistory',
        label: 'Get daily price history',
        method: 'GET',
        path: '/v2/histoday',
        query: { fsym: 'fsym', tsym: 'tsym', limit: 'limit' },
        fields: [
          T('fsym', 'Coin symbol', 'BTC', { required: true, help: 'The coin to look up, for example BTC.' }),
          T('tsym', 'Currency symbol', 'USD', { required: true, help: 'The target currency, for example USD.' }),
          N('limit', 'Days of history', 30, { help: 'How many daily points to return, from 1 to 2000.' }),
        ],
      },
    ],
  },
  {
    id: 'kraken',
    label: 'Kraken',
    description: 'Read public Kraken market tickers, trading pairs, and recent trades.',
    icon: 'ArrowUpDown',
    accent: 'iris',
    baseUrl: 'https://api.kraken.com/0',
    auth: { kind: 'none' },
    aliases: ['crypto', 'exchange', 'trading', 'ticker', 'market'],
    operations: [
      {
        id: 'ticker',
        label: 'Get ticker',
        method: 'GET',
        path: '/public/Ticker',
        query: { pair: 'pair' },
        resultKey: 'result',
        fields: [
          T('pair', 'Trading pair', 'XBTUSD', {
            required: true,
            help: 'The Kraken pair name, for example XBTUSD or ETHUSD.',
          }),
        ],
      },
      {
        id: 'assetPairs',
        label: 'List asset pairs',
        method: 'GET',
        path: '/public/AssetPairs',
        query: { asset: 'asset' },
        resultKey: 'result',
        fields: [
          T('asset', 'Asset filter (optional)', '', {
            help: 'Leave blank for all pairs, or enter an asset such as XBT to filter.',
          }),
        ],
      },
      {
        id: 'recentTrades',
        label: 'Get recent trades',
        method: 'GET',
        path: '/public/Trades',
        query: { pair: 'pair', count: 'count' },
        resultKey: 'result',
        fields: [
          T('pair', 'Trading pair', 'XBTUSD', { required: true, help: 'The Kraken pair name, for example XBTUSD.' }),
          N('count', 'Number of trades', 10, { help: 'How many recent trades to return.' }),
        ],
      },
    ],
  },
  {
    id: 'opensea',
    label: 'OpenSea',
    description: 'Browse NFT collections and read NFTs owned by a wallet through OpenSea.',
    icon: 'ShoppingBag',
    accent: 'rose',
    baseUrl: 'https://api.opensea.io/api/v2',
    auth: {
      kind: 'header',
      headerName: 'X-API-KEY',
      tokenLabel: 'OpenSea API key',
      tokenPlaceholder: '…',
      tokenHelp: 'Create an API key at docs.opensea.io/reference/api-keys. It is sent in the X-API-KEY header.',
    },
    aliases: ['nft', 'collectibles', 'wallet', 'marketplace'],
    operations: [
      {
        id: 'listCollections',
        label: 'List collections',
        method: 'GET',
        path: '/collections',
        query: { chain: 'chain', limit: 'limit' },
        resultKey: 'collections',
        fields: [
          S('chain', 'Chain', ['ethereum', 'polygon', 'base', 'arbitrum', 'optimism'], 'ethereum', {
            help: 'The blockchain to list collections from.',
          }),
          N('limit', 'Collections to return', 20, { help: 'How many collections to return, up to 100.' }),
        ],
      },
      {
        id: 'getCollection',
        label: 'Get collection',
        method: 'GET',
        path: '/collections/{collectionSlug}',
        pathFields: { collectionSlug: 'collectionSlug' },
        fields: [
          T('collectionSlug', 'Collection slug', '', {
            required: true,
            placeholder: 'doodles-official',
            help: 'The last part of the collection URL on OpenSea, for example doodles-official.',
          }),
        ],
      },
      {
        id: 'accountNfts',
        label: 'List NFTs owned by a wallet',
        method: 'GET',
        path: '/chain/{chain}/account/{address}/nfts',
        pathFields: { chain: 'chain', address: 'address' },
        query: { limit: 'limit' },
        resultKey: 'nfts',
        fields: [
          S('chain', 'Chain', ['ethereum', 'polygon', 'base', 'arbitrum', 'optimism'], 'ethereum', {
            help: 'The blockchain the wallet uses.',
          }),
          T('address', 'Wallet address', '', {
            required: true,
            placeholder: '0x…',
            help: 'The public wallet address to inspect.',
          }),
          N('limit', 'NFTs to return', 20, { help: 'How many NFTs to return, up to 50.' }),
        ],
      },
    ],
  },
];
