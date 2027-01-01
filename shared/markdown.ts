/**
 * Small dependency-free Markdown and HTML converters used by the Markdown node.
 *
 * Security model:
 * - markdownToHtml escapes all input HTML before applying Markdown syntax, so
 *   raw tags (script, img, iframe, event handlers) never pass through.
 * - Link targets are checked after decoding common HTML/numeric entities.
 *   Only http:, https:, mailto:, and relative targets are allowed. Dangerous
 *   schemes such as javascript:, data:, and vbscript: are dropped.
 * - htmlToMarkdown removes script/style-like blocks, drops unsafe links to
 *   plain text, and strips every remaining tag. It never emits HTML.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  colon: ':',
  tab: ' ',
  newline: ' ',
};

const URL_NAMED_ENTITIES: Record<string, string> = {
  ...NAMED_ENTITIES,
  sol: '/',
  bsol: '\\',
  period: '.',
  percnt: '%',
  num: '#',
  quest: '?',
  equals: '=',
};

function decodeEntityBody(body: string, named: Record<string, string>): string | null {
  if (body.startsWith('#x') || body.startsWith('#X')) {
    const code = Number.parseInt(body.slice(2), 16);
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
    try {
      return String.fromCodePoint(code);
    } catch {
      return '';
    }
  }
  if (body.startsWith('#')) {
    const code = Number.parseInt(body.slice(1), 10);
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
    try {
      return String.fromCodePoint(code);
    } catch {
      return '';
    }
  }
  return named[body.toLowerCase()] ?? null;
}

/** Decode common named and numeric HTML entities without interpreting tags. */
export function decodeHtmlEntities(value: string): string {
  return String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    const decoded = decodeEntityBody(body, NAMED_ENTITIES);
    return decoded === null ? match : decoded;
  });
}

function decodeUrlEntities(value: string): string {
  return String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    const decoded = decodeEntityBody(body, URL_NAMED_ENTITIES);
    return decoded === null ? match : decoded;
  });
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Return a safe link target, or null when the target should be dropped.
 * Relative targets (paths and anchors) are allowed; dangerous schemes,
 * control characters, protocol-relative URLs, and backslash tricks are not.
 */
export function sanitizeLinkUrl(raw: string): string | null {
  const decoded = decodeUrlEntities(raw).trim();
  if (!decoded) return null;
  if (/[\u0000-\u001f\u007f]/.test(decoded)) return null;
  if (decoded.includes('\\')) return null;
  const compact = decoded.replace(/\s+/g, '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) {
    if (!/^(https?:\/\/|mailto:)/i.test(compact)) return null;
    if (/^mailto:/i.test(compact) && /^mailto:\s*$/i.test(compact)) return null;
    return decoded;
  }
  // Catch percent-encoded schemes before a colon that slipped past.
  if (/^[a-z0-9+.-]+%3a/i.test(compact)) return null;
  if (decoded.startsWith('//')) return null;
  return decoded;
}

function renderInline(raw: string): string {
  const codeTokens: string[] = [];
  let text = String(raw ?? '').replace(/\u0000/g, '');
  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    const token = `\u0000C${codeTokens.length}\u0000`;
    codeTokens.push(`<code>${escapeHtml(code)}</code>`);
    return token;
  });
  text = escapeHtml(text);
  text = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (match, label: string, urlEscaped: string) => {
    const safe = sanitizeLinkUrl(urlEscaped);
    if (!safe) return label;
    return `<a href="${escapeHtml(safe)}" rel="noopener noreferrer">${label}</a>`;
  });
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
  text = text.replace(/\u0000C(\d+)\u0000/g, (_match, index: string) => codeTokens[Number(index)] ?? '');
  return text;
}

function renderCodeBlock(lines: string[], lang: string): string {
  const className = lang ? ` class="language-${escapeHtml(lang)}"` : '';
  return `<pre><code${className}>${escapeHtml(lines.join('\n'))}</code></pre>`;
}

/** Convert Markdown text to safe HTML. Raw HTML in the input is shown as text. */
export function markdownToHtml(markdown: string): string {
  const source = String(markdown ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  const lines = source.split('\n');
  const out: string[] = [];
  let paragraph: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let quoteLines: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let codeLang = '';
  let codeMarker = '`';

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.map((line) => line.trim()).join(' ');
    out.push(`<p>${renderInline(text)}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (!listType) return;
    out.push(`<${listType}>${listItems.map((item) => `<li>${renderInline(item)}</li>`).join('')}</${listType}>`);
    listType = null;
    listItems = [];
  };
  const flushQuote = () => {
    if (quoteLines.length === 0) return;
    out.push(`<blockquote><p>${quoteLines.map((line) => renderInline(line)).join('<br>')}</p></blockquote>`);
    quoteLines = [];
  };
  const flushAll = () => {
    flushParagraph();
    closeList();
    flushQuote();
  };

  for (const line of lines) {
    if (inCode) {
      const closing = codeMarker === '`' ? /^\s*`{3,}\s*$/ : /^\s*~{3,}\s*$/;
      if (closing.test(line)) {
        out.push(renderCodeBlock(codeLines, codeLang));
        inCode = false;
        codeLines = [];
        codeLang = '';
      } else {
        codeLines.push(line);
      }
      continue;
    }

    const fence = /^\s*(`{3,}|~{3,})\s*([A-Za-z0-9_+#.-]*)\s*$/.exec(line);
    if (fence) {
      flushAll();
      inCode = true;
      codeMarker = fence[1][0];
      codeLang = fence[2] ?? '';
      codeLines = [];
      continue;
    }

    if (!line.trim()) {
      flushAll();
      continue;
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      flushAll();
      out.push('<hr>');
      continue;
    }

    const quote = /^\s{0,3}>\s?(.*)$/.exec(line);
    if (quote) {
      flushParagraph();
      closeList();
      quoteLines.push(quote[1]);
      continue;
    }
    flushQuote();

    const bullet = /^\s{0,3}[-*+]\s+(.*)$/.exec(line);
    const numbered = /^\s{0,3}\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const desired: 'ul' | 'ol' = bullet ? 'ul' : 'ol';
      if (listType && listType !== desired) closeList();
      listType = desired;
      listItems.push((bullet ?? numbered)![1]);
      continue;
    }
    closeList();
    paragraph.push(line);
  }

  if (inCode) out.push(renderCodeBlock(codeLines, codeLang));
  flushAll();
  return out.join('\n');
}

function stripHtmlTags(value: string): string {
  return value.replace(/<[^>]*>/g, '');
}

function convertInlineHtml(value: string): string {
  let text = value.replace(/<!--[\s\S]*?-->/g, '');
  text = text.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, '**$2**');
  text = text.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, '*$2*');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(text);
}

/** Convert basic HTML into Markdown text. Script/style blocks and unsafe links are dropped. */
export function htmlToMarkdown(html: string): string {
  let text = String(html ?? '');
  text = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');

  const tokens: string[] = [];
  const stash = (value: string) => {
    const token = `\u0000H${tokens.length}\u0000`;
    tokens.push(value);
    return token;
  };

  const codeBlock = (inner: string) => {
    const code = decodeHtmlEntities(stripHtmlTags(inner)).replace(/\u0000/g, '');
    return stash(`\n\n\`\`\`\n${code.replace(/```/g, '``\\`')}\n\`\`\`\n\n`);
  };
  text = text.replace(/<pre\b[^>]*>\s*<code\b[^>]*>([\s\S]*?)<\/code>\s*<\/pre\s*>/gi, (_match, inner: string) => codeBlock(inner));
  text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_match, inner: string) => codeBlock(inner));

  text = text.replace(/<code\b[^>]*>([\s\S]*?)<\/code\s*>/gi, (_match, inner: string) => {
    const code = decodeHtmlEntities(stripHtmlTags(inner)).replace(/`/g, "'").replace(/\u0000/g, '');
    return stash(`\`${code}\``);
  });

  text = text.replace(
    /<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi,
    (_match, dq: string | undefined, sq: string | undefined, bare: string | undefined, label: string) => {
      const safe = sanitizeLinkUrl(dq ?? sq ?? bare ?? '');
      const labelText = convertInlineHtml(label).replace(/\s+/g, ' ').trim();
      if (!safe) return labelText;
      const encoded = safe.replace(/[\s()]/g, (char) => encodeURIComponent(char));
      return stash(`[${labelText || encoded}](${encoded})`);
    },
  );

  text = text.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote\s*>/gi, (_match, inner: string) => {
    const plain = convertInlineHtml(inner.replace(/<br\s*\/?>/gi, '\n')).trim();
    if (!plain) return '';
    const quoted = plain
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `> ${line}`)
      .join('\n');
    return stash(`\n\n${quoted}\n\n`);
  });

  text = text.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_match, level: string, inner: string) => {
    const plain = convertInlineHtml(inner).replace(/\s+/g, ' ').trim();
    return `\n\n${'#'.repeat(Number(level))} ${plain}\n\n`;
  });

  text = text.replace(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi, (_match, inner: string) => {
    const plain = convertInlineHtml(inner).replace(/\s+/g, ' ').trim();
    return `\n- ${plain}\n`;
  });

  text = text.replace(/<hr\b[^>]*\/?>/gi, '\n\n---\n\n');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text
    .replace(/<strong\b[^>]*>/gi, '**')
    .replace(/<\/strong\s*>/gi, '**')
    .replace(/<b\b[^>]*>/gi, '**')
    .replace(/<\/b\s*>/gi, '**')
    .replace(/<em\b[^>]*>/gi, '*')
    .replace(/<\/em\s*>/gi, '*')
    .replace(/<i\b[^>]*>/gi, '*')
    .replace(/<\/i\s*>/gi, '*');
  text = text.replace(/<\/(p|div|section|article|header|footer|main|aside|table|tr|ul|ol|dl|dd|dt)\s*>/gi, '\n\n');
  text = text.replace(/<li\b[^>]*>/gi, '\n- ');
  text = text.replace(/<[^>]*>/g, '');
  text = decodeHtmlEntities(text);

  text = text.replace(/\u0000H(\d+)\u0000/g, (_match, index: string) => tokens[Number(index)] ?? '');
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
    .trim();
}
