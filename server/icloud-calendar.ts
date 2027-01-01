import type { Item } from '../shared/types';
import type { IntegrationDef, IntegrationOperation } from '../shared/integrations/index';
import { resolveText } from './expression';
import { integrationContext, toBase64 } from './integrations';
import { fetchOutboundText, OutboundError, redactUrl } from './outbound';
import type { RunState } from './engine';

interface DavResult {
  ok: boolean;
  status: number;
  statusText: string;
  text: string;
}

function clip(text: string, max = 200): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function decodeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

const ICLOUD_DOMAIN_SUFFIX = '.icloud.com';

/**
 * iCloud Calendar sends an Apple ID app-specific password with every request.
 * Never contact any host outside icloud.com, over plain http, or with userinfo.
 */
function assertIcloudUrl(url: URL): void {
  if (url.protocol !== 'https:') {
    throw new Error('iCloud Calendar only sends requests over https:// to icloud.com.');
  }
  if (url.username || url.password) {
    throw new Error('iCloud Calendar URLs cannot include a username or password.');
  }
  if (url.port && url.port !== '443') {
    throw new Error('iCloud Calendar only uses the standard https:// port on icloud.com.');
  }
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host.endsWith(ICLOUD_DOMAIN_SUFFIX)) {
    throw new Error(`iCloud Calendar only sends requests to icloud.com. Refusing to contact "${redactUrl(url)}".`);
  }
}

function resolveIcloudUrl(raw: string, base: string, label: string): string {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new Error(`iCloud Calendar returned an invalid ${label}.`);
  }
  assertIcloudUrl(url);
  return url.toString();
}

async function davRequest(
  state: RunState,
  url: string,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  label: string,
): Promise<DavResult> {
  try {
    const init: RequestInit = { method, headers };
    if (body !== undefined) init.body = body;
    const result = await fetchOutboundText(state.fetchImpl, url, init, {
      timeoutMs: 30_000,
      timeoutMessage: `${label} timed out after 30s.`,
      validateUrl: assertIcloudUrl,
    });
    return { ok: result.ok, status: result.status, statusText: result.statusText ?? '', text: result.text };
  } catch (err) {
    if (err instanceof OutboundError) {
      if (err.kind === 'timeout' || err.kind === 'blocked') throw new Error(err.message);
      throw new Error(`${label} request failed: ${err.message}`);
    }
    throw new Error(`${label} request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function basicAuth(state: RunState, ctx: ReturnType<typeof integrationContext>, def: IntegrationDef): string {
  if (def.auth.kind !== 'basic') throw new Error('iCloud Calendar needs an Apple ID and app-specific password.');
  const username = resolveText(configValue(state, 'username') ?? '', ctx).trim();
  const password = resolveText(configValue(state, 'password') ?? '', ctx);
  if (!username || !password) {
    throw new Error(
      `iCloud Calendar needs your ${def.auth.usernameLabel} and ${def.auth.passwordLabel}. Add them in the node settings. ${def.auth.help ?? ''}`.trim(),
    );
  }
  return `Basic ${toBase64(`${username}:${password}`)}`;
}

function configValue(state: RunState, key: string): unknown {
  if (state.config && state.config[key] !== undefined) return state.config[key];
  return state.def?.defaults[key];
}

function extractHref(xml: string, prop: string): string | undefined {
  const hrefPattern = /<(?:\w+:)?href[^>]*>([\s\S]*?)<\/(?:\w+:)?href>/i;
  if (prop.toLowerCase() === 'href') {
    const direct = hrefPattern.exec(xml);
    return direct ? decodeXml(direct[1].trim()) : undefined;
  }
  const propMatch = new RegExp(`<(?:\\w+:)?${prop}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${prop}>`, 'i').exec(xml);
  const scope = propMatch ? propMatch[1] : xml;
  const href = hrefPattern.exec(scope);
  return href ? decodeXml(href[1].trim()) : undefined;
}

interface IcloudCalendar {
  url: string;
  name: string;
}

function splitResponses(xml: string): string[] {
  return xml.split(/<(?:\w+:)?response[\s>]/i).slice(1);
}

function pickCalendar(state: RunState, ctx: ReturnType<typeof integrationContext>, def: IntegrationDef, cals: IcloudCalendar[]): IcloudCalendar {
  const requested = resolveText(configValue(state, 'calendarName') ?? '', ctx).trim();
  if (requested) {
    const lower = requested.toLowerCase();
    const match = cals.find((cal) => cal.name.toLowerCase() === lower) ?? cals.find((cal) => cal.name.toLowerCase().includes(lower));
    if (!match) {
      throw new Error(
        `iCloud Calendar could not find a calendar named "${requested}". Available calendars: ${cals.map((cal) => cal.name).join(', ') || 'none'}.`,
      );
    }
    return match;
  }
  if (!cals.length) throw new Error('No calendars were found in this iCloud account.');
  return cals[0];
}

async function discoverCalendars(
  state: RunState,
  ctx: ReturnType<typeof integrationContext>,
  def: IntegrationDef,
  auth: string,
): Promise<IcloudCalendar[]> {
  const base = 'https://caldav.icloud.com/';
  const xmlHeaders = { Authorization: auth, 'Content-Type': 'application/xml; charset=utf-8' };

  const principalBody =
    '<?xml version="1.0" encoding="UTF-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>';
  const principalRes = await davRequest(state, base, 'PROPFIND', { ...xmlHeaders, Depth: '0' }, principalBody, 'iCloud Calendar sign-in');
  if (!principalRes.ok) {
    throw new Error(
      `iCloud Calendar sign-in failed (HTTP ${principalRes.status}). Check your Apple ID and app-specific password. ${clip(principalRes.text, 140)}`.trim(),
    );
  }
  const principalHref = extractHref(principalRes.text, 'current-user-principal');
  if (!principalHref) throw new Error('iCloud Calendar could not find your account principal. Try again in a moment.');
  const principalUrl = resolveIcloudUrl(principalHref, base, 'account principal URL');

  const homeBody = '<?xml version="1.0" encoding="UTF-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:calendar-home-set/></d:prop></d:propfind>';
  const homeRes = await davRequest(state, principalUrl, 'PROPFIND', { ...xmlHeaders, Depth: '0' }, homeBody, 'iCloud Calendar discovery');
  if (!homeRes.ok) throw new Error(`iCloud Calendar discovery failed (HTTP ${homeRes.status}): ${clip(homeRes.text)}`);
  const homeHref = extractHref(homeRes.text, 'calendar-home-set');
  if (!homeHref) throw new Error('iCloud Calendar could not find your calendar home URL.');
  const homeUrl = resolveIcloudUrl(homeHref, principalUrl, 'calendar home URL');

  const listBody =
    '<?xml version="1.0" encoding="UTF-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:displayname/></d:prop></d:propfind>';
  const listRes = await davRequest(state, homeUrl, 'PROPFIND', { ...xmlHeaders, Depth: '1' }, listBody, 'iCloud Calendar list');
  if (!listRes.ok) throw new Error(`iCloud Calendar list failed (HTTP ${listRes.status}): ${clip(listRes.text)}`);

  const calendars: IcloudCalendar[] = [];
  for (const chunk of splitResponses(listRes.text)) {
    if (!/<(?:\w+:)?calendar\b/i.test(chunk)) continue;
    const href = extractHref(chunk, 'href');
    if (!href) continue;
    if (/\/(inbox|outbox|notification)\/?$/i.test(href)) continue;
    const nameMatch = /<(?:\w+:)?displayname[^>]*>([\s\S]*?)<\/(?:\w+:)?displayname>/i.exec(chunk);
    const name = nameMatch ? decodeXml(nameMatch[1].trim()) : href;
    const url = resolveIcloudUrl(href.endsWith('/') ? href : `${href}/`, homeUrl, 'calendar URL');
    calendars.push({ url, name: name || 'Calendar' });
  }
  return calendars;
}

function icsDateToIso(value: string): string {
  const trimmed = value.trim();
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(trimmed);
  if (match && match[7] === 'Z') {
    return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`;
  }
  return trimmed;
}

function icsUnescape(text: string): string {
  return text
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function icsEscape(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function icsUtc(raw: string, fallback: Date, label: string): Date {
  const trimmed = raw.trim();
  const date = trimmed ? new Date(trimmed) : fallback;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`iCloud Calendar could not read ${label} "${raw}". Use ISO 8601, for example 2026-01-01T15:00:00Z.`);
  }
  return date;
}

function icsStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function parseEventBlock(block: string): Record<string, string> {
  const props: Record<string, string> = {};
  const unfolded = block.replace(/\r?\n[ \t]/g, '');
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const name = line.slice(0, idx).split(';')[0].trim().toUpperCase();
    if (!(name in props)) props[name] = line.slice(idx + 1).trim();
  }
  return props;
}

function buildEventIcs(input: {
  uid: string;
  summary: string;
  start: Date;
  end: Date;
  location: string;
  description: string;
  stamp: Date;
}): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Terressamation//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${input.uid}`,
    `DTSTAMP:${icsStamp(input.stamp)}`,
    `DTSTART:${icsStamp(input.start)}`,
    `DTEND:${icsStamp(input.end)}`,
    `SUMMARY:${icsEscape(input.summary)}`,
  ];
  if (input.location) lines.push(`LOCATION:${icsEscape(input.location)}`);
  if (input.description) lines.push(`DESCRIPTION:${icsEscape(input.description)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

function eventUrlFor(raw: string, base: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let url: URL;
  try {
    url = new URL(trimmed, base);
  } catch {
    throw new Error('iCloud Calendar event URL is not valid. Use the Event URL from List events.');
  }
  if (url.protocol !== 'https:') {
    throw new Error('iCloud Calendar event URL must start with https:// and use an icloud.com host.');
  }
  assertIcloudUrl(url);
  return url.toString();
}

export async function executeIcloudCalendar(state: RunState, def: IntegrationDef, op: IntegrationOperation): Promise<Item[]> {
  const results: Item[] = [];

  for (let i = 0; i < state.inputItems.length; i += 1) {
    const item = state.inputItems[i];
    const ctx = integrationContext(state, item, i);
    const auth = basicAuth(state, ctx, def);
    const label = `iCloud Calendar ${op.label.toLowerCase()}`;

    if (op.id === 'listEvents') {
      const calendars = await discoverCalendars(state, ctx, def, auth);
      const calendar = pickCalendar(state, ctx, def, calendars);
      const now = state.runDate;
      const monthLater = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const start = icsUtc(resolveText(configValue(state, 'start') ?? '', ctx), now, 'the start date');
      const end = icsUtc(resolveText(configValue(state, 'end') ?? '', ctx), monthLater, 'the end date');
      if (end.getTime() <= start.getTime()) throw new Error('iCloud Calendar end date must be after the start date.');
      const body = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">',
        '  <d:prop><d:getetag/><c:calendar-data/></d:prop>',
        '  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">',
        `    <c:time-range start="${icsStamp(start)}" end="${icsStamp(end)}"/>`,
        '  </c:comp-filter></c:comp-filter></c:filter>',
        '</c:calendar-query>',
      ].join('\n');
      const res = await davRequest(
        state,
        calendar.url,
        'REPORT',
        { Authorization: auth, Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
        body,
        label,
      );
      if (!res.ok) throw new Error(`${label} failed (HTTP ${res.status}): ${clip(res.text)}`);

      const events: { json: Record<string, unknown> }[] = [];
      for (const chunk of splitResponses(res.text)) {
        const href = extractHref(chunk, 'href');
        const dataMatch = /<(?:\w+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:\w+:)?calendar-data>/i.exec(chunk);
        if (!href || !dataMatch) continue;
        const ics = decodeXml(dataMatch[1]);
        const etagMatch = /<(?:\w+:)?getetag[^>]*>([\s\S]*?)<\/(?:\w+:)?getetag>/i.exec(chunk);
        const etag = etagMatch ? decodeXml(etagMatch[1].trim()) : '';
        const blocks = ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? [];
        for (const block of blocks) {
          const props = parseEventBlock(block);
          const eventUrl = resolveIcloudUrl(decodeXml(href), calendar.url, 'event URL');
          events.push({
            json: {
              uid: icsUnescape(props.UID ?? ''),
              summary: props.SUMMARY ? icsUnescape(props.SUMMARY) : '',
              start: props.DTSTART ? icsDateToIso(props.DTSTART) : '',
              end: props.DTEND ? icsDateToIso(props.DTEND) : '',
              location: props.LOCATION ? icsUnescape(props.LOCATION) : '',
              description: props.DESCRIPTION ? icsUnescape(props.DESCRIPTION) : '',
              calendar: calendar.name,
              href: eventUrl,
              etag,
            },
          });
        }
      }
      if (!events.length) {
        results.push({ json: { calendar: calendar.name, count: 0, events: [] } });
      } else {
        results.push(...events);
      }
      continue;
    }

    if (op.id === 'createEvent') {
      const calendars = await discoverCalendars(state, ctx, def, auth);
      const calendar = pickCalendar(state, ctx, def, calendars);
      const summary = resolveText(configValue(state, 'summary') ?? '', ctx).trim();
      if (!summary) throw new Error('iCloud Calendar needs an event title. Add it in the node settings.');
      const start = icsUtc(resolveText(configValue(state, 'start') ?? '', ctx), state.runDate, 'the start date');
      const end = icsUtc(resolveText(configValue(state, 'end') ?? '', ctx), new Date(start.getTime() + 60 * 60 * 1000), 'the end date');
      if (end.getTime() <= start.getTime()) throw new Error('iCloud Calendar end time must be after the start time.');
      const location = resolveText(configValue(state, 'location') ?? '', ctx);
      const description = resolveText(configValue(state, 'description') ?? '', ctx);
      const uid = `trm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const eventUrl = new URL(`${encodeURIComponent(uid)}.ics`, calendar.url).toString();
      const ics = buildEventIcs({ uid, summary, start, end, location, description, stamp: state.runDate });
      const res = await davRequest(
        state,
        eventUrl,
        'PUT',
        { Authorization: auth, 'Content-Type': 'text/calendar; charset=utf-8', 'If-None-Match': '*' },
        ics,
        label,
      );
      if (!res.ok) throw new Error(`${label} failed (HTTP ${res.status}): ${clip(res.text)}`);
      results.push({
        json: {
          ok: true,
          uid,
          summary,
          start: start.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          end: end.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          calendar: calendar.name,
          href: eventUrl,
          _http: { statusCode: res.status },
        },
      });
      continue;
    }

    if (op.id === 'updateEvent') {
      const eventUrl = eventUrlFor(resolveText(configValue(state, 'eventUrl') ?? '', ctx), 'https://caldav.icloud.com/');
      if (!eventUrl) throw new Error('iCloud Calendar needs the Event URL from List events. Add it in the node settings.');
      const summary = resolveText(configValue(state, 'summary') ?? '', ctx).trim();
      if (!summary) throw new Error('iCloud Calendar needs an event title. Add it in the node settings.');
      const start = icsUtc(resolveText(configValue(state, 'start') ?? '', ctx), state.runDate, 'the start date');
      const end = icsUtc(resolveText(configValue(state, 'end') ?? '', ctx), new Date(start.getTime() + 60 * 60 * 1000), 'the end date');
      if (end.getTime() <= start.getTime()) throw new Error('iCloud Calendar end time must be after the start time.');
      const location = resolveText(configValue(state, 'location') ?? '', ctx);
      const description = resolveText(configValue(state, 'description') ?? '', ctx);
      const etag = resolveText(configValue(state, 'etag') ?? '', ctx).trim();
      const uidFromUrl = decodeURIComponent(new URL(eventUrl).pathname.split('/').pop() ?? '').replace(/\.ics$/i, '') || `trm-${Date.now().toString(36)}`;
      const ics = buildEventIcs({ uid: uidFromUrl, summary, start, end, location, description, stamp: state.runDate });
      const headers: Record<string, string> = { Authorization: auth, 'Content-Type': 'text/calendar; charset=utf-8' };
      if (etag) headers['If-Match'] = etag;
      const res = await davRequest(state, eventUrl, 'PUT', headers, ics, label);
      if (!res.ok) throw new Error(`${label} failed (HTTP ${res.status}): ${clip(res.text)}`);
      results.push({
        json: {
          ok: true,
          href: eventUrl,
          summary,
          start: start.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          end: end.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          _http: { statusCode: res.status },
        },
      });
      continue;
    }

    if (op.id === 'deleteEvent') {
      const eventUrl = eventUrlFor(resolveText(configValue(state, 'eventUrl') ?? '', ctx), 'https://caldav.icloud.com/');
      if (!eventUrl) throw new Error('iCloud Calendar needs the Event URL from List events. Add it in the node settings.');
      const res = await davRequest(state, eventUrl, 'DELETE', { Authorization: auth }, undefined, label);
      if (!res.ok) throw new Error(`${label} failed (HTTP ${res.status}): ${clip(res.text)}`);
      results.push({ json: { ok: true, deleted: eventUrl, _http: { statusCode: res.status } } });
      continue;
    }

    throw new Error(`iCloud Calendar does not support the "${op.id}" operation.`);
  }
  return results;
}
