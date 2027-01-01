/**
 * Small dependency-free logger for the Terressamation server.
 *
 * TERRESSAMATION_LOG_FORMAT=pretty (default) keeps the short console lines.
 * TERRESSAMATION_LOG_FORMAT=json writes one JSON object per line to stdout.
 * TERRESSAMATION_LOG_LEVEL=debug|info|warn|error filters output (default info).
 * Request lines are written in JSON mode, or in pretty mode with
 * TERRESSAMATION_LOG_REQUESTS=1. The access gate, request headers, bodies,
 * queries, and API keys are never passed to the logger.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFormat = 'pretty' | 'json';

export interface LogStream {
  write(chunk: string): unknown;
}

export interface LogFields {
  [key: string]: unknown;
}

export interface LoggerOptions {
  format?: LogFormat | string;
  level?: LogLevel | string;
  requestLogs?: boolean;
  stream?: LogStream;
  now?: () => Date;
}

export interface Logger {
  readonly format: LogFormat;
  readonly level: LogLevel;
  readonly requestLogs: boolean;
  isLevelEnabled(level: LogLevel): boolean;
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

export interface HttpLogFields {
  requestId?: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  error?: string;
}

const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const LOG_LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error'];
const RESERVED_FIELDS = new Set(['time', 'level', 'msg']);
const MAX_STRING = 500;
const MAX_DEPTH = 4;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 50;

// Field names that commonly carry secrets. Matching names are always redacted,
// even when the caller passes a nested object or an error detail.
const SENSITIVE_KEY_RE =
  /(authorization|cookie|set-cookie|token|secret|password|passwd|passphrase|api[-_]?key|access[-_]?key|terressamation[-_]?key|x-api-key|signature|credential|session)/i;

// Secret-looking values inside ordinary strings (for example a provider error
// message that includes an Authorization header or an API key).
const STRING_SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{4,}/gi, '$1[redacted]'],
  [/\b(Basic\s+)[A-Za-z0-9+/=]{4,}/gi, '$1[redacted]'],
  [/\btrm_[A-Za-z0-9_-]{6,}\b/g, '[redacted]'],
  [/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[redacted]'],
  [/((?:token|secret|password|api[_-]?key|access[_-]?key)=)[^&\s"']+/gi, '$1[redacted]'],
];

function redactText(value: string): string {
  let out = value.replace(/[\u0000-\u001f\u007f]/g, ' ');
  for (const [pattern, replacement] of STRING_SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  if (out.length > MAX_STRING) out = `${out.slice(0, MAX_STRING - 1)}…`;
  return out;
}

function sanitizeValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return redactText(String(value));
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value instanceof Error) {
    return { name: redactText(value.name || 'Error'), message: redactText(value.message || '') };
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  }
  if (Array.isArray(value)) {
    if (depth >= MAX_DEPTH) return '[truncated]';
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => {
        const clean = sanitizeValue(item, depth + 1, seen);
        return clean === undefined ? null : clean;
      });
    if (value.length > MAX_ARRAY_ITEMS) items.push('[truncated]');
    seen.delete(value);
    return items;
  }
  if (typeof value === 'object') {
    if (depth >= MAX_DEPTH) return '[truncated]';
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    const result: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).slice(0, MAX_OBJECT_KEYS);
    for (const key of keys) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const cleanKey = redactText(key);
      if (SENSITIVE_KEY_RE.test(key)) {
        result[cleanKey] = '[redacted]';
        continue;
      }
      const clean = sanitizeValue((value as Record<string, unknown>)[key], depth + 1, seen);
      if (clean !== undefined) result[cleanKey] = clean;
    }
    if (Object.keys(value as Record<string, unknown>).length > MAX_OBJECT_KEYS) result._truncated = true;
    seen.delete(value);
    return result;
  }
  return String(value);
}

/** Clean one fields object: redact sensitive keys, truncate strings, and drop undefined values. */
export function sanitizeLogFields(fields: LogFields | undefined): Record<string, unknown> {
  if (!fields || typeof fields !== 'object') return {};
  const result: Record<string, unknown> = {};
  const seen = new WeakSet<object>();
  const keys = Object.keys(fields).slice(0, MAX_OBJECT_KEYS);
  for (const key of keys) {
    if (RESERVED_FIELDS.has(key)) continue;
    const cleanKey = redactText(key);
    if (SENSITIVE_KEY_RE.test(key)) {
      result[cleanKey] = '[redacted]';
      continue;
    }
    const clean = sanitizeValue(fields[key], 0, seen);
    if (clean !== undefined) result[cleanKey] = clean;
  }
  return result;
}

export function parseLogFormat(value: unknown): LogFormat {
  return typeof value === 'string' && value.trim().toLowerCase() === 'json' ? 'json' : 'pretty';
}

export function parseLogLevel(value: unknown): LogLevel {
  if (typeof value !== 'string') return 'info';
  const lower = value.trim().toLowerCase();
  return (LOG_LEVELS as string[]).includes(lower) ? (lower as LogLevel) : 'info';
}

function parseBoolean(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

/** Read environment-based defaults. Kept separate so tests can pass a fake env. */
export function envLogConfig(env: Record<string, string | undefined> = process.env): {
  format: LogFormat;
  level: LogLevel;
  requestLogs: boolean;
} {
  const format = parseLogFormat(env.TERRESSAMATION_LOG_FORMAT);
  const level = parseLogLevel(env.TERRESSAMATION_LOG_LEVEL);
  const requestLogs = format === 'json' || parseBoolean(env.TERRESSAMATION_LOG_REQUESTS);
  return { format, level, requestLogs };
}

interface ResolvedOptions {
  format: LogFormat;
  level: LogLevel;
  requestLogs: boolean;
  stream?: LogStream;
  now: () => Date;
}

function prettyValue(value: unknown): string {
  if (typeof value === 'string') return /\s/.test(value) || value === '' ? JSON.stringify(value) : value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function writePretty(
  level: LogLevel,
  msg: string,
  fields: Record<string, unknown>,
  stream: LogStream | undefined,
): void {
  const suffix = Object.entries(fields)
    .map(([key, value]) => ` ${key}=${prettyValue(value)}`)
    .join('');
  const line = `[terressamation] ${msg}${suffix}`;
  if (stream) {
    stream.write(`${line}\n`);
    return;
  }
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function writeJson(
  record: Record<string, unknown>,
  stream: LogStream | undefined,
): void {
  let line: string;
  try {
    line = `${JSON.stringify(record)}\n`;
  } catch {
    line = `${JSON.stringify({ time: record.time, level: record.level, msg: 'log serialization failed' })}\n`;
  }
  if (stream) {
    stream.write(line);
    return;
  }
  process.stdout.write(line);
}

function makeLogger(options: ResolvedOptions, baseFields: LogFields = {}): Logger {
  const emit = (level: LogLevel, msg: string, fields?: LogFields): void => {
    if (LEVEL_RANK[level] < LEVEL_RANK[options.level]) return;
    try {
      const safeMsg = redactText(String(msg ?? ''));
      const merged: LogFields = { ...baseFields, ...(fields ?? {}) };
      const safeFields = sanitizeLogFields(merged);
      if (options.format === 'json') {
        const record: Record<string, unknown> = {
          time: options.now().toISOString(),
          level,
          msg: safeMsg,
          ...safeFields,
        };
        writeJson(record, options.stream);
      } else {
        writePretty(level, safeMsg, safeFields, options.stream);
      }
    } catch {
      // Logging must never break a request or crash the process.
    }
  };
  return {
    format: options.format,
    level: options.level,
    requestLogs: options.requestLogs,
    isLevelEnabled: (level) => LEVEL_RANK[level] >= LEVEL_RANK[options.level],
    debug: (msg, fields) => emit('debug', msg, fields),
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
    child: (fields) => makeLogger(options, { ...baseFields, ...fields }),
  };
}

/** Build a standalone logger (used by tests and embedders). */
export function createLogger(options: LoggerOptions = {}): Logger {
  const format = parseLogFormat(options.format);
  const level = parseLogLevel(options.level);
  const requestLogs =
    options.requestLogs ?? (format === 'json' || parseBoolean(process.env.TERRESSAMATION_LOG_REQUESTS));
  return makeLogger({
    format,
    level,
    requestLogs,
    stream: options.stream,
    now: options.now ?? (() => new Date()),
  });
}

// Module-level configuration for the server. `configureLogging` is mainly a
// test hook; production reads TERRESSAMATION_LOG_* from the environment.
let overrides: Partial<LoggerOptions> = {};

export function configureLogging(options: Partial<LoggerOptions> = {}): void {
  overrides = { ...options };
}

export function resetLogging(): void {
  overrides = {};
}

function currentOptions(): ResolvedOptions {
  const env = envLogConfig();
  const format = overrides.format !== undefined ? parseLogFormat(overrides.format) : env.format;
  const level = overrides.level !== undefined ? parseLogLevel(overrides.level) : env.level;
  // JSON always includes request lines; pretty mode only when opted in.
  const requestLogs =
    overrides.requestLogs ?? (format === 'json' || parseBoolean(process.env.TERRESSAMATION_LOG_REQUESTS));
  return {
    format,
    level,
    requestLogs,
    stream: overrides.stream,
    now: overrides.now ?? (() => new Date()),
  };
}

export function getLogConfig(): { format: LogFormat; level: LogLevel; requestLogs: boolean } {
  const config = currentOptions();
  return { format: config.format, level: config.level, requestLogs: config.requestLogs };
}

export function logDebug(msg: string, fields?: LogFields): void {
  makeLogger(currentOptions()).debug(msg, fields);
}

export function logInfo(msg: string, fields?: LogFields): void {
  makeLogger(currentOptions()).info(msg, fields);
}

export function logWarn(msg: string, fields?: LogFields): void {
  makeLogger(currentOptions()).warn(msg, fields);
}

export function logError(msg: string, fields?: LogFields): void {
  makeLogger(currentOptions()).error(msg, fields);
}

/** True when completed HTTP request lines should be written. */
export function requestLoggingEnabled(): boolean {
  return currentOptions().requestLogs;
}

/** Write one completed request line with the right level for its status. */
export function logHttpRequest(fields: HttpLogFields): void {
  const options = currentOptions();
  if (!options.requestLogs) return;
  const level: LogLevel = fields.status >= 500 ? 'error' : fields.status >= 400 ? 'warn' : 'info';
  makeLogger(options)[level]('request completed', {
    requestId: fields.requestId,
    method: fields.method,
    path: fields.path,
    status: fields.status,
    durationMs: fields.durationMs,
    ...(fields.error ? { error: fields.error } : {}),
  });
}
