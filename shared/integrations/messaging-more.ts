import { A, N, S, T, leaf } from './base';
import type { IntegrationDef } from './base';

export const MESSAGING_MORE_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'plivo',
    label: 'Plivo',
    description: 'Send SMS messages and read message history and account details with Plivo.',
    icon: 'Phone',
    accent: 'coral',
    baseUrl: 'https://api.plivo.com/v1',
    auth: {
      kind: 'basic',
      usernameLabel: 'Auth ID',
      usernamePlaceholder: 'MA…',
      passwordLabel: 'Auth token',
      help: 'Find your Auth ID and Auth token on the Plivo console dashboard under Overview.',
    },
    aliases: ['sms', 'text message', 'phone', 'messaging'],
    operations: [
      {
        id: 'sendMessage',
        label: 'Send SMS',
        method: 'POST',
        path: '/Account/{username}/Message/',
        pathFields: { username: 'username' },
        body: {
          src: leaf('src'),
          dst: leaf('dst'),
          text: leaf('text'),
        },
        fields: [
          T('src', 'From number', '', {
            required: true,
            placeholder: '+14155551234',
            help: 'A Plivo phone number you own or an approved sender ID.',
          }),
          T('dst', 'To number', '', {
            required: true,
            placeholder: '+14155559876',
            help: 'Recipient phone number in international format. Separate several numbers with < to send a bulk message.',
          }),
          A('text', 'Message', '', { required: true, help: 'The SMS text to send.' }),
        ],
      },
      {
        id: 'listMessages',
        label: 'List messages',
        method: 'GET',
        path: '/Account/{username}/Message/',
        pathFields: { username: 'username' },
        query: { limit: 'limit', offset: 'offset', message_direction: 'direction' },
        resultKey: 'objects',
        fields: [
          N('limit', 'Messages per page', 20, { help: 'Use 1 to 20. The API maximum is 20.' }),
          N('offset', 'Offset', 0, { help: 'Number of message records to skip.' }),
          S('direction', 'Direction', ['', 'inbound', 'outbound'], '', {
            help: 'Optional. Filter by inbound or outbound messages.',
          }),
        ],
      },
      {
        id: 'getAccount',
        label: 'Get account details',
        method: 'GET',
        path: '/Account/{username}/',
        pathFields: { username: 'username' },
        fields: [],
      },
    ],
  },
  {
    id: 'messagebird',
    label: 'MessageBird',
    description: 'Send SMS messages and read message history and account balance with MessageBird (Bird).',
    icon: 'MessageCircle',
    accent: 'teal',
    baseUrl: 'https://rest.messagebird.com',
    auth: {
      kind: 'header',
      headerName: 'Authorization',
      tokenLabel: 'MessageBird access key',
      tokenPlaceholder: 'AccessKey live_…',
      tokenHelp:
        "Create an access key in the MessageBird or Bird dashboard under Developers → Access keys. Enter it here as 'AccessKey <your-key>' including the AccessKey prefix.",
    },
    aliases: ['bird', 'sms', 'text message', 'messaging'],
    operations: [
      {
        id: 'sendMessage',
        label: 'Send SMS',
        method: 'POST',
        path: '/messages',
        contentType: 'form',
        body: {
          originator: leaf('originator'),
          recipients: leaf('recipients'),
          body: leaf('body'),
        },
        fields: [
          T('originator', 'From number or sender ID', '', {
            required: true,
            help: 'A phone number or an approved alphanumeric sender ID.',
          }),
          T('recipients', 'To numbers', '', {
            required: true,
            help: 'One or more phone numbers in international format, separated by commas.',
          }),
          A('body', 'Message', '', { required: true, help: 'The SMS text to send.' }),
        ],
      },
      {
        id: 'listMessages',
        label: 'List messages',
        method: 'GET',
        path: '/messages',
        query: { limit: 'limit', offset: 'offset', status: 'status', direction: 'direction' },
        resultKey: 'items',
        fields: [
          N('limit', 'Messages per page', 20, { help: 'Use 1 to 100.' }),
          N('offset', 'Offset', 0, { help: 'Number of messages to skip.' }),
          S('status', 'Status', ['', 'scheduled', 'sent', 'buffered', 'delivered', 'expired', 'delivery_failed'], '', {
            help: 'Optional. Filter by delivery status.',
          }),
          S('direction', 'Direction', ['', 'mt', 'mo'], '', {
            help: 'Optional. mt is sent, mo is received.',
          }),
        ],
      },
      {
        id: 'getBalance',
        label: 'Get balance',
        method: 'GET',
        path: '/balance',
        fields: [],
      },
    ],
  },
  {
    id: 'sinch',
    label: 'Sinch',
    description: 'Send SMS batches and check batch status with the Sinch SMS API.',
    icon: 'MessageSquare',
    accent: 'cyan',
    baseUrl: 'https://us.sms.api.sinch.com/xms/v1',
    baseUrlField: {
      key: 'sinchUrl',
      label: 'Sinch API base URL',
      defaultValue: 'https://us.sms.api.sinch.com/xms/v1',
      help: 'Use https://us.sms.api.sinch.com/xms/v1, or replace us with eu, au, br, or ca for your region.',
    },
    auth: {
      kind: 'bearer',
      tokenLabel: 'Sinch API token',
      tokenPlaceholder: '…',
      tokenHelp:
        'Find the API token and Service Plan ID in the Sinch dashboard under SMS → APIs → REST configuration. The standalone SMS API is end-of-sale for new accounts; new projects should use the Sinch Conversation API.',
    },
    sharedFields: [
      T('servicePlanId', 'Service Plan ID', '', {
        required: true,
        help: 'The service plan ID shown with your API token in the Sinch dashboard.',
      }),
    ],
    aliases: ['sms', 'text message', 'batches', 'messaging'],
    operations: [
      {
        id: 'sendMessage',
        label: 'Send SMS batch',
        method: 'POST',
        path: '/{servicePlanId}/batches',
        pathFields: { servicePlanId: 'servicePlanId' },
        body: {
          from: leaf('from'),
          to: leaf('to', { as: 'json' }),
          body: leaf('text'),
        },
        fields: [
          T('from', 'From number', '', {
            required: true,
            placeholder: '+15551234567',
            help: 'A Sinch virtual number on your account.',
          }),
          T('to', 'To numbers (JSON array)', '["+15551234567"]', {
            required: true,
            help: 'JSON array of recipient phone numbers in international format.',
          }),
          A('text', 'Message', '', { required: true, help: 'The SMS text to send.' }),
        ],
      },
      {
        id: 'getBatch',
        label: 'Get batch',
        method: 'GET',
        path: '/{servicePlanId}/batches/{batchId}',
        pathFields: { servicePlanId: 'servicePlanId', batchId: 'batchId' },
        fields: [
          T('batchId', 'Batch ID', '', {
            required: true,
            help: 'The batch ID returned when you send a message.',
          }),
        ],
      },
      {
        id: 'listBatches',
        label: 'List batches',
        method: 'GET',
        path: '/{servicePlanId}/batches',
        pathFields: { servicePlanId: 'servicePlanId' },
        query: { page: 'page', page_size: 'pageSize' },
        resultKey: 'batches',
        fields: [
          N('page', 'Page', 0, { help: 'Starts at 0.' }),
          N('pageSize', 'Batches per page', 30, { help: 'Use 1 to 100.' }),
        ],
      },
    ],
  },
  {
    id: 'clickatell',
    label: 'Clickatell',
    description: 'Send single or bulk SMS messages with Clickatell.',
    icon: 'Send',
    accent: 'amber',
    baseUrl: 'https://platform.clickatell.com',
    auth: {
      kind: 'header',
      headerName: 'Authorization',
      tokenLabel: 'Clickatell API key',
      tokenPlaceholder: '…',
      tokenHelp:
        'Create an SMS integration in the Clickatell portal and copy its API key. Send the key as-is; the REST API does not use a Bearer prefix.',
    },
    aliases: ['sms', 'text message', 'bulk sms', 'messaging'],
    operations: [
      {
        id: 'sendMessage',
        label: 'Send SMS',
        method: 'POST',
        path: '/messages',
        body: {
          content: leaf('content'),
          to: leaf('to', { as: 'json' }),
          from: leaf('from', { optional: true }),
        },
        fields: [
          T('to', 'To numbers (JSON array)', '["2799900001"]', {
            required: true,
            rows: 2,
            help: 'JSON array of recipient phone numbers in international format, without a + sign.',
          }),
          A('content', 'Message', '', { required: true, help: 'The SMS text to send.' }),
          T('from', 'From number', '', {
            help: 'Optional sender number or short code for two-way integrations.',
          }),
        ],
      },
      {
        id: 'sendBulk',
        label: 'Send bulk SMS',
        method: 'POST',
        path: '/messages/rest/bulk',
        body: { messageList: leaf('messageList', { as: 'json' }) },
        fields: [
          T('messageList', 'Messages (JSON array)', '[{"content":"Hello","to":["2799900001"]}]', {
            required: true,
            rows: 6,
            help: 'JSON array of messages. Each item needs content and a to array of phone numbers.',
          }),
        ],
      },
      {
        id: 'sendHttpGet',
        label: 'Send SMS with GET',
        method: 'GET',
        path: '/messages/http/send',
        query: { apiKey: 'token', to: 'to', from: 'from', content: 'content' },
        fields: [
          T('to', 'To phone number', '', { required: true, help: 'Recipient phone number in international format.' }),
          T('from', 'From number', '', { help: 'Optional sender number for two-way integrations.' }),
          A('content', 'Message', '', { required: true, help: 'The SMS text to send.' }),
        ],
      },
    ],
  },
  {
    id: 'telnyx',
    label: 'Telnyx',
    description: 'Send SMS messages and read message, phone number, and messaging profile details with Telnyx.',
    icon: 'Phone',
    accent: 'iris',
    baseUrl: 'https://api.telnyx.com/v2',
    auth: {
      kind: 'bearer',
      tokenLabel: 'Telnyx API key',
      tokenPlaceholder: 'KEY…',
      tokenHelp: 'Create an API key in the Telnyx Mission Control portal under Auth → API Keys.',
    },
    aliases: ['sms', 'text message', 'phone', 'messaging'],
    operations: [
      {
        id: 'sendMessage',
        label: 'Send SMS',
        method: 'POST',
        path: '/messages',
        body: {
          from: leaf('from'),
          to: leaf('to'),
          text: leaf('text'),
          messaging_profile_id: leaf('messagingProfileId', { optional: true }),
        },
        fields: [
          T('from', 'From number', '', {
            required: true,
            placeholder: '+15551234567',
            help: 'A Telnyx phone number assigned to a messaging profile.',
          }),
          T('to', 'To number', '', {
            required: true,
            placeholder: '+15559876543',
            help: 'Recipient phone number in international format.',
          }),
          A('text', 'Message', '', { required: true, help: 'The SMS text to send.' }),
          T('messagingProfileId', 'Messaging profile ID', '', {
            help: 'Optional. Overrides the default messaging profile for this send.',
          }),
        ],
      },
      {
        id: 'getMessage',
        label: 'Get message',
        method: 'GET',
        path: '/messages/{messageId}',
        pathFields: { messageId: 'messageId' },
        fields: [
          T('messageId', 'Message ID', '', {
            required: true,
            help: 'The message ID returned when you send a message.',
          }),
        ],
      },
      {
        id: 'listPhoneNumbers',
        label: 'List phone numbers',
        method: 'GET',
        path: '/phone_numbers',
        query: { 'page[size]': 'pageSize' },
        resultKey: 'data',
        fields: [N('pageSize', 'Numbers per page', 20, { help: 'Use 1 to 250.' })],
      },
      {
        id: 'listMessagingProfiles',
        label: 'List messaging profiles',
        method: 'GET',
        path: '/messaging_profiles',
        query: { 'page[size]': 'pageSize' },
        resultKey: 'data',
        fields: [N('pageSize', 'Profiles per page', 20, { help: 'Use 1 to 250.' })],
      },
    ],
  },
  {
    id: 'pushover',
    label: 'Pushover',
    description: 'Send push notifications to your phone or desktop and check emergency receipts with Pushover.',
    icon: 'Megaphone',
    accent: 'rose',
    baseUrl: 'https://api.pushover.net/1',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Pushover application token', '', {
        required: true,
        help: 'Register an application in Pushover under Apps & API Keys to get an application API token.',
      }),
      T('user', 'Pushover user key', '', {
        required: true,
        help: 'Find your user key or a group key on the Pushover dashboard after you sign in.',
      }),
    ],
    aliases: ['push notification', 'notify', 'alert', 'phone', 'emergency'],
    operations: [
      {
        id: 'sendMessage',
        label: 'Send notification',
        method: 'POST',
        path: '/messages.json',
        body: {
          token: leaf('token'),
          user: leaf('user'),
          message: leaf('message'),
          title: leaf('title', { optional: true }),
          priority: leaf('priority', { as: 'number' }),
        },
        fields: [
          A('message', 'Message', '', { required: true, help: 'Notification text, up to 1024 characters.' }),
          T('title', 'Title', '', { help: 'Optional title shown in bold on the notification.' }),
          S('priority', 'Priority', ['-2', '-1', '0', '1', '2'], '0', {
            help: 'Use -2 silent, -1 quiet, 0 normal, 1 high, or 2 emergency. Emergency messages return a receipt to check later.',
          }),
        ],
      },
      {
        id: 'validateUser',
        label: 'Validate user or group key',
        method: 'POST',
        path: '/users/validate.json',
        body: { token: leaf('token'), user: leaf('user') },
        fields: [],
      },
      {
        id: 'getReceipt',
        label: 'Get emergency receipt',
        method: 'GET',
        path: '/receipts/{receipt}.json',
        pathFields: { receipt: 'receipt' },
        query: { token: 'token' },
        fields: [
          T('receipt', 'Receipt ID', '', {
            required: true,
            help: 'The receipt returned when you send an emergency-priority message.',
          }),
        ],
      },
    ],
  },
  {
    id: 'pushbullet',
    label: 'Pushbullet',
    description: 'Send notes and pushes and read your pushes and devices with Pushbullet.',
    icon: 'MessagesSquare',
    accent: 'cyan',
    baseUrl: 'https://api.pushbullet.com/v2',
    auth: {
      kind: 'header',
      headerName: 'Access-Token',
      tokenLabel: 'Pushbullet access token',
      tokenPlaceholder: 'o.…',
      tokenHelp: 'Create an access token in Pushbullet under Settings → Account → Access Tokens.',
    },
    aliases: ['push notification', 'notify', 'devices', 'note', 'messaging'],
    operations: [
      {
        id: 'createPush',
        label: 'Send note',
        method: 'POST',
        path: '/pushes',
        body: { type: 'note', title: leaf('title'), body: leaf('body') },
        fields: [
          T('title', 'Title', '', { required: true, help: 'The note title shown on your devices.' }),
          A('body', 'Message', '', { required: true, help: 'The note text to send.' }),
        ],
      },
      {
        id: 'listPushes',
        label: 'List pushes',
        method: 'GET',
        path: '/pushes',
        query: { limit: 'limit' },
        resultKey: 'pushes',
        fields: [N('limit', 'Pushes to return', 20, { help: 'Use 1 to 500.' })],
      },
      {
        id: 'listDevices',
        label: 'List devices',
        method: 'GET',
        path: '/devices',
        resultKey: 'devices',
        fields: [],
      },
      {
        id: 'getCurrentUser',
        label: 'Get current user',
        method: 'GET',
        path: '/users/me',
        fields: [],
      },
    ],
  },
  {
    id: 'onesignal',
    label: 'OneSignal',
    description: 'Send push notifications and read notification history with OneSignal.',
    icon: 'Megaphone',
    accent: 'iris',
    baseUrl: 'https://api.onesignal.com',
    auth: {
      kind: 'header',
      headerName: 'Authorization',
      tokenLabel: 'OneSignal app API key',
      tokenPlaceholder: 'Key os_v2_app_…',
      tokenHelp:
        "Create an App API key in the OneSignal dashboard under Settings → Keys & IDs. Enter it here with the Key prefix, for example 'Key os_v2_app_…'.",
    },
    sharedFields: [
      T('appId', 'OneSignal App ID', '', {
        required: true,
        help: 'Find the App ID in the OneSignal dashboard under Settings → Keys & IDs.',
      }),
    ],
    aliases: ['push notification', 'notify', 'mobile push', 'messaging'],
    operations: [
      {
        id: 'createNotification',
        label: 'Send push notification',
        method: 'POST',
        path: '/notifications',
        queryFixed: { c: 'push' },
        body: {
          app_id: leaf('appId'),
          target_channel: 'push',
          contents: { en: leaf('message') },
          included_segments: [leaf('segment')],
        },
        fields: [
          A('message', 'Message', '', { required: true, help: 'The notification text sent to subscribers.' }),
          T('segment', 'Segment', 'Subscribed Users', {
            required: true,
            help: 'Target segment name, for example Subscribed Users or a custom segment from your OneSignal dashboard.',
          }),
        ],
      },
      {
        id: 'viewNotification',
        label: 'Get notification',
        method: 'GET',
        path: '/notifications/{notificationId}',
        pathFields: { notificationId: 'notificationId' },
        query: { app_id: 'appId' },
        fields: [
          T('notificationId', 'Notification ID', '', {
            required: true,
            help: 'The id returned when you send a notification.',
          }),
        ],
      },
      {
        id: 'viewNotifications',
        label: 'List notifications',
        method: 'GET',
        path: '/notifications',
        query: { app_id: 'appId', limit: 'limit', offset: 'offset' },
        resultKey: 'notifications',
        fields: [
          N('limit', 'Notifications to return', 20, { help: 'Use 1 to 50.' }),
          N('offset', 'Offset', 0, { help: 'Start at 0 for the newest notifications.' }),
        ],
      },
    ],
  },
];
