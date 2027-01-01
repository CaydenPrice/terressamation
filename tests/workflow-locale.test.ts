import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import {
  COMMON_WORKFLOW_LOCALES,
  formatDateTimeInLocale,
  formatDateTimeTokens,
  formatNumberInLocale,
  isValidLocale,
  normalizeLocaleTag,
  parseWorkflowLocaleSetting,
  resolveWorkflowLocale,
  resolveWorkflowTimeZone,
} from '../shared/locale';
import { runWorkflow } from '../server/engine';
import { exportN8nJson, exportTerressamationJson, importWorkflowJson, toN8nWorkflow } from '../src/lib/n8n';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
  sequence += 1;
  return {
    id: `locale_n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return {
    id: `locale_e${sequence}`,
    source: source.id,
    sourceHandle: 'main',
    target: target.id,
    targetHandle: 'main',
  };
}

function makeWorkflow(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  settings: WorkflowSettings = {},
): Workflow {
  return {
    id: 'wf_locale',
    name: 'Locale flow',
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function dateWorkflow(settings: WorkflowSettings): Workflow {
  const trigger = makeNode('trigger.manual', 'Start', {
    samplePayload: '{"createdAt":"2026-03-04T02:30:00.000Z"}',
  });
  const format = makeNode('core.dateTime', 'Format', {
    operation: 'format',
    value: '{{ $json.createdAt }}',
    format: 'YYYY-MM-DD HH:mm dddd MMMM',
    outputField: 'pretty',
  });
  return makeWorkflow([trigger, format], [link(trigger, format)], settings);
}

const read = (relative: string): string => fs.readFileSync(path.resolve(relative), 'utf8');

describe('workflow locale validation', () => {
  it('canonicalizes valid BCP 47 tags and rejects bad values', () => {
    expect(normalizeLocaleTag('en-us')).toBe('en-US');
    expect(normalizeLocaleTag('  DE-de ')).toBe('de-DE');
    expect(normalizeLocaleTag('fr')).toBe('fr');
    expect(normalizeLocaleTag('zh-hans-cn')).toBe('zh-Hans-CN');
    expect(normalizeLocaleTag('')).toBeUndefined();
    expect(normalizeLocaleTag('   ')).toBeUndefined();
    expect(normalizeLocaleTag('not a locale')).toBeUndefined();
    expect(normalizeLocaleTag('en_US')).toBeUndefined();
    expect(normalizeLocaleTag('x'.repeat(36))).toBeUndefined();
    expect(normalizeLocaleTag(42)).toBeUndefined();

    expect(isValidLocale('en-GB')).toBe(true);
    expect(isValidLocale('bad locale')).toBe(false);
    expect(COMMON_WORKFLOW_LOCALES).toContain('de-DE');
  });

  it('parses settings patch values and reports clear errors', () => {
    expect(parseWorkflowLocaleSetting(null)).toEqual({ ok: true, value: '' });
    expect(parseWorkflowLocaleSetting(undefined)).toEqual({ ok: true, value: '' });
    expect(parseWorkflowLocaleSetting('')).toEqual({ ok: true, value: '' });
    expect(parseWorkflowLocaleSetting('   ')).toEqual({ ok: true, value: '' });
    expect(parseWorkflowLocaleSetting('de-de')).toEqual({ ok: true, value: 'de-DE' });
    expect(parseWorkflowLocaleSetting('fr')).toEqual({ ok: true, value: 'fr' });

    const invalid = parseWorkflowLocaleSetting('not a locale');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toContain('BCP 47');

    const tooLong = parseWorkflowLocaleSetting('en-'.repeat(20));
    expect(tooLong.ok).toBe(false);

    const wrongType = parseWorkflowLocaleSetting(42);
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.error).toContain('settings.locale');
  });

  it('resolves locale and timezone from workflow settings safely', () => {
    expect(resolveWorkflowLocale({ locale: 'de-DE' })).toBe('de-DE');
    expect(resolveWorkflowLocale({ locale: 'not a locale' })).toBeUndefined();
    expect(resolveWorkflowLocale(undefined)).toBeUndefined();
    expect(resolveWorkflowTimeZone({ timezone: 'America/New_York' })).toBe('America/New_York');
    expect(resolveWorkflowTimeZone({ timezone: 'Mars/Olympus' })).toBeUndefined();
    expect(resolveWorkflowTimeZone({})).toBeUndefined();
  });
});

describe('locale formatting helpers', () => {
  it('formats dates for people in the workflow locale and timezone', () => {
    const instant = '2026-03-04T02:30:00.000Z';
    const options: Intl.DateTimeFormatOptions = {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    };

    const us = formatDateTimeInLocale(instant, options, { locale: 'en-US', timezone: 'America/New_York' });
    expect(us).toContain('Tuesday');
    expect(us).toContain('March');
    expect(us).toContain('3');
    expect(us).toContain('2026');

    const de = formatDateTimeInLocale(instant, options, { locale: 'de-DE', timezone: 'America/New_York' });
    expect(de).toContain('Dienstag');
    expect(de).toContain('März');
    expect(de).toContain('3');
    expect(de).toContain('2026');

    const utc = formatDateTimeInLocale(instant, options, { locale: 'en-US', timezone: 'UTC' });
    expect(utc).toContain('Wednesday');
    expect(utc).toContain('March');
    expect(utc).toContain('4');
  });

  it('handles invalid dates, locales, timezones, and options without throwing', () => {
    expect(formatDateTimeInLocale('not a date', {}, { locale: 'de-DE' })).toBe('');
    expect(formatDateTimeInLocale(Number.NaN, {}, { locale: 'de-DE' })).toBe('');

    const badLocale = formatDateTimeInLocale('2026-03-04T02:30:00.000Z', { year: 'numeric' }, {
      locale: 'not a locale',
    });
    expect(badLocale).toContain('2026');

    const badZone = formatDateTimeInLocale('2026-03-04T02:30:00.000Z', { year: 'numeric' }, {
      locale: 'en-US',
      timezone: 'Mars/Olympus',
    });
    expect(badZone).toContain('2026');

    const badOptionZone = formatDateTimeInLocale(
      '2026-03-04T02:30:00.000Z',
      { year: 'numeric', timeZone: 'Mars/Olympus' },
      { locale: 'en-US', timezone: 'UTC' },
    );
    expect(badOptionZone).toContain('2026');
  });

  it('formats numbers for people in the workflow locale', () => {
    const options: Intl.NumberFormatOptions = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    expect(formatNumberInLocale(1234.56, options, { locale: 'de-DE' })).toBe('1.234,56');
    expect(formatNumberInLocale(1234.56, options, { locale: 'en-US' })).toBe('1,234.56');
    expect(formatNumberInLocale(1234.56, options, { locale: 'not a locale' })).toContain('1');
    expect(formatNumberInLocale(Number.POSITIVE_INFINITY)).toBe('Infinity');
    expect(formatNumberInLocale(Number.NaN)).toBe('NaN');
  });

  it('replaces numeric and localized date tokens in the workflow timezone', () => {
    const instant = '2026-03-04T02:30:00.000Z';
    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD HH:mm:ss')).toBe('2026-03-04 02:30:00');
    expect(formatDateTimeTokens(instant, 'YYYY/MM/DD HH:mm', { timezone: 'UTC' })).toBe(
      '2026/03/04 02:30',
    );
    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD HH:mm dddd MMMM', {
      locale: 'en-US',
      timezone: 'UTC',
    })).toBe('2026-03-04 02:30 Wednesday March');
    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD HH:mm dddd MMMM', {
      locale: 'de-DE',
      timezone: 'UTC',
    })).toBe('2026-03-04 02:30 Mittwoch März');
    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD HH:mm dddd MMMM', {
      locale: 'en-US',
      timezone: 'America/New_York',
    })).toBe('2026-03-03 21:30 Tuesday March');
    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD HH:mm dddd MMMM', {
      locale: 'de-DE',
      timezone: 'America/New_York',
    })).toBe('2026-03-03 21:30 Dienstag März');
  });

  it('keeps short names from Intl and falls back on invalid locale or timezone', () => {
    const instant = '2026-03-04T02:30:00.000Z';
    const shortUs = formatDateTimeTokens(instant, 'ddd MMM', { locale: 'en-US', timezone: 'UTC' });
    expect(shortUs).toBe('Wed Mar');
    const shortDe = formatDateTimeTokens(instant, 'ddd MMM', { locale: 'de-DE', timezone: 'UTC' });
    expect(shortDe.length).toBeGreaterThan(3);
    expect(shortDe).not.toBe(shortUs);

    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD', { locale: 'bad locale' })).toBe('2026-03-04');
    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD HH:mm', { timezone: 'Mars/Olympus' })).toBe(
      '2026-03-04 02:30',
    );
    expect(formatDateTimeTokens(instant, 'YYYY-MM-DD', { locale: 'en-US' })).toBe(
      formatDateTimeTokens(instant, 'YYYY-MM-DD', { locale: 'not a locale' }),
    );
    expect(formatDateTimeTokens('not a date', 'YYYY')).toBe('');
  });
});

describe('Date & Time workflow locale', () => {
  it('uses the workflow locale and timezone for month and weekday tokens', async () => {
    const german = await runWorkflow(dateWorkflow({ locale: 'de-DE', timezone: 'UTC' }));
    expect(german.status).toBe('success');
    expect(german.output[0].json.pretty).toBe('2026-03-04 02:30 Mittwoch März');

    const american = await runWorkflow(
      dateWorkflow({ locale: 'en-US', timezone: 'America/New_York' }),
    );
    expect(american.status).toBe('success');
    expect(american.output[0].json.pretty).toBe('2026-03-03 21:30 Tuesday March');
  });

  it('keeps UTC numeric formats unchanged when no locale or timezone is set', async () => {
    const plain = await runWorkflow(dateWorkflow({}));
    expect(plain.status).toBe('success');
    const emptyFormat = String(plain.output[0].json.pretty);
    expect(emptyFormat).toBe(
      formatDateTimeTokens('2026-03-04T02:30:00.000Z', 'YYYY-MM-DD HH:mm dddd MMMM', {}),
    );
    expect(emptyFormat.startsWith('2026-03-04 02:30 ')).toBe(true);

    const numeric = makeWorkflow(
      [
        makeNode('trigger.manual', 'Start', { samplePayload: '{"createdAt":"2026-03-04T05:06:07.000Z"}' }),
        makeNode('core.dateTime', 'Format', {
          operation: 'format',
          value: '{{ $json.createdAt }}',
          format: 'YYYY/MM/DD HH:mm',
          outputField: 'pretty',
        }),
      ],
      [],
    );
    numeric.edges = [link(numeric.nodes[0], numeric.nodes[1])];
    const result = await runWorkflow(numeric);
    expect(result.status).toBe('success');
    expect(result.output[0].json.pretty).toBe('2026/03/04 05:06');
  });

  it('falls back to UTC numeric tokens and default names for invalid settings', async () => {
    const result = await runWorkflow(
      dateWorkflow({ locale: 'not a locale', timezone: 'Mars/Olympus' }),
    );
    expect(result.status).toBe('success');
    const pretty = String(result.output[0].json.pretty);
    expect(pretty.startsWith('2026-03-04 02:30 ')).toBe(true);
    expect(pretty).toContain(formatDateTimeTokens('2026-03-04T02:30:00.000Z', 'MMMM', {}));
  });
});

describe('workflow locale import and export', () => {
  it('keeps locale in Terressamation JSON exports and imports', () => {
    const workflow = makeWorkflow(
      [makeNode('trigger.manual', 'Start')],
      [],
      { locale: 'de-DE', timezone: 'Europe/Berlin' },
    );
    const text = exportTerressamationJson(workflow);
    expect(JSON.parse(text).workflow.settings).toMatchObject({
      locale: 'de-DE',
      timezone: 'Europe/Berlin',
    });

    const imported = importWorkflowJson(text);
    expect(imported.source).toBe('terressamation');
    expect(imported.workflow.settings?.locale).toBe('de-DE');
    expect(imported.workflow.settings?.timezone).toBe('Europe/Berlin');
  });

  it('canonicalizes imported locale and ignores invalid values', () => {
    const raw = {
      name: 'Locale import',
      nodes: [makeNode('trigger.manual', 'Start')],
      edges: [],
      settings: { locale: 'fr-fr' },
    };
    const imported = importWorkflowJson(JSON.stringify(raw));
    expect(imported.workflow.settings?.locale).toBe('fr-FR');

    const bad = importWorkflowJson(
      JSON.stringify({ ...raw, settings: { locale: 'not a locale' } }),
    );
    expect(bad.workflow.settings?.locale).toBeUndefined();

    const wrongType = importWorkflowJson(JSON.stringify({ ...raw, settings: { locale: 42 } }));
    expect(wrongType.workflow.settings?.locale).toBeUndefined();
  });

  it('round-trips locale through n8n JSON metadata', () => {
    const workflow = makeWorkflow(
      [makeNode('trigger.manual', 'Start')],
      [],
      { locale: 'de-DE' },
    );
    const n8n = toN8nWorkflow(workflow);
    expect(n8n.meta.terressamation?.settings?.locale).toBe('de-DE');
    expect(JSON.parse(exportN8nJson(workflow)).meta.terressamation.settings.locale).toBe('de-DE');

    const imported = importWorkflowJson(exportN8nJson(workflow));
    expect(imported.source).toBe('n8n');
    expect(imported.workflow.settings?.locale).toBe('de-DE');

    const plain = makeWorkflow([makeNode('trigger.manual', 'Start')], [], {});
    expect(toN8nWorkflow(plain).meta.terressamation?.settings).toBeUndefined();
    expect(importWorkflowJson(exportN8nJson(plain)).workflow.settings).toEqual({ errorMode: 'stop' });
  });
});

describe('workflow locale settings UI', () => {
  it('adds an accessible locale field near the timezone control', () => {
    const inspector = read('src/builder/Inspector.tsx');
    const localeStart = inspector.indexOf('const localeId');
    const timeoutStart = inspector.indexOf('id={timeoutId}');
    expect(localeStart).toBeGreaterThan(-1);
    expect(timeoutStart).toBeGreaterThan(localeStart);
    expect(inspector).toContain('COMMON_WORKFLOW_LOCALES');
    expect(inspector).toContain('parseWorkflowLocaleSetting');
    expect(inspector).toContain('htmlFor={localeId}');
    expect(inspector).toContain('aria-invalid={Boolean(localeError)}');
    expect(inspector).toContain('role={localeError ? \'alert\' : undefined}');
    expect(inspector).toContain('locale: parsed.value');
    expect(inspector).toContain('placeholder="Runtime default"');
    expect(inspector).toContain('BCP 47 language tag');
    expect(inspector).toContain('<datalist id={localeListId}>');
    expect(inspector).toContain('COMMON_WORKFLOW_LOCALES.map');
    expect(inspector).toContain('if (parsed.ok) {');
  });

  it('stores locale on WorkflowSettings and handles clear and Enter keys', () => {
    const types = read('shared/types.ts');
    expect(types).toMatch(/export interface WorkflowSettings \{[\s\S]*locale\?: string;/);
    const inspector = read('src/builder/Inspector.tsx');
    expect(inspector).toContain('locale: parsed.value');
    expect(inspector).toContain("event.key === 'Enter'");
    expect(inspector).toContain('event.currentTarget.blur()');
    expect(inspector).toContain('setLocaleInput(savedLocale)');
  });
});
