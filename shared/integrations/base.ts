import type { Accent } from '../types';

export type IntegrationFieldType = 'text' | 'textarea' | 'select' | 'number' | 'boolean' | 'json' | 'credential';

export interface IntegrationOption {
  label: string;
  value: string;
}

export interface IntegrationField {
  key: string;
  label: string;
  type?: IntegrationFieldType;
  placeholder?: string;
  help?: string;
  options?: (string | IntegrationOption)[];
  defaultValue?: string | number | boolean;
  rows?: number;
  required?: boolean;
  credentialKind?: 'ai' | 'http';
  /** Mask the value on screen and remove it from exports. */
  secret?: boolean;
}

/** True for field names that hold credentials, such as token, apiKey, or password. */
export function isSecretIntegrationKey(key: string): boolean {
  const compact = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!compact) return false;
  // Connection ids are workspace-local references, not secret values. They are dropped from exports by name.
  if (compact === 'credentialid') return false;
  if (/secret|password|passwd|credential|apikey|privatekey|accesskey/.test(compact)) return true;
  if (compact === 'token' || compact === 'pwd' || compact.endsWith('pwd')) return true;
  if (compact.endsWith('token') && !compact.endsWith('tokens')) return true;
  return /^(authorization|proxyauthorization|cookie|setcookie|bearer)$/.test(compact);
}

export interface BodyLeaf {
  field: string;
  optional?: boolean;
  as?: 'number' | 'boolean' | 'json';
  spread?: boolean;
}

export type BodyTemplate =
  | string
  | number
  | boolean
  | null
  | BodyLeaf
  | BodyTemplate[]
  | { [key: string]: BodyTemplate };

export interface IntegrationOperation {
  id: string;
  label: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  /** URL path placeholder -> config field key. Defaults to the placeholder name. */
  pathFields?: Record<string, string>;
  /** Query parameter -> config field key. Empty values are skipped. */
  query?: Record<string, string>;
  queryFixed?: Record<string, string>;
  /** JSON body template. Use leaf('field') for values that come from config fields. */
  body?: BodyTemplate;
  contentType?: 'json' | 'form';
  /** Dotted path in the JSON response. When it points at an array, each entry becomes one item. */
  resultKey?: string;
  /** Emit a top-level array response as one item per entry. */
  emitArray?: boolean;
  /** Limit a top-level array response to this config field's number value. */
  sliceField?: string;
  fields?: IntegrationField[];
  headers?: Record<string, string>;
}

export type IntegrationAuth =
  | { kind: 'none' }
  | { kind: 'bearer'; tokenLabel: string; tokenPlaceholder?: string; tokenHelp?: string }
  | { kind: 'header'; headerName: string; tokenLabel: string; tokenPlaceholder?: string; tokenHelp?: string }
  | {
      kind: 'basic';
      usernameLabel: string;
      usernamePlaceholder?: string;
      passwordLabel: string;
      passwordPlaceholder?: string;
      help?: string;
    };

export interface IntegrationDef {
  id: string;
  label: string;
  description: string;
  icon: string;
  accent: Accent;
  baseUrl: string;
  /** Config field that overrides baseUrl (for self-hosted or tenant URLs). */
  baseUrlField?: { key: string; label: string; defaultValue: string; help: string };
  /** Placeholder in baseUrl -> config field key. Defaults to the placeholder name. */
  baseUrlFields?: Record<string, string>;
  headers?: Record<string, string>;
  auth: IntegrationAuth;
  /** Extra always-visible fields (tenant IDs, query keys, bot tokens). */
  sharedFields?: IntegrationField[];
  aliases?: string[];
  operations: IntegrationOperation[];
}

/* --------------------------- Field shorthands ---------------------------- */

export const T = (key: string, label: string, def = '', extra: Partial<IntegrationField> = {}): IntegrationField => ({
  key,
  label,
  type: 'text',
  defaultValue: def,
  ...extra,
});

export const A = (key: string, label: string, def = '', extra: Partial<IntegrationField> = {}): IntegrationField => ({
  key,
  label,
  type: 'textarea',
  rows: 4,
  defaultValue: def,
  ...extra,
});

export const N = (key: string, label: string, def: number, extra: Partial<IntegrationField> = {}): IntegrationField => ({
  key,
  label,
  type: 'number',
  defaultValue: def,
  ...extra,
});

export const B = (key: string, label: string, def = false, extra: Partial<IntegrationField> = {}): IntegrationField => ({
  key,
  label,
  type: 'boolean',
  defaultValue: def,
  ...extra,
});

export const J = (key: string, label: string, def = '', extra: Partial<IntegrationField> = {}): IntegrationField => ({
  key,
  label,
  type: 'json',
  defaultValue: def,
  ...extra,
});

export const S = (
  key: string,
  label: string,
  values: string[],
  def: string,
  extra: Partial<IntegrationField> = {},
): IntegrationField => ({
  key,
  label,
  type: 'select',
  options: values,
  defaultValue: def,
  ...extra,
});

export const leaf = (field: string, extra: Partial<BodyLeaf> = {}): BodyLeaf => ({ field, ...extra });
