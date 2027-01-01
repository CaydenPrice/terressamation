/**
 * Small, dependency-free HTML extraction helpers for the HTML node.
 * These helpers never execute scripts or fetch external resources.
 */

export const MAX_HTML_BYTES = 1_000_000;
export const MAX_HTML_LINKS = 500;
export const MAX_HTML_TEXT_CHARS = 200_000;

const RAW_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template']);
const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
]);
/** Tags that start a new line but do not add a blank line after themselves. */
const SOFT_LINE_TAGS = new Set(['li', 'tr', 'dt', 'dd', 'td', 'th']);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  bull: '\u2022',
  middot: '\u00b7',
  euro: '\u20ac',
  pound: '\u00a3',
  yen: '\u00a5',
  cent: '\u00a2',
  times: '\u00d7',
  divide: '\u00f7',
  deg: '\u00b0',
  plusmn: '\u00b1',
  laquo: '\u00ab',
  raquo: '\u00bb',
  sect: '\u00a7',
  para: '\u00b6',
};

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
}

function assertHtmlInput(html: unknown): asserts html is string {
  if (typeof html !== 'string') throw new Error('HTML input must be text.');
  if (utf8ByteLength(html) > MAX_HTML_BYTES) throw new Error('HTML input is too large (max 1 MB).');
}

function isTagNameStart(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z]/.test(char);
}

function isTagNameChar(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z0-9:-]/.test(char);
}

/** Find the closing `>` of a tag, skipping quoted attributes. Linear scan. */
function findTagEnd(source: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

/**
 * Remove comments, declarations, and the full contents of raw-text elements
 * (script, style, noscript, template). Normal markup stays for callers.
 */
function stripNonContent(input: string, dropHead = false): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const lt = input.indexOf('<', i);
    if (lt === -1) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, lt);
    if (input.startsWith('<!--', lt)) {
      const end = input.indexOf('-->', lt + 4);
      i = end === -1 ? input.length : end + 3;
      continue;
    }
    if (input.startsWith('<!', lt) || input.startsWith('<?', lt)) {
      const end = input.indexOf('>', lt + 2);
      i = end === -1 ? input.length : end + 1;
      continue;
    }
    const closing = input[lt + 1] === '/';
    const nameStart = lt + (closing ? 2 : 1);
    if (!isTagNameStart(input[nameStart])) {
      out += '<';
      i = lt + 1;
      continue;
    }
    let nameEnd = nameStart + 1;
    while (nameEnd < input.length && isTagNameChar(input[nameEnd])) nameEnd += 1;
    const tagName = input.slice(nameStart, nameEnd).toLowerCase();
    const end = findTagEnd(input, nameEnd);
    if (end === -1) {
      out += input.slice(lt);
      break;
    }
    const selfClosing = /\/\s*$/.test(input.slice(nameEnd, end));
    if (!closing && (RAW_TEXT_TAGS.has(tagName) || (dropHead && tagName === 'head')) && !selfClosing) {
      const closeRe = new RegExp(`</${tagName}\\s*>`, 'ig');
      closeRe.lastIndex = end + 1;
      const closeMatch = closeRe.exec(input);
      i = closeMatch ? closeMatch.index + closeMatch[0].length : input.length;
      continue;
    }
    out += input.slice(lt, end + 1);
    i = end + 1;
  }
  return out;
}

/** Decode common HTML entities and numeric character references safely. */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]{1,31});/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

/**
 * Strip tags from a cleaned HTML fragment and decode entities in text chunks.
 * When blockNewlines is true, block-level tags add a line break.
 */
function fragmentToText(input: string, blockNewlines: boolean, dropHead = false): string {
  const source = stripNonContent(input, dropHead);
  let out = '';
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      out += decodeHtmlEntities(source.slice(i));
      break;
    }
    out += decodeHtmlEntities(source.slice(i, lt));
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith('<!', lt) || source.startsWith('<?', lt)) {
      const end = source.indexOf('>', lt + 2);
      i = end === -1 ? source.length : end + 1;
      continue;
    }
    const closing = source[lt + 1] === '/';
    const nameStart = lt + (closing ? 2 : 1);
    if (!isTagNameStart(source[nameStart])) {
      out += '<';
      i = lt + 1;
      continue;
    }
    let nameEnd = nameStart + 1;
    while (nameEnd < source.length && isTagNameChar(source[nameEnd])) nameEnd += 1;
    const tagName = source.slice(nameStart, nameEnd).toLowerCase();
    const end = findTagEnd(source, nameEnd);
    if (end === -1) {
      out += decodeHtmlEntities(source.slice(lt));
      break;
    }
    if (blockNewlines && BLOCK_TAGS.has(tagName)) {
      if (!SOFT_LINE_TAGS.has(tagName) || !closing) out += '\n';
    }
    i = end + 1;
  }
  return out;
}

function normalizeText(raw: string): string {
  const text = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const lines = text.split('\n').map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim());
  const result: string[] = [];
  let previousBlank = false;
  for (const line of lines) {
    if (!line) {
      if (result.length > 0 && !previousBlank) {
        result.push('');
        previousBlank = true;
      }
      continue;
    }
    result.push(line);
    previousBlank = false;
  }
  while (result.length > 0 && result[result.length - 1] === '') result.pop();
  return result.join('\n').trim();
}

/** Extract visible text from HTML. Scripts, styles, templates, and comments are removed. */
export function htmlToText(html: string): string {
  assertHtmlInput(html);
  let text = normalizeText(fragmentToText(html, true, true));
  if (text.length > MAX_HTML_TEXT_CHARS) text = text.slice(0, MAX_HTML_TEXT_CHARS).trimEnd();
  return text;
}

/** Extract the first `<title>` text, decoded and whitespace-collapsed. */
export function extractHtmlTitle(html: string): string {
  assertHtmlInput(html);
  const cleaned = stripNonContent(html);
  const match = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(cleaned);
  if (!match) return '';
  const title = normalizeText(fragmentToText(match[1], false)).replace(/\n+/g, ' ').trim();
  return title.slice(0, 300);
}

function isDangerousHref(href: string): boolean {
  const compact = href.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  return compact.startsWith('javascript:') || compact.startsWith('vbscript:') || compact.startsWith('data:');
}

/** Extract `<a href>` links with their text. Dangerous schemes are skipped. */
export function extractHtmlLinks(html: string): Array<{ text: string; href: string }> {
  assertHtmlInput(html);
  const cleaned = stripNonContent(html);
  const links: Array<{ text: string; href: string }> = [];
  const openRe = /<a(?=[\s/>])/gi;
  let match: RegExpExecArray | null;
  while (links.length < MAX_HTML_LINKS && (match = openRe.exec(cleaned)) !== null) {
    const start = match.index;
    const end = findTagEnd(cleaned, start + 2);
    if (end === -1) break;
    const tag = cleaned.slice(start, end + 1);
    const attrsPart = tag.slice(2, -1);
    const attrs: Record<string, string> = {};
    const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrsPart)) !== null) {
      const attrName = attrMatch[1].toLowerCase();
      if (Object.prototype.hasOwnProperty.call(attrs, attrName)) continue;
      const rawValue = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
      attrs[attrName] = decodeHtmlEntities(rawValue).trim();
    }
    const href = attrs.href ?? '';
    if (!href || href.length > 2000 || isDangerousHref(href)) {
      openRe.lastIndex = end + 1;
      continue;
    }
    const closeRe = /<\/a\s*>/gi;
    closeRe.lastIndex = end + 1;
    const closeMatch = closeRe.exec(cleaned);
    let inner = '';
    if (closeMatch) {
      inner = cleaned.slice(end + 1, closeMatch.index);
      openRe.lastIndex = closeMatch.index + closeMatch[0].length;
    } else {
      openRe.lastIndex = end + 1;
    }
    const text = inner ? normalizeText(fragmentToText(inner, false)).replace(/\n+/g, ' ').trim() : '';
    links.push({ text: text.slice(0, 500), href: href.slice(0, 2000) });
  }
  return links;
}
