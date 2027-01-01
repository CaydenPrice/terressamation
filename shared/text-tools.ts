/** Text transform helpers for the Text node. */

export const TEXT_INPUT_LIMIT = 1024 * 1024;

function asText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function checkLength(text: string): string {
  if (text.length > TEXT_INPUT_LIMIT) throw new Error('Text input is too large.');
  return text;
}

export function transformText(
  operation: string,
  value: unknown,
  options: { find?: string; replace?: string; separator?: string; caseSensitive?: boolean; prefix?: string; suffix?: string } = {},
): string {
  const text = checkLength(asText(value));
  const find = asText(options.find);
  const replacement = asText(options.replace);
  const separator = options.separator === undefined ? '\n' : asText(options.separator);
  const caseSensitive = options.caseSensitive !== false;

  switch (operation) {
    case 'upper':
      return text.toUpperCase();
    case 'lower':
      return text.toLowerCase();
    case 'trim':
      return text.trim();
    case 'replace': {
      if (!find) return text;
      if (caseSensitive) return text.split(find).join(replacement);
      const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return text.replace(new RegExp(escaped, 'gi'), replacement);
    }
    case 'split': {
      if (!separator) return [text].join('\n');
      return text
        .split(separator)
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .join('\n');
    }
    case 'join': {
      const lines = text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      return lines.join(separator);
    }
    case 'find': {
      if (!find) return '-1';
      const index = caseSensitive ? text.indexOf(find) : text.toLowerCase().indexOf(find.toLowerCase());
      return String(index);
    }
    case 'count': {
      if (!find) return '0';
      const haystack = caseSensitive ? text : text.toLowerCase();
      const needle = caseSensitive ? find : find.toLowerCase();
      let count = 0;
      let index = haystack.indexOf(needle);
      while (index !== -1) {
        count += 1;
        index = haystack.indexOf(needle, index + needle.length);
      }
      return String(count);
    }
    case 'length':
      return String(text.length);
    case 'wrap':
      return `${asText(options.prefix)}${text}${asText(options.suffix)}`;
    default:
      throw new Error(`Unknown Text operation "${operation}".`);
  }
}

export function findTextIndex(value: unknown, find: unknown, caseSensitive = true): number {
  const text = asText(value);
  const needle = asText(find);
  if (!needle) return -1;
  return caseSensitive ? text.indexOf(needle) : text.toLowerCase().indexOf(needle.toLowerCase());
}
