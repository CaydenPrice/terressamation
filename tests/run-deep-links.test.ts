import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  normalizePublicPath,
  publicTriggerRoute,
  publicTriggerUrl,
  runDetailPath,
  runDetailUrl,
  triggerPublicPaths,
} from '../src/lib/runLinks';
import type { WorkflowNode } from '../shared/types';

function node(type: string, config: Record<string, unknown> = {}, disabled = false): WorkflowNode {
  return {
    id: `${type}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    name: type,
    position: { x: 0, y: 0 },
    disabled,
    config,
  };
}

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

describe('run detail links', () => {
  it('builds browser-edition hash links and keeps the static base and query', () => {
    expect(
      runDetailUrl('exec_abc', {
        browserEdition: true,
        origin: 'https://caydenwolfe.github.io/',
        pathname: '/terressamation/',
        search: '?utm_source=email',
      }),
    ).toBe('https://caydenwolfe.github.io/terressamation/?utm_source=email#/executions/exec_abc');
    expect(runDetailUrl('exec_abc', { browserEdition: true, origin: 'https://example.test' })).toBe(
      'https://example.test/#/executions/exec_abc',
    );
    expect(runDetailUrl('exec_abc', { browserEdition: true })).toBe('/#/executions/exec_abc');
  });

  it('builds server-edition links at /executions/<id>', () => {
    expect(runDetailUrl('exec_abc', { origin: 'http://localhost:3001/' })).toBe(
      'http://localhost:3001/executions/exec_abc',
    );
    expect(
      runDetailUrl('exec_abc', {
        origin: 'https://studio.example',
        pathname: '/executions/exec_abc',
        search: '?status=error',
      }),
    ).toBe('https://studio.example/executions/exec_abc');
    expect(runDetailUrl('exec_abc')).toBe('/executions/exec_abc');
  });

  it('encodes run ids and route paths', () => {
    expect(runDetailPath('exec a/b')).toBe('/executions/exec%20a%2Fb');
    expect(runDetailUrl('exec a/b', { origin: 'https://example.test' })).toBe(
      'https://example.test/executions/exec%20a%2Fb',
    );
    expect(runDetailUrl('exec a/b', { browserEdition: true, origin: 'https://example.test', pathname: '/app/' })).toBe(
      'https://example.test/app/#/executions/exec%20a%2Fb',
    );
  });

  it('handles a missing run id without throwing', () => {
    expect(runDetailUrl('')).toBe('/executions/');
  });
});

describe('live trigger Try-it links', () => {
  it('normalizes, dedupes, and ignores empty or disabled trigger paths', () => {
    const workflow = {
      nodes: [
        node('trigger.form', { path: ' /feedback/ ' }),
        node('trigger.form', { path: 'feedback' }),
        node('trigger.form', { path: 'intake form' }),
        node('trigger.form', { path: '' }),
        node('trigger.form', { path: '/ignored/' }, true),
        node('trigger.chat', { path: '/helper/' }),
        node('trigger.chat', { path: 'helper' }),
        node('trigger.chat', { path: '   ' }),
        node('trigger.webhook', { path: '/hooks/support/' }),
        node('trigger.webhook', { path: 'hooks/support' }),
        node('trigger.webhook', { path: 'hooks/disabled' }, true),
        node('core.http', { path: 'not-a-trigger' }),
      ],
    };
    expect(triggerPublicPaths(workflow)).toEqual({
      forms: ['feedback', 'intake form'],
      chats: ['helper'],
      webhooks: ['hooks/support'],
    });
    expect(triggerPublicPaths(null)).toEqual({ forms: [], chats: [], webhooks: [] });
    expect(triggerPublicPaths({ nodes: [] })).toEqual({ forms: [], chats: [], webhooks: [] });
  });

  it('handles trigger nodes with missing or malformed config', () => {
    const workflow = {
      nodes: [node('trigger.form'), node('trigger.chat', { path: 42 as unknown as string })],
    };
    expect(triggerPublicPaths(workflow)).toEqual({ forms: [], chats: ['42'], webhooks: [] });
  });

  it('builds encoded route paths and absolute URLs', () => {
    expect(normalizePublicPath(' ///support/intake/ ')).toBe('support/intake');
    expect(publicTriggerRoute('forms', ' feedback form ')).toBe('/forms/feedback%20form');
    expect(publicTriggerRoute('chats', '/helpers/')).toBe('/chat/helpers');
    expect(publicTriggerRoute('webhooks', 'hooks/a b')).toBe('/webhooks/hooks%2Fa%20b');
    expect(publicTriggerRoute('forms', '   ')).toBe('/forms');

    expect(publicTriggerUrl('forms', 'feedback', false, 'https://studio.example')).toBe(
      'https://studio.example/forms/feedback',
    );
    expect(publicTriggerUrl('chats', 'help', true, 'https://caydenwolfe.github.io', '/terressamation/')).toBe(
      'https://caydenwolfe.github.io/terressamation/#/chat/help',
    );
  });
});

describe('wiring for deep links and Try-it controls', () => {
  it('registers the run detail route and title', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('<Route path="/executions" element={<Executions />} />');
    expect(app).toContain('<Route path="/executions/:runId" element={<Executions />} />');
    const shell = read('src/components/AppShell.tsx');
    expect(shell).toContain("clean.startsWith('/executions/')");
    expect(shell).toContain("'Run details · Terressamation'");
  });

  it('opens run details from the URL and copies share links', () => {
    const page = read('src/pages/Executions.tsx');
    expect(page).toContain('useParams<{ runId?: string }>');
    expect(page).toContain('const detailId = runId || null');
    expect(page).toContain('<Modal open={detailOpen} onClose={closeDetail}');
    expect(page).toContain('navigate(runDetailPath(id)');
    expect(page).toContain("navigate('/executions'");
    expect(page).toContain('copyToClipboard(url)');
    expect(page).toContain('runDetailUrl(detail.id');
    expect(page).toContain('Copy link');
    expect(page).toContain('Link copied');
    expect(page).toContain("toast('Run link copied', 'success')");
  });

  it('shows Try-it links for live form, chat, and webhook triggers on Studio cards', () => {
    const dashboard = read('src/pages/Dashboard.tsx');
    expect(dashboard).toContain('workflow.active ? triggerPublicPaths(workflow)');
    expect(dashboard).toContain('publicTriggerRoute(\'forms\', path)');
    expect(dashboard).toContain('publicTriggerRoute(\'chats\', path)');
    expect(dashboard).toContain('publicTriggerRoute(\'webhooks\', path)');
    expect(dashboard).toContain('Open form');
    expect(dashboard).toContain('Open chat');
    expect(dashboard).toContain('Test webhook');
    expect(dashboard).toContain('wf-try-row');
    expect(dashboard).not.toContain('<a href="/forms');
    expect(dashboard).not.toContain('<a href="/chat');
    // The Try-it row is a sibling of the main card link, not nested inside it.
    expect(dashboard).toMatch(/<\/Link>\s*\{liveLinkCount > 0 \? \(/);
  });

  it('styles the Try-it row with focus-visible support', () => {
    const css = read('src/styles/pages.css');
    expect(css).toContain('.wf-try-row');
    expect(css).toContain('.wf-try-link');
    expect(css).toContain('.wf-try-link:focus-visible');
  });
});
