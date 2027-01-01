import { J, N, T, leaf } from './base';
import type { IntegrationDef } from './base';

export const SHIPPING_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'shipengine',
    label: 'ShipEngine',
    description: 'List shipments, labels, and carriers, and track packages with ShipEngine.',
    icon: 'PackageOpen',
    accent: 'teal',
    baseUrl: 'https://api.shipengine.com/v1',
    auth: {
      kind: 'header',
      headerName: 'API-Key',
      tokenLabel: 'ShipEngine API key',
      tokenPlaceholder: 'se_test_…',
      tokenHelp: 'Copy an API key from the ShipEngine dashboard under API Keys. Test keys work without buying labels.',
    },
    aliases: ['shipping', 'labels', 'carrier', 'tracking', 'shipstation', 'parcel'],
    operations: [
      {
        id: 'listShipments',
        label: 'List shipments',
        method: 'GET',
        path: '/shipments',
        query: { page: 'page', page_size: 'pageSize' },
        resultKey: 'shipments',
        fields: [
          N('page', 'Page', 1, { help: 'Page number to read, starting at 1.' }),
          N('pageSize', 'Page size', 25, { help: 'How many shipments each page returns, up to 100.' }),
        ],
      },
      {
        id: 'listCarriers',
        label: 'List carriers',
        method: 'GET',
        path: '/carriers',
        query: { page: 'page', page_size: 'pageSize' },
        resultKey: 'carriers',
        fields: [
          N('page', 'Page', 1, { help: 'Page number to read, starting at 1.' }),
          N('pageSize', 'Page size', 25, { help: 'How many carriers each page returns, up to 100.' }),
        ],
      },
      {
        id: 'listLabels',
        label: 'List labels',
        method: 'GET',
        path: '/labels',
        query: { label_status: 'labelStatus', page: 'page', page_size: 'pageSize' },
        resultKey: 'labels',
        fields: [
          T('labelStatus', 'Label status', '', {
            placeholder: 'completed',
            help: 'Optional: processing, completed, error, or voided. Leave blank for all labels.',
          }),
          N('page', 'Page', 1, { help: 'Page number to read, starting at 1.' }),
          N('pageSize', 'Page size', 25, { help: 'How many labels each page returns, up to 100.' }),
        ],
      },
      {
        id: 'track',
        label: 'Track a package',
        method: 'GET',
        path: '/tracking',
        query: { carrier_code: 'carrierCode', tracking_number: 'trackingNumber' },
        fields: [
          T('carrierCode', 'Carrier code', '', {
            placeholder: 'usps',
            required: true,
            help: 'Carrier code from the carrier list, for example usps, ups, fedex, or dhl_express.',
          }),
          T('trackingNumber', 'Tracking number', '', {
            placeholder: '1Z…',
            required: true,
            help: 'The tracking number to look up.',
          }),
        ],
      },
    ],
  },
  {
    id: 'shippo',
    label: 'Shippo',
    description: 'Create shipments, compare shipping rates, and list labels and tracks in Shippo.',
    icon: 'PackageOpen',
    accent: 'iris',
    baseUrl: 'https://api.goshippo.com',
    headers: { 'SHIPPO-API-VERSION': '2018-02-08' },
    auth: {
      kind: 'header',
      headerName: 'Authorization',
      tokenLabel: 'Shippo API token',
      tokenPlaceholder: 'ShippoToken shippo_test_…',
      tokenHelp: 'Enter ShippoToken followed by your token, for example: ShippoToken shippo_test_abc123. Test tokens are free.',
    },
    aliases: ['shipping', 'rates', 'labels', 'parcels', 'carrier'],
    operations: [
      {
        id: 'listShipments',
        label: 'List shipments',
        method: 'GET',
        path: '/shipments/',
        query: { page: 'page' },
        resultKey: 'results',
        fields: [N('page', 'Page', 1, { help: 'Page number to read, starting at 1.' })],
      },
      {
        id: 'getShipment',
        label: 'Get shipment',
        method: 'GET',
        path: '/shipments/{shipmentId}/',
        pathFields: { shipmentId: 'shipmentId' },
        fields: [
          T('shipmentId', 'Shipment ID', '', {
            required: true,
            help: 'The shipment object ID from a list or create step.',
          }),
        ],
      },
      {
        id: 'listTransactions',
        label: 'List label transactions',
        method: 'GET',
        path: '/transactions/',
        query: { page: 'page' },
        resultKey: 'results',
        fields: [N('page', 'Page', 1, { help: 'Page number to read, starting at 1.' })],
      },
      {
        id: 'createShipment',
        label: 'Create shipment and get rates',
        method: 'POST',
        path: '/shipments/',
        body: {
          address_from: leaf('addressFrom', { as: 'json' }),
          address_to: leaf('addressTo', { as: 'json' }),
          parcels: leaf('parcels', { as: 'json' }),
          async: false,
        },
        fields: [
          J(
            'addressFrom',
            'From address (JSON)',
            '{\n  "name": "Ada Lovelace",\n  "street1": "215 Clayton St",\n  "city": "San Francisco",\n  "state": "CA",\n  "zip": "94117",\n  "country": "US"\n}',
            { rows: 6, help: 'Sender address as JSON. Use {{ $json.field }} to fill values from earlier steps.' },
          ),
          J(
            'addressTo',
            'To address (JSON)',
            '{\n  "name": "Grace Hopper",\n  "street1": "400 Market St",\n  "city": "San Francisco",\n  "state": "CA",\n  "zip": "94105",\n  "country": "US"\n}',
            { rows: 6, help: 'Recipient address as JSON.' },
          ),
          J(
            'parcels',
            'Parcels (JSON)',
            '[\n  {\n    "length": "5",\n    "width": "5",\n    "height": "5",\n    "distance_unit": "in",\n    "weight": "2",\n    "mass_unit": "lb"\n  }\n]',
            { rows: 8, help: 'One or more parcels as a JSON list with size and weight.' },
          ),
        ],
      },
    ],
  },
  {
    id: 'aftership',
    label: 'AfterShip',
    description: 'Track packages, create tracking records, and list couriers with AfterShip.',
    icon: 'PackageOpen',
    accent: 'coral',
    baseUrl: 'https://api.aftership.com/tracking/2026-07',
    auth: {
      kind: 'header',
      headerName: 'as-api-key',
      tokenLabel: 'AfterShip API key',
      tokenPlaceholder: 'asat_…',
      tokenHelp: 'Create an API key under AfterShip Settings → API keys and paste it here.',
    },
    aliases: ['shipping', 'tracking', 'courier', 'parcel', 'delivery'],
    operations: [
      {
        id: 'listTrackings',
        label: 'List trackings',
        method: 'GET',
        path: '/trackings',
        query: { limit: 'limit', keyword: 'keyword' },
        resultKey: 'data.trackings',
        fields: [
          N('limit', 'Limit', 10, { help: 'How many trackings to return (1 to 200).' }),
          T('keyword', 'Search keyword', '', {
            help: 'Optional tracking number, order ID, or title text to filter by.',
          }),
        ],
      },
      {
        id: 'createTracking',
        label: 'Create tracking',
        method: 'POST',
        path: '/trackings',
        body: {
          tracking_number: leaf('trackingNumber'),
          slug: leaf('slug', { optional: true }),
        },
        fields: [
          T('trackingNumber', 'Tracking number', '', {
            required: true,
            placeholder: '9405511202575421535949',
            help: 'The tracking number the carrier gave you.',
          }),
          T('slug', 'Courier code', '', {
            placeholder: 'usps',
            help: 'Optional courier code, for example usps or dhl-germany. Leave blank to let AfterShip detect it.',
          }),
        ],
      },
      {
        id: 'listCouriers',
        label: 'List couriers',
        method: 'GET',
        path: '/couriers',
        query: { active: 'active' },
        resultKey: 'data.couriers',
        fields: [
          T('active', 'Only active couriers', '', {
            placeholder: 'true',
            help: 'Optional: true lists only couriers you have enabled. Leave blank for all couriers.',
          }),
        ],
      },
    ],
  },
  {
    id: '17track',
    label: '17TRACK',
    description: 'Register tracking numbers and fetch tracking details for carriers worldwide with 17TRACK.',
    icon: 'PackageOpen',
    accent: 'amber',
    baseUrl: 'https://api.17track.net/track/v2.4',
    auth: {
      kind: 'header',
      headerName: '17token',
      tokenLabel: '17TRACK API key',
      tokenPlaceholder: '…',
      tokenHelp: 'Copy your API key from the 17TRACK API admin page under Settings → Security.',
    },
    aliases: ['shipping', 'tracking', 'parcel', 'delivery', 'carrier', '17track'],
    operations: [
      {
        id: 'register',
        label: 'Register tracking number',
        method: 'POST',
        path: '/register',
        body: [
          {
            number: leaf('trackingNumber'),
            carrier: leaf('carrier', { optional: true, as: 'number' }),
            tag: leaf('tag', { optional: true }),
          },
        ],
        fields: [
          T('trackingNumber', 'Tracking number', '', {
            required: true,
            placeholder: 'RR123456789CN',
            help: 'The tracking number to register. 17TRACK then tracks it in the background.',
          }),
          T('carrier', 'Carrier code', '', {
            placeholder: '3011',
            help: 'Optional numeric 17TRACK carrier code. Leave blank to detect the carrier automatically.',
          }),
          T('tag', 'Tag', '', {
            help: 'Optional label to help find this shipment later, for example your order number.',
          }),
        ],
      },
      {
        id: 'getTrackInfo',
        label: 'Get tracking details',
        method: 'POST',
        path: '/gettrackinfo',
        body: [
          {
            number: leaf('trackingNumber'),
            carrier: leaf('carrier', { optional: true, as: 'number' }),
          },
        ],
        fields: [
          T('trackingNumber', 'Tracking number', '', {
            required: true,
            help: 'A registered tracking number to read the latest results for.',
          }),
          T('carrier', 'Carrier code', '', {
            placeholder: '3011',
            help: 'Optional numeric carrier code. Leave blank if you do not know it.',
          }),
        ],
      },
      {
        id: 'getTrackList',
        label: 'Search trackings',
        method: 'POST',
        path: '/gettracklist',
        body: {
          page_no: leaf('page', { as: 'number' }),
          number: leaf('filterNumbers', { optional: true }),
        },
        fields: [
          N('page', 'Page', 1, { help: 'Page number to read, starting at 1.' }),
          T('filterNumbers', 'Filter by tracking numbers', '', {
            help: 'Optional comma-separated tracking numbers, up to 200.',
          }),
        ],
      },
      {
        id: 'getQuota',
        label: 'Get quota',
        method: 'POST',
        path: '/getquota',
      },
    ],
  },
  {
    id: 'ship24',
    label: 'Ship24',
    description: 'Track shipments from many couriers, check results, and list couriers with Ship24.',
    icon: 'PackageOpen',
    accent: 'cyan',
    baseUrl: 'https://api.ship24.com/public/v1',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Ship24 API key',
      tokenPlaceholder: 'apik_…',
      tokenHelp: 'Copy an API key from the Ship24 dashboard under Integrations → API keys.',
    },
    aliases: ['shipping', 'tracking', 'parcel', 'courier', 'delivery'],
    operations: [
      {
        id: 'track',
        label: 'Track a shipment now',
        method: 'POST',
        path: '/trackers/track',
        body: { trackingNumber: leaf('trackingNumber') },
        fields: [
          T('trackingNumber', 'Tracking number', '', {
            required: true,
            placeholder: '9400115901047177598206',
            help: 'The tracking number to track. Ship24 detects the courier when it can.',
          }),
        ],
      },
      {
        id: 'createTracker',
        label: 'Create tracker',
        method: 'POST',
        path: '/trackers',
        body: { trackingNumber: leaf('trackingNumber') },
        fields: [
          T('trackingNumber', 'Tracking number', '', {
            required: true,
            help: 'The tracking number to start tracking in the background.',
          }),
        ],
      },
      {
        id: 'getResults',
        label: 'Get tracker results',
        method: 'GET',
        path: '/trackers/{trackerId}/results',
        pathFields: { trackerId: 'trackerId' },
        fields: [
          T('trackerId', 'Tracker ID', '', {
            required: true,
            help: 'The trackerId returned by Create tracker or Track a shipment now.',
          }),
        ],
      },
      {
        id: 'listCouriers',
        label: 'List couriers',
        method: 'GET',
        path: '/couriers',
      },
    ],
  },
  {
    id: 'trackingmore',
    label: 'TrackingMore',
    description: 'Create and read tracking records, and list supported couriers with TrackingMore.',
    icon: 'PackageOpen',
    accent: 'rose',
    baseUrl: 'https://api.trackingmore.com/v4',
    auth: {
      kind: 'header',
      headerName: 'Tracking-Api-Key',
      tokenLabel: 'TrackingMore API key',
      tokenPlaceholder: '…',
      tokenHelp: 'Create an API key in the TrackingMore admin portal under Developer → API Key.',
    },
    aliases: ['shipping', 'tracking', 'parcel', 'carrier', 'delivery'],
    operations: [
      {
        id: 'createTracking',
        label: 'Create tracking',
        method: 'POST',
        path: '/trackings/create',
        body: {
          tracking_number: leaf('trackingNumber'),
          courier_code: leaf('courierCode'),
        },
        fields: [
          T('trackingNumber', 'Tracking number', '', {
            required: true,
            placeholder: '771066256450',
            help: 'The tracking number from the carrier.',
          }),
          T('courierCode', 'Courier code', '', {
            required: true,
            placeholder: 'usps',
            help: 'Carrier code from the TrackingMore courier list, for example usps, fedex, or dhl.',
          }),
        ],
      },
      {
        id: 'getTrackings',
        label: 'Get tracking results',
        method: 'GET',
        path: '/trackings/get',
        query: { tracking_numbers: 'trackingNumbers', courier_code: 'courierCode' },
        resultKey: 'data.trackings',
        fields: [
          T('trackingNumbers', 'Tracking numbers', '', {
            required: true,
            help: 'One or more tracking numbers separated by commas.',
          }),
          T('courierCode', 'Courier code', '', {
            help: 'Optional courier code to narrow the lookup.',
          }),
        ],
      },
      {
        id: 'listCouriers',
        label: 'List all couriers',
        method: 'GET',
        path: '/couriers/all',
        resultKey: 'data',
      },
    ],
  },
  {
    id: 'delhivery',
    label: 'Delhivery',
    description: 'Track Delhivery packages and check Indian pincode serviceability with Delhivery.',
    icon: 'PackageOpen',
    accent: 'teal',
    baseUrl: 'https://track.delhivery.com',
    auth: {
      kind: 'header',
      headerName: 'Authorization',
      tokenLabel: 'Delhivery API token',
      tokenPlaceholder: 'Token …',
      tokenHelp:
        'Enter Token followed by your token, for example: Token abc123. Copy the token from Delhivery One under Settings → API Setup. Use staging-express.delhivery.com for a staging token.',
    },
    aliases: ['shipping', 'tracking', 'parcel', 'india', 'delivery', 'pincode'],
    operations: [
      {
        id: 'track',
        label: 'Track by waybill',
        method: 'GET',
        path: '/api/v1/packages/json/',
        query: { waybill: 'waybill' },
        fields: [
          T('waybill', 'Waybill number', '', {
            required: true,
            placeholder: '1122345678722',
            help: 'The Delhivery waybill (AWB) number from the shipping label.',
          }),
        ],
      },
      {
        id: 'trackByRef',
        label: 'Track by order reference',
        method: 'GET',
        path: '/api/v1/packages/json/',
        query: { ref_ids: 'refIds' },
        fields: [
          T('refIds', 'Order reference ID', '', {
            required: true,
            help: 'Your own order reference ID from the store.',
          }),
        ],
      },
      {
        id: 'checkPincode',
        label: 'Check pincode serviceability',
        method: 'GET',
        path: '/c/api/pin-codes/json/',
        query: { filter_codes: 'pincode' },
        fields: [
          T('pincode', 'Pincode', '', {
            required: true,
            placeholder: '110001',
            help: 'Six-digit Indian pincode to check for pickup and delivery.',
          }),
        ],
      },
    ],
  },
  {
    id: 'shiprocket',
    label: 'Shiprocket',
    description: 'List orders, read order details, and track shipments with Shiprocket.',
    icon: 'Send',
    accent: 'coral',
    baseUrl: 'https://apiv2.shiprocket.in/v1/external',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Shiprocket API token',
      tokenPlaceholder: 'eyJ…',
      tokenHelp:
        'Create an API user under Shiprocket Settings → API → API Users. Get a token from POST https://apiv2.shiprocket.in/v1/external/auth/login with the API user email and password, then paste the token here. Tokens last about 10 days.',
    },
    aliases: ['shipping', 'orders', 'tracking', 'parcel', 'india', 'delivery'],
    operations: [
      {
        id: 'listOrders',
        label: 'List orders',
        method: 'GET',
        path: '/orders',
        query: { page: 'page', search: 'search' },
        fields: [
          N('page', 'Page', 1, { help: 'Page number to read, starting at 1.' }),
          T('search', 'Search', '', {
            help: 'Optional order number, customer name, or phone text to filter by.',
          }),
        ],
      },
      {
        id: 'getOrder',
        label: 'Get order',
        method: 'GET',
        path: '/orders/show/{id}',
        pathFields: { id: 'id' },
        fields: [
          T('id', 'Order ID', '', {
            required: true,
            help: 'The Shiprocket order ID from a list or order step.',
          }),
        ],
      },
      {
        id: 'trackShipment',
        label: 'Track shipment',
        method: 'GET',
        path: '/courier/track/shipment/{shipmentId}',
        pathFields: { shipmentId: 'shipmentId' },
        fields: [
          T('shipmentId', 'Shipment ID', '', {
            required: true,
            help: 'The Shiprocket shipment ID from the order details.',
          }),
        ],
      },
    ],
  },
];
