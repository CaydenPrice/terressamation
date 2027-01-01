/** List helpers for the List node. */

export const LIST_ITEM_LIMIT = 100000;

function toList(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    if (value.length > LIST_ITEM_LIMIT) throw new Error('List is too large.');
    return value;
  }
  if (value === undefined || value === null || value === '') return [];
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return [];
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Fall through to line splitting.
      }
    }
    return text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  return [value];
}

export function applyListOperation(
  operation: string,
  value: unknown,
  options: { start?: number; end?: number; size?: number; separator?: string } = {},
): unknown {
  const list = toList(value);
  switch (operation) {
    case 'first':
      return list[0];
    case 'last':
      return list[list.length - 1];
    case 'pick': {
      const index = Math.trunc(Number(options.start ?? 0));
      if (index < 0 || index >= list.length) return undefined;
      return list[index];
    }
    case 'slice': {
      const start = Math.trunc(Number(options.start ?? 0));
      const end = options.end === undefined || options.end === null || options.end === ('' as unknown) ? undefined : Math.trunc(Number(options.end));
      return list.slice(start, end);
    }
    case 'chunk': {
      const size = Math.trunc(Number(options.size ?? 2));
      if (!Number.isFinite(size) || size < 1) throw new Error('Chunk size must be at least 1.');
      if (size > 1000) throw new Error('Chunk size must be 1000 or less.');
      const out: unknown[][] = [];
      for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
      return out;
    }
    case 'reverse':
      return [...list].reverse();
    case 'flatten':
      return list.flat(Infinity);
    case 'unique': {
      const seen = new Set<string>();
      const out: unknown[] = [];
      for (const item of list) {
        const key = typeof item === 'object' && item !== null ? JSON.stringify(item) : `${typeof item}:${String(item)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(item);
      }
      return out;
    }
    case 'sort':
      return [...list].sort((a, b) => {
        if (typeof a === 'number' && typeof b === 'number') return a - b;
        return String(a).localeCompare(String(b));
      });
    case 'join': {
      const separator = options.separator === undefined ? ', ' : String(options.separator);
      return list.map((item) => (typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item))).join(separator);
    }
    case 'length':
      return list.length;
    default:
      throw new Error(`Unknown List operation "${operation}".`);
  }
}
