/**
 * Small, dependency-free XML helpers for the XML node.
 *
 * Security rules:
 * - DOCTYPE and ENTITY declarations are rejected (no XXE, no entity expansion).
 * - Only the five predefined entities and numeric character references decode.
 * - Input/output are capped by size, nesting depth, element count, and attribute count.
 * - Prototype-polluting names (`__proto__`, `constructor`, `prototype`) are rejected.
 */

export const MAX_XML_BYTES = 1_000_000;
export const MAX_XML_DEPTH = 64;
export const MAX_XML_ELEMENTS = 50_000;
export const MAX_XML_ATTRS = 100;
export const MAX_XML_NAME_LEN = 200;

export type XmlResult<T> = { ok: true; value: T } | { ok: false; error: string };

const RESERVED_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const XML_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/;
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

class XmlError extends Error {}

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

/** True when the name can be used as an XML element or attribute name in this module. */
export function isValidXmlName(name: unknown): boolean {
  if (typeof name !== 'string') return false;
  if (!name || name.length > MAX_XML_NAME_LEN) return false;
  if (RESERVED_NAMES.has(name)) return false;
  return XML_NAME_RE.test(name);
}

function isXmlCharCode(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

function decodeEntities(text: string, where: string): string {
  let out = '';
  let index = 0;
  while (index < text.length) {
    const amp = text.indexOf('&', index);
    if (amp === -1) {
      out += text.slice(index);
      break;
    }
    out += text.slice(index, amp);
    const semi = text.indexOf(';', amp + 1);
    if (semi === -1 || semi - amp > 16) {
      throw new XmlError(`Unescaped "&" in XML ${where}.`);
    }
    const entity = text.slice(amp + 1, semi);
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const hex = entity.slice(2);
      if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) {
        throw new XmlError(`Invalid character reference in XML ${where}.`);
      }
      const code = Number.parseInt(hex, 16);
      if (!isXmlCharCode(code)) throw new XmlError(`Invalid character reference in XML ${where}.`);
      out += String.fromCodePoint(code);
    } else if (entity.startsWith('#')) {
      const digits = entity.slice(1);
      if (!/^[0-9]{1,7}$/.test(digits)) {
        throw new XmlError(`Invalid character reference in XML ${where}.`);
      }
      const code = Number.parseInt(digits, 10);
      if (!isXmlCharCode(code)) throw new XmlError(`Invalid character reference in XML ${where}.`);
      out += String.fromCodePoint(code);
    } else if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)) {
      out += NAMED_ENTITIES[entity];
    } else {
      throw new XmlError(`Unknown XML entity &${entity};.`);
    }
    index = semi + 1;
  }
  return out;
}

interface ParsedElement {
  name: string;
  value: unknown;
}

function parseXmlValue(raw: string): unknown {
  if (INVALID_XML_CHARS.test(raw)) {
    throw new XmlError('XML contains characters that are not allowed in XML.');
  }
  let source = raw;
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
  source = source.replace(/\r\n?/g, '\n');
  if (utf8ByteLength(source) > MAX_XML_BYTES) {
    throw new XmlError('XML input is too large (max 1 MB).');
  }

  let pos = 0;
  let elements = 0;
  const len = source.length;

  const skipWhitespace = (): boolean => {
    const start = pos;
    while (pos < len && (source[pos] === ' ' || source[pos] === '\t' || source[pos] === '\n')) pos += 1;
    return pos > start;
  };

  const skipComment = (): void => {
    const end = source.indexOf('-->', pos + 4);
    if (end === -1) throw new XmlError('Unclosed XML comment.');
    pos = end + 3;
  };

  const skipProcessingInstruction = (): void => {
    const end = source.indexOf('?>', pos + 2);
    if (end === -1) throw new XmlError('Unclosed processing instruction.');
    pos = end + 2;
  };

  const readName = (label: string): string => {
    const start = pos;
    if (pos >= len || !/[A-Za-z_]/.test(source[pos])) {
      throw new XmlError(`Expected an XML ${label}.`);
    }
    pos += 1;
    while (pos < len && /[A-Za-z0-9_.:-]/.test(source[pos])) pos += 1;
    const name = source.slice(start, pos);
    if (!isValidXmlName(name)) {
      if (name.length > MAX_XML_NAME_LEN) throw new XmlError(`XML ${label} is too long (max 200 characters).`);
      throw new XmlError(`Invalid XML ${label} "${name}".`);
    }
    return name;
  };

  const rejectDoctypeOrEntity = (): void => {
    if (/^<!DOCTYPE\b/i.test(source.slice(pos))) {
      throw new XmlError('DOCTYPE and ENTITY declarations are not supported.');
    }
    if (/^<!ENTITY\b/i.test(source.slice(pos))) {
      throw new XmlError('DOCTYPE and ENTITY declarations are not supported.');
    }
  };

  const parseMisc = (): void => {
    for (;;) {
      skipWhitespace();
      if (source.startsWith('<!--', pos)) {
        skipComment();
        continue;
      }
      if (source.startsWith('<?', pos)) {
        skipProcessingInstruction();
        continue;
      }
      if (source.startsWith('<!', pos)) {
        rejectDoctypeOrEntity();
        throw new XmlError('Unsupported declaration in XML.');
      }
      break;
    }
  };

  const finishElement = (
    name: string,
    attrs: Record<string, string>,
    text: string,
    children: Record<string, unknown>,
    hasChildren: boolean,
  ): ParsedElement => {
    const attrKeys = Object.keys(attrs);
    const trimmedText = text.trim();
    if (!hasChildren && attrKeys.length === 0) {
      return { name, value: trimmedText };
    }
    const value: Record<string, unknown> = {};
    for (const key of attrKeys) value[key] = attrs[key];
    for (const key of Object.keys(children)) value[key] = children[key];
    if (trimmedText) value['#text'] = trimmedText;
    return { name, value };
  };

  const parseElement = (depth: number): ParsedElement => {
    if (depth > MAX_XML_DEPTH) {
      throw new XmlError('XML nesting is too deep (max 64 levels).');
    }
    if (source[pos] !== '<') throw new XmlError('Expected an XML element.');
    pos += 1;
    const name = readName('element name');
    elements += 1;
    if (elements > MAX_XML_ELEMENTS) {
      throw new XmlError('XML has too many elements (max 50,000).');
    }

    const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
    const seenAttrs = new Set<string>();
    let attrCount = 0;
    for (;;) {
      const hadWhitespace = skipWhitespace();
      if (pos >= len) throw new XmlError(`Unclosed start tag <${name}>.`);
      if (source.startsWith('/>', pos)) {
        pos += 2;
        return finishElement(name, attrs, '', Object.create(null) as Record<string, unknown>, false);
      }
      if (source[pos] === '>') {
        pos += 1;
        break;
      }
      if (!hadWhitespace) throw new XmlError(`Expected a space before attributes in <${name}>.`);
      const attrName = readName('attribute name');
      if (seenAttrs.has(attrName)) throw new XmlError(`Duplicate attribute "${attrName}" on <${name}>.`);
      seenAttrs.add(attrName);
      skipWhitespace();
      if (source[pos] !== '=') throw new XmlError(`Attribute "${attrName}" is missing "=".`);
      pos += 1;
      skipWhitespace();
      const quote = source[pos];
      if (quote !== '"' && quote !== "'") {
        throw new XmlError(`Attribute "${attrName}" must use single or double quotes.`);
      }
      pos += 1;
      const valueStart = pos;
      while (pos < len && source[pos] !== quote) {
        if (source[pos] === '<') throw new XmlError(`Attribute "${attrName}" cannot contain "<".`);
        pos += 1;
      }
      if (pos >= len) throw new XmlError(`Unclosed attribute "${attrName}".`);
      const rawValue = source.slice(valueStart, pos);
      pos += 1;
      attrCount += 1;
      if (attrCount > MAX_XML_ATTRS) {
        throw new XmlError(`Too many attributes on <${name}> (max 100).`);
      }
      attrs[`@${attrName}`] = decodeEntities(rawValue, `attribute value for "${attrName}"`);
    }

    let text = '';
    const children: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    let hasChildren = false;

    for (;;) {
      if (pos >= len) throw new XmlError(`Unclosed element <${name}>.`);
      if (source[pos] === '<') {
        if (source.startsWith('</', pos)) {
          pos += 2;
          const closeName = readName('closing tag name');
          skipWhitespace();
          if (source[pos] !== '>') throw new XmlError(`Expected ">" after </${closeName}.`);
          pos += 1;
          if (closeName !== name) {
            throw new XmlError(`Mismatched closing tag </${closeName}>; expected </${name}>.`);
          }
          break;
        }
        if (source.startsWith('<!--', pos)) {
          skipComment();
          continue;
        }
        if (source.startsWith('<![CDATA[', pos)) {
          const end = source.indexOf(']]>', pos + 9);
          if (end === -1) throw new XmlError('Unclosed CDATA section.');
          text += source.slice(pos + 9, end);
          pos = end + 3;
          continue;
        }
        if (source.startsWith('<?', pos)) {
          skipProcessingInstruction();
          continue;
        }
        if (source.startsWith('<!', pos)) {
          rejectDoctypeOrEntity();
          throw new XmlError('Unsupported declaration inside XML element.');
        }
        const child = parseElement(depth + 1);
        if (Object.prototype.hasOwnProperty.call(children, child.name)) {
          const existing = children[child.name];
          if (Array.isArray(existing)) existing.push(child.value);
          else children[child.name] = [existing, child.value];
        } else {
          children[child.name] = child.value;
        }
        hasChildren = true;
        continue;
      }
      const next = source.indexOf('<', pos);
      const end = next === -1 ? len : next;
      text += decodeEntities(source.slice(pos, end), 'text');
      pos = end;
    }

    return finishElement(name, attrs, text, children, hasChildren);
  };

  parseMisc();
  if (pos >= len) throw new XmlError('XML is empty; expected a root element.');
  if (source[pos] !== '<') throw new XmlError('Expected a root element.');
  const root = parseElement(1);
  parseMisc();
  if (pos < len) {
    if (source[pos] === '<') throw new XmlError('XML must have exactly one root element.');
    throw new XmlError('Unexpected text after the root element.');
  }
  return root.value;
}

/**
 * Parse an XML document into JSON.
 *
 * Mapping:
 * - An element with only text becomes the trimmed text string.
 * - An empty element becomes an empty string.
 * - Attributes become keys prefixed with `@`.
 * - Repeated sibling elements with the same name become an array.
 * - Mixed text on an element with attributes or children becomes `#text`.
 */
export function parseXml(input: string): XmlResult<unknown> {
  if (typeof input !== 'string') return { ok: false, error: 'XML input must be text.' };
  try {
    return { ok: true, value: parseXmlValue(input) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'XML parse failed.' };
  }
}

function assertBuildText(text: string, label: string): void {
  if (INVALID_XML_CHARS.test(text)) {
    throw new XmlError(`${label} contains characters that are not allowed in XML.`);
  }
}

function escapeXmlText(value: string): string {
  assertBuildText(value, 'XML text');
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeXmlAttr(value: string): string {
  assertBuildText(value, 'XML attribute');
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function buildXmlValue(rootName: string, value: unknown): string {
  const trimmedRoot = typeof rootName === 'string' ? rootName.trim() : '';
  if (!isValidXmlName(trimmedRoot)) {
    throw new XmlError('Root element name is not a valid XML name.');
  }
  if (value === undefined) throw new XmlError('XML build input is empty.');
  if (Array.isArray(value)) {
    throw new XmlError('XML build input must be an object or a single value, not an array at the root.');
  }

  const parts: string[] = [];
  let totalLength = 0;
  let elements = 0;

  const append = (chunk: string): void => {
    totalLength += chunk.length;
    if (totalLength > MAX_XML_BYTES) throw new XmlError('XML output is too large (max 1 MB).');
    parts.push(chunk);
  };

  const renderElement = (name: string, raw: unknown, depth: number): void => {
    if (depth > MAX_XML_DEPTH) throw new XmlError('XML nesting is too deep (max 64 levels).');
    elements += 1;
    if (elements > MAX_XML_ELEMENTS) throw new XmlError('XML has too many elements (max 50,000).');

    if (raw === null) {
      append(`<${name}/>`);
      return;
    }
    if (Array.isArray(raw)) {
      throw new XmlError(`Array value for <${name}> must be listed as a child element.`);
    }
    if (isPlainRecord(raw)) {
      const attrs: string[] = [];
      let text: string | undefined;
      const children: Array<[string, unknown]> = [];
      for (const key of Object.keys(raw)) {
        const childVal = raw[key];
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          throw new XmlError(`Key "${key}" is not allowed in XML.`);
        }
        if (key.startsWith('@')) {
          const attrName = key.slice(1);
          if (!isValidXmlName(attrName)) throw new XmlError(`Attribute name "${attrName}" is not valid.`);
          if (childVal === null || childVal === undefined) continue;
          if (typeof childVal === 'object' || typeof childVal === 'function' || typeof childVal === 'symbol') {
            throw new XmlError(`Attribute "${attrName}" must be text, a number, or a boolean.`);
          }
          if (typeof childVal === 'number' && !Number.isFinite(childVal)) {
            throw new XmlError(`Attribute "${attrName}" must be a finite number.`);
          }
          attrs.push(` ${attrName}="${escapeXmlAttr(String(childVal))}"`);
          continue;
        }
        if (key === '#text') {
          if (childVal === null || childVal === undefined) continue;
          if (typeof childVal === 'object' || typeof childVal === 'function' || typeof childVal === 'symbol') {
            throw new XmlError('"#text" must be text, a number, or a boolean.');
          }
          if (typeof childVal === 'number' && !Number.isFinite(childVal)) {
            throw new XmlError('"#text" must be a finite number.');
          }
          text = (text ?? '') + escapeXmlText(String(childVal));
          continue;
        }
        if (!isValidXmlName(key)) throw new XmlError(`Element name "${key}" is not a valid XML name.`);
        if (childVal === undefined) continue;
        if (Array.isArray(childVal)) {
          for (const entry of childVal) {
            if (entry === undefined) continue;
            children.push([key, entry]);
          }
        } else {
          children.push([key, childVal]);
        }
      }
      append(`<${name}${attrs.join('')}>`);
      if (text !== undefined) append(text);
      for (const [childName, childVal] of children) renderElement(childName, childVal, depth + 1);
      append(`</${name}>`);
      return;
    }
    if (typeof raw === 'bigint') throw new XmlError('XML cannot store BigInt values.');
    if (typeof raw === 'function' || typeof raw === 'symbol' || typeof raw === 'undefined') {
      throw new XmlError(`XML cannot store a ${typeof raw} value in <${name}>.`);
    }
    if (typeof raw === 'number' && !Number.isFinite(raw)) {
      throw new XmlError('XML cannot store NaN or Infinity.');
    }
    if (typeof raw === 'string') {
      append(`<${name}>${escapeXmlText(raw)}</${name}>`);
      return;
    }
    if (typeof raw === 'number' || typeof raw === 'boolean') {
      append(`<${name}>${String(raw)}</${name}>`);
      return;
    }
    throw new XmlError(`XML cannot store this value in <${name}>.`);
  };

  renderElement(trimmedRoot, value, 1);
  return parts.join('');
}

/**
 * Build XML text from a JSON value.
 *
 * `rootName` wraps the value in a root element. Object keys become child
 * elements; arrays repeat the element; keys starting with `@` become
 * attributes; `#text` adds text content.
 */
export function buildXml(rootName: string, value: unknown): XmlResult<string> {
  try {
    return { ok: true, value: buildXmlValue(rootName, value) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'XML build failed.' };
  }
}
