/**
 * A small, local JSON Schema checker used by the JSON Schema Check node.
 * It supports a documented subset of JSON Schema and never fetches remote
 * schemas or $ref targets. Pure functions only.
 */

export interface JsonSchemaError {
  /** JSON Pointer to the failing value. The whole value uses an empty path. */
  path: string;
  message: string;
}

export interface JsonSchemaResult {
  valid: boolean;
  errors: JsonSchemaError[];
}

export type JsonSchema = boolean | Record<string, unknown>;

export const JSON_SCHEMA_LIMITS = {
  schemaChars: 100_000,
  valueBytes: 1_000_000,
  errors: 100,
  depth: 64,
  patternChars: 500,
};

export const JSON_SCHEMA_SUPPORTED_KEYWORDS = [
  'type',
  'enum',
  'const',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'pattern',
  'minItems',
  'maxItems',
  'uniqueItems',
  'allOf',
  'anyOf',
  'oneOf',
];

const JSON_TYPES = new Set(['null', 'boolean', 'object', 'array', 'number', 'integer', 'string']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function describeType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function escapePointer(part: string): string {
  return part.replace(/~/g, '~0').replace(/\//g, '~1');
}

function deepEqual(left: unknown, right: unknown, depth = 0): boolean {
  if (depth > JSON_SCHEMA_LIMITS.depth) {
    throw new Error(`Value is nested too deeply to compare (max ${JSON_SCHEMA_LIMITS.depth} levels).`);
  }
  if (left === right) return true;
  if (typeof left !== typeof right) return false;
  if (left === null || right === null) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((entry, index) => deepEqual(entry, right[index], depth + 1));
  }
  if (isPlainRecord(left) && isPlainRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every(
      (key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key], depth + 1),
    );
  }
  return false;
}

/** Stable JSON text for uniqueItems checks: object keys are sorted. */
function canonicalJson(value: unknown, depth = 0): string {
  if (depth > JSON_SCHEMA_LIMITS.depth) {
    throw new Error(`Value is nested too deeply to compare (max ${JSON_SCHEMA_LIMITS.depth} levels).`);
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry, depth + 1)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key], depth + 1)}`)
    .join(',')}}`;
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'object':
      return isPlainRecord(value);
    case 'array':
      return Array.isArray(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'string':
      return typeof value === 'string';
    default:
      return false;
  }
}

function readTypes(schema: Record<string, unknown>): string[] | null {
  if (!Object.prototype.hasOwnProperty.call(schema, 'type')) return null;
  const raw = schema.type;
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length === 0 || list.some((entry) => typeof entry !== 'string' || !JSON_TYPES.has(entry))) {
    throw new Error(
      `Invalid JSON Schema: "type" must be one of null, boolean, object, array, number, integer, or string (or a list of them).`,
    );
  }
  return list as string[];
}

function requireFiniteNumber(schema: Record<string, unknown>, key: string): number | undefined {
  if (!Object.prototype.hasOwnProperty.call(schema, key)) return undefined;
  const value = schema[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid JSON Schema: "${key}" must be a finite number.`);
  }
  return value;
}

function requireNonNegativeInteger(schema: Record<string, unknown>, key: string): number | undefined {
  if (!Object.prototype.hasOwnProperty.call(schema, key)) return undefined;
  const value = schema[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid JSON Schema: "${key}" must be a whole number of 0 or more.`);
  }
  return value;
}

function readSubschema(raw: unknown, where: string): JsonSchema {
  if (typeof raw === 'boolean') return raw;
  if (isPlainRecord(raw)) return raw;
  throw new Error(`Invalid JSON Schema: ${where} must be an object or true/false.`);
}

function readSubschemaList(schema: Record<string, unknown>, key: string): JsonSchema[] | undefined {
  if (!Object.prototype.hasOwnProperty.call(schema, key)) return undefined;
  const raw = schema[key];
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`Invalid JSON Schema: "${key}" must be a non-empty list of schemas.`);
  }
  return raw.map((entry, index) => readSubschema(entry, `"${key}[${index}]"`));
}

interface CheckState {
  errors: JsonSchemaError[];
  overflow: boolean;
}

function addError(state: CheckState, path: string, message: string): void {
  if (state.errors.length >= JSON_SCHEMA_LIMITS.errors) {
    state.overflow = true;
    return;
  }
  state.errors.push({ path, message });
}

function validateValue(
  value: unknown,
  rawSchema: JsonSchema,
  path: string,
  depth: number,
  state: CheckState,
): void {
  if (depth > JSON_SCHEMA_LIMITS.depth) {
    throw new Error(`Value or schema is nested too deeply to check (max ${JSON_SCHEMA_LIMITS.depth} levels).`);
  }
  if (typeof rawSchema === 'boolean') {
    if (!rawSchema) addError(state, path, 'Value is not allowed by this schema.');
    return;
  }
  if (!isPlainRecord(rawSchema)) {
    throw new Error('Invalid JSON Schema: each schema must be an object or true/false.');
  }
  const schema = rawSchema;
  const childPath = (part: string) => `${path}/${escapePointer(part)}`;

  // Read and validate keyword settings first so a bad schema always reports.
  const types = readTypes(schema);
  const minimum = requireFiniteNumber(schema, 'minimum');
  const maximum = requireFiniteNumber(schema, 'maximum');
  const exclusiveMinimum = requireFiniteNumber(schema, 'exclusiveMinimum');
  const exclusiveMaximum = requireFiniteNumber(schema, 'exclusiveMaximum');
  const minLength = requireNonNegativeInteger(schema, 'minLength');
  const maxLength = requireNonNegativeInteger(schema, 'maxLength');
  const minItems = requireNonNegativeInteger(schema, 'minItems');
  const maxItems = requireNonNegativeInteger(schema, 'maxItems');

  let pattern: RegExp | undefined;
  if (Object.prototype.hasOwnProperty.call(schema, 'pattern')) {
    if (typeof schema.pattern !== 'string') {
      throw new Error('Invalid JSON Schema: "pattern" must be a text pattern.');
    }
    if (schema.pattern.length > JSON_SCHEMA_LIMITS.patternChars) {
      throw new Error(
        `Invalid JSON Schema: "pattern" is longer than ${JSON_SCHEMA_LIMITS.patternChars} characters.`,
      );
    }
    try {
      pattern = new RegExp(schema.pattern);
    } catch (err) {
      throw new Error(`Invalid JSON Schema: "pattern" is not a valid regular expression (${errorMessage(err)}).`);
    }
  }

  let enumValues: unknown[] | undefined;
  if (Object.prototype.hasOwnProperty.call(schema, 'enum')) {
    if (!Array.isArray(schema.enum)) throw new Error('Invalid JSON Schema: "enum" must be a list of values.');
    enumValues = schema.enum;
  }
  const hasConst = Object.prototype.hasOwnProperty.call(schema, 'const');

  let properties: Record<string, JsonSchema> | undefined;
  if (Object.prototype.hasOwnProperty.call(schema, 'properties')) {
    if (!isPlainRecord(schema.properties)) {
      throw new Error('Invalid JSON Schema: "properties" must be an object of schemas.');
    }
    properties = {};
    for (const [name, sub] of Object.entries(schema.properties)) {
      properties[name] = readSubschema(sub, `"properties.${name}"`);
    }
  }

  let required: string[] | undefined;
  if (Object.prototype.hasOwnProperty.call(schema, 'required')) {
    if (!Array.isArray(schema.required) || schema.required.some((entry) => typeof entry !== 'string')) {
      throw new Error('Invalid JSON Schema: "required" must be a list of property names.');
    }
    required = schema.required as string[];
  }

  let additionalProperties: JsonSchema | undefined;
  if (Object.prototype.hasOwnProperty.call(schema, 'additionalProperties')) {
    const raw = schema.additionalProperties;
    if (typeof raw === 'boolean') additionalProperties = raw;
    else if (isPlainRecord(raw)) additionalProperties = raw;
    else throw new Error('Invalid JSON Schema: "additionalProperties" must be true, false, or a schema.');
  }

  let items: JsonSchema | undefined;
  if (Object.prototype.hasOwnProperty.call(schema, 'items')) {
    if (Array.isArray(schema.items)) {
      throw new Error('Invalid JSON Schema: "items" as a list (tuple validation) is not supported.');
    }
    items = readSubschema(schema.items, '"items"');
  }

  let uniqueItems: boolean | undefined;
  if (Object.prototype.hasOwnProperty.call(schema, 'uniqueItems')) {
    if (typeof schema.uniqueItems !== 'boolean') {
      throw new Error('Invalid JSON Schema: "uniqueItems" must be true or false.');
    }
    uniqueItems = schema.uniqueItems;
  }

  const allOf = readSubschemaList(schema, 'allOf');
  const anyOf = readSubschemaList(schema, 'anyOf');
  const oneOf = readSubschemaList(schema, 'oneOf');

  if (types && !types.some((type) => matchesType(value, type))) {
    const expected = types.join(' or ');
    addError(state, path, `Expected ${expected}, received ${describeType(value)}.`);
  }
  if (enumValues && !enumValues.some((entry) => deepEqual(value, entry))) {
    addError(state, path, 'Value must be one of the allowed values in "enum".');
  }
  if (hasConst && !deepEqual(value, schema.const)) {
    addError(state, path, 'Value must equal the "const" value.');
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    if (minimum !== undefined && value < minimum) {
      addError(state, path, `Value must be at least ${minimum}.`);
    }
    if (maximum !== undefined && value > maximum) {
      addError(state, path, `Value must be at most ${maximum}.`);
    }
    if (exclusiveMinimum !== undefined && value <= exclusiveMinimum) {
      addError(state, path, `Value must be greater than ${exclusiveMinimum}.`);
    }
    if (exclusiveMaximum !== undefined && value >= exclusiveMaximum) {
      addError(state, path, `Value must be less than ${exclusiveMaximum}.`);
    }
  }

  if (typeof value === 'string') {
    const length = [...value].length;
    if (minLength !== undefined && length < minLength) {
      addError(state, path, `Text must be at least ${minLength} character${minLength === 1 ? '' : 's'} long (received ${length}).`);
    }
    if (maxLength !== undefined && length > maxLength) {
      addError(state, path, `Text must be at most ${maxLength} character${maxLength === 1 ? '' : 's'} long (received ${length}).`);
    }
    if (pattern && !pattern.test(value)) {
      addError(state, path, `Text must match the pattern /${pattern.source}/.`);
    }
  }

  if (Array.isArray(value)) {
    if (minItems !== undefined && value.length < minItems) {
      addError(state, path, `List must have at least ${minItems} item${minItems === 1 ? '' : 's'} (received ${value.length}).`);
    }
    if (maxItems !== undefined && value.length > maxItems) {
      addError(state, path, `List must have at most ${maxItems} item${maxItems === 1 ? '' : 's'} (received ${value.length}).`);
    }
    if (items !== undefined) {
      value.forEach((entry, index) => validateValue(entry, items as JsonSchema, childPath(String(index)), depth + 1, state));
    }
    if (uniqueItems) {
      const seen = new Set<string>();
      let duplicate = false;
      for (const entry of value) {
        const key = canonicalJson(entry);
        if (seen.has(key)) {
          duplicate = true;
          break;
        }
        seen.add(key);
      }
      if (duplicate) addError(state, path, 'List items must be unique (no duplicates).');
    }
  }

  if (isPlainRecord(value)) {
    if (required) {
      for (const name of required) {
        if (!Object.prototype.hasOwnProperty.call(value, name)) {
          addError(state, childPath(name), `Missing required property "${name}".`);
        }
      }
    }
    for (const [name, sub] of Object.entries(properties ?? {})) {
      if (Object.prototype.hasOwnProperty.call(value, name)) {
        validateValue(value[name], sub, childPath(name), depth + 1, state);
      }
    }
    if (additionalProperties !== undefined) {
      for (const name of Object.keys(value)) {
        if (properties && Object.prototype.hasOwnProperty.call(properties, name)) continue;
        if (additionalProperties === false) {
          addError(state, childPath(name), `Additional property "${name}" is not allowed.`);
        } else if (additionalProperties !== true) {
          validateValue(value[name], additionalProperties, childPath(name), depth + 1, state);
        }
      }
    }
  }

  if (allOf) {
    for (const sub of allOf) validateValue(value, sub, path, depth + 1, state);
  }
  if (anyOf) {
    const matched = anyOf.some((sub) => {
      const trial: CheckState = { errors: [], overflow: false };
      validateValue(value, sub, path, depth + 1, trial);
      return trial.errors.length === 0;
    });
    if (!matched) addError(state, path, 'Value does not match any schema in "anyOf".');
  }
  if (oneOf) {
    let matches = 0;
    for (const sub of oneOf) {
      const trial: CheckState = { errors: [], overflow: false };
      validateValue(value, sub, path, depth + 1, trial);
      if (trial.errors.length === 0) matches += 1;
    }
    if (matches !== 1) {
      addError(state, path, `Value must match exactly one schema in "oneOf" (matched ${matches}).`);
    }
  }
}

/** Parse schema text or accept a schema object. */
export function parseJsonSchema(raw: unknown): JsonSchema {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) throw new Error('JSON Schema Check needs a schema. Add a JSON Schema object in the node settings.');
    if (text.length > JSON_SCHEMA_LIMITS.schemaChars) {
      throw new Error('Schema is too large (max 100 KB).');
    }
    try {
      value = JSON.parse(text);
    } catch (err) {
      throw new Error(`Schema is not valid JSON: ${errorMessage(err)}`);
    }
  }
  if (typeof value === 'boolean') return value;
  if (!isPlainRecord(value)) {
    throw new Error('JSON Schema Check needs a schema object or true/false.');
  }
  const serialized = JSON.stringify(value);
  if (serialized.length > JSON_SCHEMA_LIMITS.schemaChars) {
    throw new Error('Schema is too large (max 100 KB).');
  }
  return value;
}

/** JSON text that starts with { or [ is parsed before checking; other text stays text. */
export function prepareJsonSchemaValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return value;
  try {
    return JSON.parse(text);
  } catch {
    return value;
  }
}

/** Validate one value against a supported JSON Schema subset. */
export function validateJsonSchema(value: unknown, rawSchema: unknown): JsonSchemaResult {
  const schema = parseJsonSchema(rawSchema);
  if (value !== undefined) {
    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(value);
    } catch (err) {
      throw new Error(`Value is not valid JSON and cannot be checked: ${errorMessage(err)}`);
    }
    if (serialized !== undefined && serialized.length > JSON_SCHEMA_LIMITS.valueBytes) {
      throw new Error('Value is too large to check (max 1 MB).');
    }
  }
  const state: CheckState = { errors: [], overflow: false };
  validateValue(value, schema, '', 0, state);
  return { valid: state.errors.length === 0, errors: state.errors };
}
