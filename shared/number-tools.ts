/** Number helpers for the Number node. */

export const NUMBER_LIST_LIMIT = 100000;

function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Number value is not finite.');
    return value;
  }
  const text = String(value ?? '').trim();
  if (!text) throw new Error('Number value is empty.');
  const n = Number(text);
  if (!Number.isFinite(n)) throw new Error(`"${text.slice(0, 40)}" is not a number.`);
  return n;
}

export function numbersFrom(value: unknown): number[] {
  if (Array.isArray(value)) {
    if (value.length > NUMBER_LIST_LIMIT) throw new Error('Number list is too large.');
    return value.filter((entry) => entry !== null && entry !== undefined && entry !== '').map(toNumber);
  }
  if (typeof value === 'string' && value.includes('\n')) {
    return value
      .split(/[\n,]+/)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map(toNumber);
  }
  return [toNumber(value)];
}

export function formatNumber(value: number, decimals?: number): string {
  if (decimals !== undefined && Number.isInteger(decimals) && decimals >= 0 && decimals <= 20) {
    return value.toFixed(decimals);
  }
  return String(value);
}

export function computeNumbers(
  operation: string,
  value: unknown,
  options: { decimals?: number; field?: string } = {},
): number | string {
  if (operation === 'round') {
    const n = toNumber(value);
    const decimals = Math.max(0, Math.min(20, Math.trunc(options.decimals ?? 0)));
    const factor = 10 ** decimals;
    return Math.round((n + Number.EPSILON) * factor) / factor;
  }
  if (operation === 'format') {
    const n = toNumber(value);
    return formatNumber(n, options.decimals);
  }
  const list = numbersFrom(value);
  if (list.length === 0) throw new Error('Number list is empty.');
  switch (operation) {
    case 'sum':
      return list.reduce((a, b) => a + b, 0);
    case 'avg':
    case 'average':
      return list.reduce((a, b) => a + b, 0) / list.length;
    case 'min':
      return Math.min(...list);
    case 'max':
      return Math.max(...list);
    case 'count':
      return list.length;
    case 'abs':
      return Math.abs(toNumber(value));
    case 'ceil':
      return Math.ceil(toNumber(value));
    case 'floor':
      return Math.floor(toNumber(value));
    default:
      throw new Error(`Unknown Number operation "${operation}".`);
  }
}
