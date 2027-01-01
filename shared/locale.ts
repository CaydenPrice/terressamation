import { isValidTimeZone } from './schedule';

/** Longest BCP 47 language tag the workflow setting accepts. */
export const MAX_LOCALE_LENGTH = 35;

/** Common tags offered as suggestions in workflow settings. */
export const COMMON_WORKFLOW_LOCALES = [
  'en-US',
  'en-GB',
  'en-AU',
  'de-DE',
  'fr-FR',
  'es-ES',
  'pt-BR',
  'ja-JP',
  'zh-CN',
  'hi-IN',
] as const;

/** Tokens supported by Date & Time format strings. */
export const DATE_TIME_FORMAT_TOKENS =
  /YYYY|MMMM|MMM|MM|dddd|ddd|DD|HH|mm|ss/g;

export interface DateFormatOptions {
  /** BCP 47 language tag. Missing or invalid means the runtime default. */
  locale?: string;
  /** IANA timezone name. Missing or invalid means UTC for token formatting. */
  timezone?: string;
}

export type LocaleSettingResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * Return the canonical BCP 47 tag for a locale, or undefined when the value
 * is blank, too long, or not a tag Intl accepts.
 */
export function normalizeLocaleTag(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LOCALE_LENGTH) return undefined;
  try {
    const canonical = Intl.getCanonicalLocales(trimmed);
    if (!canonical.length) return undefined;
    const tag = canonical[0];
    // Confirm the runtime can use the tag with its date formatter.
    new Intl.DateTimeFormat(tag);
    return tag;
  } catch {
    return undefined;
  }
}

/** True when value is a non-empty BCP 47 tag that Intl accepts. */
export function isValidLocale(value: unknown): value is string {
  return normalizeLocaleTag(value) !== undefined;
}

/**
 * Validate a locale patch value for workflow settings.
 * Blank or null clears the setting. Shared by the API and browser backend once wired.
 */
export function parseWorkflowLocaleSetting(raw: unknown): LocaleSettingResult {
  if (raw === null || raw === undefined) return { ok: true, value: '' };
  if (typeof raw !== 'string') {
    return { ok: false, error: 'settings.locale must be a BCP 47 language tag or blank.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '' };
  const normalized = normalizeLocaleTag(trimmed);
  if (!normalized) {
    return {
      ok: false,
      error: 'This locale is not recognized. Use a BCP 47 language tag such as en-US or de-DE.',
    };
  }
  return { ok: true, value: normalized };
}

/** Locale from workflow settings, or undefined when blank or invalid. */
export function resolveWorkflowLocale(settings?: { locale?: string } | null): string | undefined {
  return normalizeLocaleTag(settings?.locale);
}

/** Valid timezone from workflow settings, or undefined when blank or invalid. */
export function resolveWorkflowTimeZone(settings?: { timezone?: string } | null): string | undefined {
  const raw = settings?.timezone;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed && isValidTimeZone(trimmed) ? trimmed : undefined;
}

function toValidDate(value: string | number | Date): Date | undefined {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function padNumber(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/**
 * Format a date for people with an optional workflow locale and timezone.
 * Invalid dates return an empty string. An invalid locale falls back to the
 * runtime default; invalid options fall back to an ISO timestamp.
 */
export function formatDateTimeInLocale(
  value: string | number | Date,
  options: Intl.DateTimeFormatOptions = {},
  opts: DateFormatOptions = {},
): string {
  const date = toValidDate(value);
  if (!date) return '';
  const locale = normalizeLocaleTag(opts.locale);
  const timeZone = resolveWorkflowTimeZone({ timezone: opts.timezone });
  const formatOptions: Intl.DateTimeFormatOptions = { ...options };
  if (timeZone && formatOptions.timeZone === undefined) formatOptions.timeZone = timeZone;
  try {
    return new Intl.DateTimeFormat(locale, formatOptions).format(date);
  } catch {
    try {
      const { timeZone: _invalidTimeZone, ...rest } = formatOptions;
      return new Intl.DateTimeFormat(locale, rest).format(date);
    } catch {
      try {
        return new Intl.DateTimeFormat(locale).format(date);
      } catch {
        return date.toISOString();
      }
    }
  }
}

/** Format a number for people with an optional workflow locale. */
export function formatNumberInLocale(
  value: number,
  options: Intl.NumberFormatOptions = {},
  opts: { locale?: string } = {},
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
  const locale = normalizeLocaleTag(opts.locale);
  try {
    return new Intl.NumberFormat(locale, options).format(value);
  } catch {
    return String(value);
  }
}

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function numericDateParts(date: Date, timeZone: string): DateParts {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const values: Record<string, string> = {};
    for (const part of formatter.formatToParts(date)) {
      if (part.type !== 'literal') values[part.type] = part.value;
    }
    const hour = Number(values.hour);
    return {
      year: Number(values.year),
      month: Number(values.month),
      day: Number(values.day),
      hour: hour === 24 ? 0 : hour,
      minute: Number(values.minute),
      second: Number(values.second),
    };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
    };
  }
}

function localizedDatePart(
  date: Date,
  locale: string | undefined,
  timeZone: string,
  type: 'month' | 'weekday',
  style: 'long' | 'short',
): string {
  try {
    const formatter = new Intl.DateTimeFormat(locale, {
      timeZone,
      [type]: style,
    });
    return formatter.formatToParts(date).find((part) => part.type === type)?.value ?? '';
  } catch {
    return '';
  }
}

/**
 * Replace Date & Time format tokens in the workflow timezone (UTC when blank
 * or invalid). YYYY, MM, DD, HH, mm, and ss are numeric. MMMM, MMM, dddd, and
 * ddd use the workflow locale (or the runtime default) for month and weekday names.
 */
export function formatDateTimeTokens(
  value: string | number | Date,
  format: string,
  opts: DateFormatOptions = {},
): string {
  const date = toValidDate(value);
  if (!date) return '';
  const locale = normalizeLocaleTag(opts.locale);
  const timeZone = resolveWorkflowTimeZone({ timezone: opts.timezone }) ?? 'UTC';
  const parts = numericDateParts(date, timeZone);
  const tokens: Record<string, string> = {
    YYYY: padNumber(parts.year, 4),
    MMMM: localizedDatePart(date, locale, timeZone, 'month', 'long'),
    MMM: localizedDatePart(date, locale, timeZone, 'month', 'short'),
    MM: padNumber(parts.month),
    DD: padNumber(parts.day),
    dddd: localizedDatePart(date, locale, timeZone, 'weekday', 'long'),
    ddd: localizedDatePart(date, locale, timeZone, 'weekday', 'short'),
    HH: padNumber(parts.hour),
    mm: padNumber(parts.minute),
    ss: padNumber(parts.second),
  };
  return format.replace(DATE_TIME_FORMAT_TOKENS, (token) => tokens[token] ?? token);
}
