import { J, N, S, T, leaf } from './base';
import type { IntegrationDef } from './base';

/**
 * Email, phone, and IP validation services. These nodes help a workflow check
 * lead quality before a message is sent or a record is saved.
 */
export const VERIFY_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'numverify',
    label: 'Numverify',
    description: 'Check that a phone number is valid and see its country, carrier, and line type.',
    icon: 'Phone',
    accent: 'teal',
    baseUrl: 'https://apilayer.net/api',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'APILayer access key', '', {
        required: true,
        placeholder: 'your access key',
        help: 'Create a free key for Numverify at apilayer.com, then paste the access key here.',
      }),
    ],
    aliases: ['phone', 'phone validation', 'number lookup', 'sms check', 'apilayer'],
    operations: [
      {
        id: 'validate',
        label: 'Validate phone number',
        method: 'GET',
        path: '/validate',
        query: { access_key: 'token', number: 'number', country_code: 'countryCode' },
        fields: [
          T('number', 'Phone number', '{{ $json.phone }}', {
            required: true,
            placeholder: '14158586273',
            help: 'Phone number to check. Use the full international number with the country prefix, or add a country code below.',
          }),
          T('countryCode', 'Country code (optional)', '', {
            placeholder: 'US',
            help: 'Two-letter country code. Needed only when the number is written in local format.',
          }),
        ],
      },
      {
        id: 'countries',
        label: 'List supported countries',
        method: 'GET',
        path: '/countries',
        query: { access_key: 'token' },
      },
    ],
  },
  {
    id: 'mailboxlayer',
    label: 'Mailboxlayer',
    description: 'Check an email address for valid syntax, a real mail domain, and a working mailbox.',
    icon: 'Mail',
    accent: 'iris',
    baseUrl: 'https://apilayer.net/api',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'APILayer access key', '', {
        required: true,
        placeholder: 'your access key',
        help: 'Create a free key for Mailboxlayer at apilayer.com, then paste the access key here.',
      }),
    ],
    aliases: ['email validation', 'email check', 'verify email', 'apilayer'],
    operations: [
      {
        id: 'check',
        label: 'Check email address',
        method: 'GET',
        path: '/check',
        query: {
          access_key: 'token',
          email: 'email',
          smtp: 'smtp',
          catch_all: 'catchAll',
        },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'name@example.com',
            help: 'The address to check. Use {{ $json.email }} to read it from an earlier step.',
          }),
          S('smtp', 'Mailbox check', ['1', '0'], '1', {
            help: 'Set to 1 to ask the mail server if the mailbox exists. Set to 0 for a faster syntax and domain check.',
          }),
          S('catchAll', 'Catch-all check', ['0', '1'], '0', {
            help: 'Set to 1 to find domains that accept every address. This takes longer.',
          }),
        ],
      },
      {
        id: 'bulkCheck',
        label: 'Check many email addresses',
        method: 'GET',
        path: '/bulk_check',
        query: { access_key: 'token', emails: 'emails', smtp: 'smtp' },
        emitArray: true,
        fields: [
          T('emails', 'Email addresses', '{{ $json.emails }}', {
            required: true,
            placeholder: 'one@example.com,two@example.com',
            help: 'Comma-separated email addresses. Bulk checks need a Professional Plus or Enterprise Plus plan.',
          }),
          S('smtp', 'Mailbox check', ['1', '0'], '1', {
            help: 'Set to 1 to ask the mail server if each mailbox exists. Set to 0 for a faster check.',
          }),
        ],
      },
    ],
  },
  {
    id: 'zerobounce',
    label: 'ZeroBounce',
    description: 'Validate email addresses and check how many ZeroBounce credits your account has left.',
    icon: 'ScanText',
    accent: 'amber',
    baseUrl: 'https://api.zerobounce.net/v2',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'ZeroBounce API key', '', {
        required: true,
        placeholder: 'your API key',
        help: 'Find your API key in the ZeroBounce account dashboard and paste it here.',
      }),
    ],
    aliases: ['email validation', 'email check', 'bounce', 'verify email'],
    operations: [
      {
        id: 'validate',
        label: 'Validate email address',
        method: 'GET',
        path: '/validate',
        query: { api_key: 'token', email: 'email', ip_address: 'ipAddress' },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'name@example.com',
            help: 'The address to validate. Use {{ $json.email }} to read it from an earlier step.',
          }),
          T('ipAddress', 'Signup IP address (optional)', '', {
            placeholder: '203.0.113.10',
            help: 'The IP address where the email signed up. Leave blank if you do not know it.',
          }),
        ],
      },
      {
        id: 'getCredits',
        label: 'Get credit balance',
        method: 'GET',
        path: '/getcredits',
        query: { api_key: 'token' },
      },
    ],
  },
  {
    id: 'neverbounce',
    label: 'NeverBounce',
    description: 'Check one email address in real time and read account credit and job counts.',
    icon: 'ListChecks',
    accent: 'coral',
    baseUrl: 'https://api.neverbounce.com/v4',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'NeverBounce API key', '', {
        required: true,
        placeholder: 'secret_…',
        help: 'Copy the API key from your NeverBounce account settings and paste it here.',
      }),
    ],
    aliases: ['email validation', 'email check', 'bounce', 'verify email'],
    operations: [
      {
        id: 'singleCheck',
        label: 'Verify one email',
        method: 'GET',
        path: '/single/check',
        query: {
          key: 'token',
          email: 'email',
          address_info: 'addressInfo',
          credits_info: 'creditsInfo',
        },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'name@example.com',
            help: 'The address to verify. Each check uses one credit.',
          }),
          S('addressInfo', 'Include address details', ['0', '1'], '0', {
            help: 'Set to 1 to return parsed details about the address.',
          }),
          S('creditsInfo', 'Include credit details', ['0', '1'], '0', {
            help: 'Set to 1 to add your remaining credit count to the response.',
          }),
        ],
      },
      {
        id: 'accountInfo',
        label: 'Get account info',
        method: 'GET',
        path: '/account/info',
        query: { key: 'token' },
      },
    ],
  },
  {
    id: 'kickbox',
    label: 'Kickbox',
    description: 'Verify an email address in real time and check remaining Kickbox verification credits.',
    icon: 'Inbox',
    accent: 'cyan',
    baseUrl: 'https://api.kickbox.com/v2',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Kickbox API key', '', {
        required: true,
        placeholder: 'your API key',
        help: 'Copy the API key from the Kickbox dashboard and paste it here.',
      }),
    ],
    aliases: ['email validation', 'email check', 'verify email', 'deliverability'],
    operations: [
      {
        id: 'verify',
        label: 'Verify email address',
        method: 'GET',
        path: '/verify',
        query: { apikey: 'token', email: 'email', timeout: 'timeout' },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'name@example.com',
            help: 'The address to verify. Each check uses one credit.',
          }),
          N('timeout', 'Timeout in milliseconds', 6000, {
            help: 'How long to wait for the mail server. Use 6000 for most checks; the maximum is 30000.',
          }),
        ],
      },
      {
        id: 'balance',
        label: 'Get credit balance',
        method: 'GET',
        path: '/balance',
        query: { apikey: 'token' },
      },
    ],
  },
  {
    id: 'ipqualityscore',
    label: 'IPQualityScore',
    description: 'Score emails, phone numbers, and IP addresses for fraud risk before you accept them.',
    icon: 'Fingerprint',
    accent: 'rose',
    baseUrl: 'https://ipqualityscore.com/api/json',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'IPQS API key', '', {
        required: true,
        placeholder: 'your API key',
        help: 'Create or copy an API key from the IPQualityScore dashboard and paste it here.',
      }),
    ],
    aliases: ['fraud', 'email validation', 'phone validation', 'ip reputation', 'risk score'],
    operations: [
      {
        id: 'email',
        label: 'Check email address',
        method: 'GET',
        path: '/email/{key}/{email}',
        pathFields: { key: 'token', email: 'email' },
        query: { fast: 'fast', timeout: 'timeout' },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'name@example.com',
            help: 'The address to score. The response includes valid, disposable, and fraud_score fields.',
          }),
          S('fast', 'Fast check', ['false', 'true'], 'false', {
            help: 'Set to true to skip the mail server check and answer faster.',
          }),
          N('timeout', 'Timeout in seconds', 7, {
            help: 'How long to wait for the mail server. Use 7 for most checks.',
          }),
        ],
      },
      {
        id: 'phone',
        label: 'Check phone number',
        method: 'GET',
        path: '/phone/{key}/{phone}',
        pathFields: { key: 'token', phone: 'phone' },
        query: { country: 'country' },
        fields: [
          T('phone', 'Phone number', '{{ $json.phone }}', {
            required: true,
            placeholder: '14158586273',
            help: 'Phone number to check. Include the country prefix for best results.',
          }),
          T('country', 'Country (optional)', '', {
            placeholder: 'US',
            help: 'Two-letter country code to help parse local numbers.',
          }),
        ],
      },
      {
        id: 'ip',
        label: 'Check IP address',
        method: 'GET',
        path: '/ip/{key}/{ip}',
        pathFields: { key: 'token', ip: 'ip' },
        query: { strictness: 'strictness' },
        fields: [
          T('ip', 'IP address', '{{ $json.ip }}', {
            required: true,
            placeholder: '203.0.113.10',
            help: 'The IPv4 or IPv6 address to check for proxy or abuse signals.',
          }),
          N('strictness', 'Strictness level', 0, {
            help: 'Use 0 for the most lenient check and 2 for the strictest. Higher levels flag more addresses.',
          }),
        ],
      },
    ],
  },
  {
    id: 'emailrep',
    label: 'EmailRep',
    description: 'Look up the reputation of an email address and report addresses used for abuse.',
    icon: 'Contact',
    accent: 'teal',
    baseUrl: 'https://emailrep.io',
    auth: {
      kind: 'header',
      headerName: 'Key',
      tokenLabel: 'EmailRep API key',
      tokenPlaceholder: 'your API key',
      tokenHelp: 'Request a free API key at emailrep.io/key. Paste the key here; it goes in the Key header.',
    },
    aliases: ['email reputation', 'risk', 'fraud', 'phishing', 'abuse'],
    operations: [
      {
        id: 'query',
        label: 'Check email reputation',
        method: 'GET',
        path: '/{email}',
        pathFields: { email: 'email' },
        query: { summary: 'summary' },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'name@example.com',
            help: 'The address to look up. The response shows reputation, suspicious, and risky detail fields.',
          }),
          S('summary', 'Return a short summary', ['false', 'true'], 'false', {
            help: 'Set to true to add a plain-language summary to the response.',
          }),
        ],
      },
      {
        id: 'report',
        label: 'Report email address',
        method: 'POST',
        path: '/report',
        body: {
          email: leaf('email'),
          tags: leaf('tags', { as: 'json' }),
          description: leaf('description'),
        },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'abuse@example.com',
            help: 'The address you want to report.',
          }),
          J('tags', 'Tags (JSON list)', '["malicious"]', {
            required: true,
            rows: 3,
            help: 'A JSON list of short tags, for example ["phishing"] or ["malicious", "bec"].',
          }),
          T('description', 'Description', 'Reported from a workflow', {
            help: 'A short note about what happened. Do not include passwords or private data.',
          }),
        ],
      },
    ],
  },
  {
    id: 'hunter',
    label: 'Hunter',
    description: 'Verify email addresses, find email patterns for a domain, and check Hunter account details.',
    icon: 'Users',
    accent: 'iris',
    baseUrl: 'https://api.hunter.io/v2',
    auth: { kind: 'none' },
    sharedFields: [
      T('token', 'Hunter API key', '', {
        required: true,
        placeholder: 'your API key',
        help: 'Copy the API key from hunter.io/api-keys and paste it here.',
      }),
    ],
    aliases: ['email verifier', 'email finder', 'domain search', 'leads', 'prospecting'],
    operations: [
      {
        id: 'emailVerifier',
        label: 'Verify email address',
        method: 'GET',
        path: '/email-verifier',
        query: { api_key: 'token', email: 'email' },
        fields: [
          T('email', 'Email address', '{{ $json.email }}', {
            required: true,
            placeholder: 'name@example.com',
            help: 'The address to verify. The result shows status, score, and deliverability details.',
          }),
        ],
      },
      {
        id: 'domainSearch',
        label: 'Search emails for a domain',
        method: 'GET',
        path: '/domain-search',
        query: { api_key: 'token', domain: 'domain', limit: 'limit' },
        fields: [
          T('domain', 'Domain', '{{ $json.domain }}', {
            required: true,
            placeholder: 'example.com',
            help: 'The website domain to search for public email addresses.',
          }),
          N('limit', 'Max results', 10, {
            help: 'How many email addresses to return. Use 1 to 100; your plan may cap the list.',
          }),
        ],
      },
      {
        id: 'account',
        label: 'Get account details',
        method: 'GET',
        path: '/account',
        query: { api_key: 'token' },
      },
    ],
  },
];
