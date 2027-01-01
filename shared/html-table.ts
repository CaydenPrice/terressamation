/** Extract HTML table rows into items without a DOM or external parser. */

import { decodeHtmlEntities } from './markdown';

export const HTML_TABLE_LIMIT = 1024 * 1024;

function stripTags(html: string): string {
  return decodeHtmlEntities(String(html ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function attr(attrs: string, name: string): string {
  const re = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = re.exec(attrs);
  if (!match) return '';
  return decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? '');
}

function splitCells(rowHtml: string): string[] {
  const cells: string[] = [];
  const re = /<(?:td|th)\b([^>]*)>([\s\S]*?)<\/(?:td|th)>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(rowHtml)) !== null) {
    const attrs = match[1] ?? '';
    const colSpanRaw = Number(attr(attrs, 'colspan'));
    const colSpan = Number.isInteger(colSpanRaw) && colSpanRaw > 1 ? Math.min(colSpanRaw, 50) : 1;
    const value = stripTags(match[2] ?? '');
    cells.push(value);
    for (let i = 1; i < colSpan; i += 1) cells.push('');
  }
  return cells;
}

export interface HtmlTableResult {
  tables: Array<{ header: string[]; rows: string[][] }>;
}

export function extractHtmlTables(value: unknown): HtmlTableResult {
  const html = String(value ?? '');
  if (html.length > HTML_TABLE_LIMIT) throw new Error('HTML input is too large.');
  const tables: Array<{ header: string[]; rows: string[][] }> = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch: RegExpExecArray | null;
  let tableCount = 0;
  while ((tableMatch = tableRe.exec(html)) !== null && tableCount < 20) {
    tableCount += 1;
    const inner = tableMatch[1] ?? '';
    const rows: string[][] = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRe.exec(inner)) !== null && rows.length < 1000) {
      const cells = splitCells(rowMatch[1] ?? '');
      if (cells.length) rows.push(cells);
    }
    if (!rows.length) continue;
    const hasHeader = /<th\b/i.test(inner);
    let header: string[];
    let body: string[][];
    if (hasHeader) {
      header = rows[0].map((cell, i) => cell || `Column ${i + 1}`);
      body = rows.slice(1);
    } else {
      const width = Math.max(...rows.map((row) => row.length));
      header = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
      body = rows;
    }
    tables.push({ header, rows: body });
  }
  return { tables };
}

export function htmlTableToItems(value: unknown, tableIndex = 0): Record<string, string>[] {
  const { tables } = extractHtmlTables(value);
  if (!tables.length) return [];
  const index = Number.isInteger(tableIndex) && tableIndex >= 0 ? tableIndex : 0;
  const table = tables[index];
  if (!table) throw new Error(`HTML table ${index + 1} was not found.`);
  return table.rows.map((row) => {
    const item: Record<string, string> = {};
    table.header.forEach((name, i) => {
      item[name] = row[i] ?? '';
    });
    return item;
  });
}
