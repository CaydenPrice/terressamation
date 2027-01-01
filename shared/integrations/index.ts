import type { FieldDef, FieldOption, NodeTypeDef } from '../types';
import { T, isSecretIntegrationKey } from './base';
import type { IntegrationAuth, IntegrationDef, IntegrationField } from './base';
import { GOOGLE_INTEGRATIONS } from './google';
import { MICROSOFT_INTEGRATIONS } from './microsoft';
import { DEV_INTEGRATIONS } from './dev';
import { OTHER_INTEGRATIONS } from './other';
import { COLLAB_INTEGRATIONS } from './collab';
import { WORK_INTEGRATIONS } from './work';
import { EMAIL_INTEGRATIONS } from './email';
import { EMAIL2_INTEGRATIONS } from './email2';
import { CRM_INTEGRATIONS } from './crm';
import { SUPPORT_INTEGRATIONS } from './support';
import { FINANCE_INTEGRATIONS } from './finance';
import { COMMERCE_INTEGRATIONS } from './commerce';
import { DEVOPS_INTEGRATIONS } from './devops';
import { DEV2_INTEGRATIONS } from './dev2';
import { DATA_INTEGRATIONS } from './data';
import { DATA2_INTEGRATIONS } from './data2';
import { SOCIAL_INTEGRATIONS } from './social';
import { CONTENT_INTEGRATIONS } from './content';
import { AI_TOOL_INTEGRATIONS } from './ai-tools';
import { AI_MEDIA_INTEGRATIONS } from './ai-media';
import { MAPS_INTEGRATIONS } from './maps';
import { WEATHER_ENV_INTEGRATIONS } from './weather-env';
import { GOVERNMENT_INTEGRATIONS } from './government';
import { FINANCE_MORE_INTEGRATIONS } from './finance-more';
import { RECRUITING_INTEGRATIONS } from './recruiting';
import { DOCS_SIGN_INTEGRATIONS } from './docs-sign';
import { LEARNING_INTEGRATIONS } from './learning';
import { SECURITY_INTEGRATIONS } from './security';
import { CLOUD_MORE_INTEGRATIONS } from './cloud-more';
import { OBSERVABILITY_INTEGRATIONS } from './observability';
import { MEDIA_INTEGRATIONS } from './media';
import { DESIGN_FORMS_INTEGRATIONS } from './design-forms';
import { MESSAGING_MORE_INTEGRATIONS } from './messaging-more';
import { UTILITIES_INTEGRATIONS } from './utilities';
import { LOCAL_EVENTS_INTEGRATIONS } from './local-events';
import { CRYPTO_WEB3_INTEGRATIONS } from './crypto-web3';
import { TRAVEL_TRANSPORT_INTEGRATIONS } from './travel-transport';
import { SHIPPING_INTEGRATIONS } from './shipping';
import { ACCOUNTING_INTEGRATIONS } from './accounting';
import { ECOMMERCE_MORE_INTEGRATIONS } from './ecommerce-more';
import { ANALYTICS_ADS_INTEGRATIONS } from './analytics-ads';
import { VERIFY_INTEGRATIONS } from './verify';
import { AI_SEARCH_INTEGRATIONS } from './ai-search';
import { BUSINESS_DATA_INTEGRATIONS } from './business-data';

export * from './base';

/** Every app/integration node that ships with Terressamation, as `app.<id>`. */
export const INTEGRATIONS: IntegrationDef[] = [
  ...GOOGLE_INTEGRATIONS,
  ...MICROSOFT_INTEGRATIONS,
  ...DEV_INTEGRATIONS,
  ...OTHER_INTEGRATIONS,
  ...COLLAB_INTEGRATIONS,
  ...WORK_INTEGRATIONS,
  ...EMAIL_INTEGRATIONS,
  ...EMAIL2_INTEGRATIONS,
  ...CRM_INTEGRATIONS,
  ...SUPPORT_INTEGRATIONS,
  ...FINANCE_INTEGRATIONS,
  ...COMMERCE_INTEGRATIONS,
  ...DEVOPS_INTEGRATIONS,
  ...DEV2_INTEGRATIONS,
  ...DATA_INTEGRATIONS,
  ...DATA2_INTEGRATIONS,
  ...SOCIAL_INTEGRATIONS,
  ...CONTENT_INTEGRATIONS,
  ...AI_TOOL_INTEGRATIONS,
  ...AI_MEDIA_INTEGRATIONS,
  ...MAPS_INTEGRATIONS,
  ...WEATHER_ENV_INTEGRATIONS,
  ...GOVERNMENT_INTEGRATIONS,
  ...FINANCE_MORE_INTEGRATIONS,
  ...RECRUITING_INTEGRATIONS,
  ...DOCS_SIGN_INTEGRATIONS,
  ...LEARNING_INTEGRATIONS,
  ...SECURITY_INTEGRATIONS,
  ...CLOUD_MORE_INTEGRATIONS,
  ...OBSERVABILITY_INTEGRATIONS,
  ...MEDIA_INTEGRATIONS,
  ...DESIGN_FORMS_INTEGRATIONS,
  ...MESSAGING_MORE_INTEGRATIONS,
  ...UTILITIES_INTEGRATIONS,
  ...LOCAL_EVENTS_INTEGRATIONS,
  ...CRYPTO_WEB3_INTEGRATIONS,
  ...TRAVEL_TRANSPORT_INTEGRATIONS,
  ...SHIPPING_INTEGRATIONS,
  ...ACCOUNTING_INTEGRATIONS,
  ...ECOMMERCE_MORE_INTEGRATIONS,
  ...ANALYTICS_ADS_INTEGRATIONS,
  ...VERIFY_INTEGRATIONS,
  ...AI_SEARCH_INTEGRATIONS,
  ...BUSINESS_DATA_INTEGRATIONS,
];

const INTEGRATION_MAP = new Map(INTEGRATIONS.map((def) => [def.id, def]));

export function getIntegrationDef(typeOrId: string): IntegrationDef | undefined {
  const id = typeOrId.startsWith('app.') ? typeOrId.slice(4) : typeOrId;
  return INTEGRATION_MAP.get(id);
}

function authFields(auth: IntegrationAuth): IntegrationField[] {
  if (auth.kind === 'none') return [];
  if (auth.kind === 'basic') {
    return [
      T('username', auth.usernameLabel, '', { placeholder: auth.usernamePlaceholder, help: auth.help, secret: true }),
      T('password', auth.passwordLabel, '', {
        placeholder: auth.passwordPlaceholder,
        secret: true,
        help: 'Stored in the workflow config; exports strip secrets.',
      }),
    ];
  }
  const help = [auth.tokenHelp, 'Stored in the workflow config; exports strip secrets.'].filter(Boolean).join(' ');
  return [T('token', auth.tokenLabel, '', { placeholder: auth.tokenPlaceholder, help, secret: true })];
}

function normalizeOptions(field: IntegrationField): FieldOption[] | undefined {
  if (!field.options) return undefined;
  return field.options.map((option) =>
    typeof option === 'string' ? { label: option === '' ? '(none)' : option, value: option } : option,
  );
}

function toFieldDef(field: IntegrationField, showIfOps?: string[]): FieldDef {
  const def: FieldDef = {
    key: field.key,
    label: field.label,
    type: field.type ?? 'text',
    placeholder: field.placeholder,
    help: field.help,
    options: normalizeOptions(field),
    defaultValue: field.defaultValue,
    required: field.required,
    rows: field.rows,
    credentialKind: field.credentialKind,
  };
  if (field.secret || isSecretIntegrationKey(field.key)) def.secret = true;
  if (showIfOps && showIfOps.length) {
    def.showIf = { key: 'operation', equals: showIfOps };
  }
  return def;
}

export function buildIntegrationNodeDefs(): NodeTypeDef[] {
  return INTEGRATIONS.map((def) => {
    const fields: FieldDef[] = [];
    const defaults: Record<string, unknown> = {};
    const seen = new Set<string>();

    const add = (field: IntegrationField, showIfOps?: string[]) => {
      if (seen.has(field.key)) return;
      seen.add(field.key);
      fields.push(toFieldDef(field, showIfOps));
      defaults[field.key] = field.defaultValue ?? '';
    };

    add({
      key: 'operation',
      label: 'Operation',
      type: 'select',
      options: def.operations.map((op) => ({ label: op.label, value: op.id })),
      defaultValue: def.operations[0].id,
      help: 'Pick what this step does. The settings below change with the operation.',
    });

    if (def.baseUrlField) {
      add(T(def.baseUrlField.key, def.baseUrlField.label, def.baseUrlField.defaultValue, { help: def.baseUrlField.help }));
    }
    for (const field of authFields(def.auth)) add(field);
    for (const field of def.sharedFields ?? []) add(field);

    add({
      key: 'credentialId',
      label: 'Saved connection (optional)',
      type: 'credential',
      credentialKind: 'http',
      defaultValue: '',
      help: 'Optional. Send headers from a saved HTTP header connection instead of the token field. Works in both editions: the browser uses a local connection, and the server uses an encrypted connection.',
    });

    // Operation fields: a key shared by several operations gets one field that
    // shows up for every operation that uses it.
    const opFields = new Map<string, { field: IntegrationField; ops: string[] }>();
    for (const op of def.operations) {
      for (const field of op.fields ?? []) {
        const existing = opFields.get(field.key);
        if (existing) {
          existing.ops.push(op.id);
          if (existing.field.defaultValue === undefined && field.defaultValue !== undefined) {
            existing.field.defaultValue = field.defaultValue;
          }
        } else {
          opFields.set(field.key, { field: { ...field }, ops: [op.id] });
        }
      }
    }
    for (const entry of opFields.values()) add(entry.field, entry.ops);

    return {
      type: `app.${def.id}`,
      label: def.label,
      category: 'action',
      description: def.description,
      icon: def.icon,
      accent: def.accent,
      inputs: [{ id: 'main', label: 'Input' }],
      outputs: [{ id: 'main', label: 'Output' }],
      fields,
      defaults,
      aliases: ['integration', 'app', 'api', ...(def.aliases ?? [])],
      outputHint: `${def.label} API response. List operations emit one item per record when the result is an array.`,
    };
  });
}
