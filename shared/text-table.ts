/** Convert delimited text to items and items back to text. */

export const TEXT_TABLE_LIMIT = 1024 * 1024;

function splitLine(line: string, delimiter: string): string[] {
  if (delimiter === ' ' || delimiter === '\t' || delimiter === ';' || delimiter === ',' || delimiter === '|') {
    const cells: string[] = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else if (ch === '"') {
          quoted = false;
        } else {
          current += ch;
        }
      } else if (ch === '"' && current === '') {
        quoted = true;
      } else if (ch === delimiter) {
        cells.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current);
    return cells.map((cell) => cell.trim());
  }
  return line.split(delimiter).map((cell) => cell.trim());
}

function parseDelimited(text: string, delimiter: string, headerRow: boolean, columns?: string): Record<string, string>[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (!lines.length) return [];
  let headers: string[];
  let start = 0;
  if (headerRow) {
    headers = splitLine(lines[0], delimiter).map((cell, i) => cell || `Column ${i + 1}`);
    start = 1;
  } else {
    const explicit = String(columns ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    const width = Math.max(...lines.map((line) => splitLine(line, delimiter).length));
    headers = explicit.length ? explicit : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  }
  const rows: Record<string, string>[] = [];
  for (let i = start; i < lines.length && rows.length < 5000; i += 1) {
    const cells = splitLine(lines[i], delimiter);
    const item: Record<string, string> = {};
    headers.forEach((name, index) => {
      item[name] = cells[index] ?? '';
    });
    rows.push(item);
  }
  return rows;
}

export function textToItems(
  value: unknown,
  options: { delimiter?: string; hasHeader?: boolean; columns?: string } = {},
): Record<string, string>[] {
  const text = String(value ?? '');
  if (text.length > TEXT_TABLE_LIMIT) throw new Error('Delimited text is too large.');
  const delimiter = options.delimiter === undefined || options.delimiter === '' ? ',' : String(options.delimiter);
  if (delimiter.length > 4) throw new Error('Delimiter must be 4 characters or less.');
  return parseDelimited(text, delimiter, options.hasHeader !== false, options.columns);
}

export function itemsToText(
  items: Record<string, unknown>[],
  options: { delimiter?: string; includeHeader?: boolean; columns?: string[] } = {},
): string {
  const rows = Array.isArray(items) ? items.filter((item) => item && typeof item === 'object') : [];
  if (!rows.length) return '';
  const delimiter = options.delimiter === undefined || options.delimiter === '' ? ',' : String(options.delimiter);
  if (delimiter.length > 4) throw new Error('Delimiter must be 4 characters or less.');
  const columns = options.columns && options.columns.length ? options.columns : Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const escape = (cell: unknown) => {
    const text = cell === undefined || cell === null ? '' : typeof cell === 'object' ? JSON.stringify(cell) : String(cell);
    if (text.includes('"') || text.includes('\n') || text.includes('\r') || text.includes(delimiter)) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  };
  const lines: string[] = [];
  if (options.includeHeader !== false) lines.push(columns.map(escape).join(delimiter));
  for (const row of rows) lines.push(columns.map((col) => escape(row[col])).join(delimiter));
  return lines.join('\n');
}
