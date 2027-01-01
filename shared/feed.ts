/** RSS 2.0 and Atom feed parsing without external dependencies. */

import { decodeHtmlEntities } from './markdown';

export const FEED_LIMIT = 1024 * 1024;

function stripCdata(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function textOnly(value: string): string {
  const clean = stripCdata(value).replace(/<[^>]*>/g, ' ');
  return decodeHtmlEntities(clean).replace(/\s+/g, ' ').trim();
}

function tag(block: string, name: string): string {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i').exec(block);
  if (!match) return '';
  return textOnly(match[1] ?? '');
}

function attrOf(block: string, name: string, attr: string): string {
  const tagMatch = new RegExp(`<${name}\\b([^>]*)>`, 'i').exec(block);
  if (!tagMatch) return '';
  const attrs = tagMatch[1] ?? '';
  const attrMatch = new RegExp(`${attr}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(attrs);
  if (!attrMatch) return '';
  return decodeHtmlEntities(attrMatch[2] ?? attrMatch[3] ?? '').trim();
}

function linkFrom(block: string, name = 'link'): string {
  const re = new RegExp(`<${name}\\b([^>]*?)\\/?>`, 'gi');
  let fallback = '';
  let match: RegExpExecArray | null;
  while ((match = re.exec(block)) !== null) {
    const attrs = match[1] ?? '';
    const hrefMatch = /href\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs);
    if (hrefMatch) {
      const href = decodeHtmlEntities(hrefMatch[2] ?? hrefMatch[3] ?? '').trim();
      if (!fallback) fallback = href;
      if (!/rel\s*=\s*["']alternate["']/i.test(attrs)) return href;
    } else {
      const inner = tag(block, name);
      if (inner && !fallback) fallback = inner;
    }
  }
  return fallback || tag(block, 'link') || '';
}

export interface FeedEntry {
  title: string;
  link: string;
  summary: string;
  published: string;
  updated: string;
  author: string;
  id: string;
  categories: string[];
}

export interface ParsedFeed {
  format: 'rss' | 'atom';
  title: string;
  link: string;
  description: string;
  items: FeedEntry[];
}

function blocks(block: string, name: string): string[] {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'gi');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(block)) !== null) out.push(match[1] ?? '');
  return out;
}

function categories(block: string): string[] {
  const out: string[] = [];
  for (const name of ['category', 'subject']) {
    const re = new RegExp(`<${name}\\b([^>]*)>([\\s\\S]*?)<\\/${name}>`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = re.exec(block)) !== null) {
      const value = textOnly(match[2] ?? '') || decodeHtmlEntities((match[1] ?? '').match(/term\s*=\s*["']([^"']*)["']/i)?.[1] ?? '');
      if (value) out.push(value);
    }
  }
  return out;
}

export function parseFeed(value: unknown): ParsedFeed {
  const xml = stripCdata(String(value ?? '')).trim();
  if (!xml) throw new Error('Feed text is empty.');
  if (xml.length > FEED_LIMIT) throw new Error('Feed is too large.');
  const isAtom = /<feed\b[^>]*xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2005\/Atom["']/i.test(xml) || (/<feed\b/i.test(xml) && /<entry\b/i.test(xml));
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) throw new Error('Feed with DOCTYPE or ENTITY is not allowed.');
  if (isAtom) {
    const channel = blocks(xml, 'feed')[0] ?? xml;
    const entries = blocks(channel, 'entry').slice(0, 200).map((entry) => ({
      title: tag(entry, 'title'),
      link: linkFrom(entry),
      summary: tag(entry, 'summary') || tag(entry, 'content'),
      published: tag(entry, 'published'),
      updated: tag(entry, 'updated'),
      author: tag(entry, 'name') || tag(entry, 'author'),
      id: tag(entry, 'id'),
      categories: categories(entry),
    }));
    return {
      format: 'atom',
      title: tag(channel, 'title'),
      link: linkFrom(channel) || attrOf(channel, 'link', 'href'),
      description: tag(channel, 'subtitle'),
      items: entries,
    };
  }
  const channel = blocks(xml, 'channel')[0] ?? xml;
  const items = blocks(channel, 'item').slice(0, 200).map((item) => ({
    title: tag(item, 'title'),
    link: linkFrom(item),
    summary: tag(item, 'description') || tag(item, 'content:encoded'),
    published: tag(item, 'pubDate') || tag(item, 'published'),
    updated: tag(item, 'updated'),
    author: tag(item, 'author') || tag(item, 'dc:creator'),
    id: tag(item, 'guid'),
    categories: categories(item),
  }));
  return {
    format: 'rss',
    title: tag(channel, 'title'),
    link: linkFrom(channel),
    description: tag(channel, 'description'),
    items,
  };
}
