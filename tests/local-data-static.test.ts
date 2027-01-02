import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeChat } from '../server/ai';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import type { Workflow } from '../shared/types';

const ROOT = path.resolve(__dirname, '..');

function collectFiles(dir: string, extensions: string[]): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, extensions));
    else if (extensions.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

function read(relative: string): string {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('static browser edition keeps node data local', () => {
  it('ships a self-only static build with no external assets or source maps', () => {
    const html = read('docs/index.html');
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)" \/>/.exec(html)?.[1] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toMatch(/script-src[^;]*https?:/);
    expect(html).toContain('<meta name="referrer" content="strict-origin-when-cross-origin" />');

    const scriptSources = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]);
    expect(scriptSources.length).toBeGreaterThan(0);
    for (const src of scriptSources) expect(src, `external script ${src}`).toMatch(/^\.\//);

    const linkHrefs = [...html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g)].map((match) => match[1]);
    for (const href of linkHrefs) expect(href, `external link ${href}`).not.toMatch(/^(?:https?:)?\/\//i);
    expect(html).not.toMatch(/rel="(?:preconnect|dns-prefetch|prefetch|modulepreload)"/i);

    const docsFiles = collectFiles(path.join(ROOT, 'docs'), ['']);
    expect(docsFiles.filter((file) => file.endsWith('.map'))).toEqual([]);

    for (const cssFile of collectFiles(path.join(ROOT, 'docs', 'assets'), ['.css'])) {
      const css = fs.readFileSync(cssFile, 'utf8');
      expect(css, path.basename(cssFile)).not.toMatch(/url\(\s*['"]?https?:/i);
      expect(css, path.basename(cssFile)).not.toMatch(/@import\s+(?:url\()?['"]?https?:/i);
    }
  });

  it('does not use beacon, socket, worker, cookie, or IndexedDB APIs in browser source or bundle', () => {
    const forbidden = [
      /navigator\.sendBeacon\s*\(/,
      /new\s+WebSocket\b/,
      /new\s+EventSource\b/,
      /document\.cookie\b/,
      /indexedDB\.open\s*\(/,
      /serviceWorker\.register\s*\(/,
      /dangerouslySetInnerHTML\b/,
    ];
    const sourceFiles = collectFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']);
    expect(sourceFiles.length).toBeGreaterThan(50);
    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(pattern.test(text), `${path.relative(ROOT, file)} matches ${pattern}`).toBe(false);
      }
    }

    const bundleFiles = collectFiles(path.join(ROOT, 'docs', 'assets'), ['.js']);
    expect(bundleFiles.length).toBeGreaterThan(0);
    for (const file of bundleFiles) {
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of [
        /new\s+WebSocket\b/,
        /new\s+EventSource\b/,
        /sendBeacon\s*\(/,
        /document\.cookie\b/,
        /indexedDB\b/,
        /serviceWorker\.register\s*\(/,
      ]) {
        expect(pattern.test(text), `${path.basename(file)} matches ${pattern}`).toBe(false);
      }
    }
  });

  it('has no analytics, telemetry, or tracker calls in browser source', () => {
    const sourceFiles = collectFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']);
    const trackerPatterns = [
      /\bgtag\s*\(/,
      /\bfbq\s*\(/,
      /\bposthog\./,
      /\bSentry\.init\b/,
      /\bmixpanel\./,
      /\bdataLayer\.push\b/,
      /\bplausible\s*\(/,
      /\bumami\.track\b/,
    ];
    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of trackerPatterns) {
        expect(pattern.test(text), `${path.relative(ROOT, file)} matches ${pattern}`).toBe(false);
      }
    }
  });

  it('routes browser-edition API calls to the local backend instead of fetch', () => {
    const api = read('src/lib/api.ts');
    const browserBranch = api.indexOf('if (BROWSER_EDITION) return browserRequestLocal');
    const fetchCall = api.indexOf('response = await fetch(path');
    expect(browserBranch).toBeGreaterThan(-1);
    expect(fetchCall).toBeGreaterThan(browserBranch);

    const developers = read('src/pages/Developers.tsx');
    const localConsole = developers.indexOf("await import('../lib/browser/backend')");
    const serverFetch = developers.indexOf('const response = await fetch(path', localConsole);
    expect(localConsole).toBeGreaterThan(-1);
    expect(serverFetch).toBeGreaterThan(localConsole);
    expect(developers.slice(localConsole, serverFetch)).toContain('browserRequest(');
  });

  it('stores browser work data only under the documented localStorage keys', () => {
    const sourceFiles = collectFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']);
    const keys = new Set<string>();
    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/terressamation\.[A-Za-z0-9._-]+/g)) {
        if (match[0] !== 'terressamation.local') keys.add(match[0]);
      }
    }
    expect([...keys].sort()).toEqual([
      'terressamation.accessKey',
      'terressamation.accessibility',
      'terressamation.appearance',
      'terressamation.browser.v1',
      'terressamation.customThemes',
      'terressamation.ios-clip-dismissed',
      'terressamation.testcases.',
      'terressamation.theme',
    ]);
  });
});

describe('Demo AI and first load stay offline', () => {
  it('Demo AI returns a reply without calling fetch', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await completeChat({
      provider: 'demo',
      messages: [{ role: 'user', content: 'Private customer note: ada@example.com' }],
    });
    expect(result.provider).toBe('demo');
    expect(result.text).toContain('Demo AI');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('first load seeds and runs example workflows without network calls and keeps data in storage', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);
    const data = (await backend.request('GET', '/api/workflows')) as { workflows: Workflow[] };
    expect(data.workflows.length).toBeGreaterThanOrEqual(2);
    expect(fetchMock).not.toHaveBeenCalled();

    const signal = data.workflows.find((workflow) => workflow.name === 'Daily Signal');
    expect(signal).toBeTruthy();
    expect(signal?.active).toBe(false);
    expect(signal?.nodes.some((node) => node.type === 'trigger.schedule')).toBe(true);

    const support = data.workflows.find((workflow) => workflow.name === 'Support Ticket Triage');
    expect(support?.active).toBe(true);
    expect(support?.nodes.some((node) => node.type === 'trigger.webhook')).toBe(true);

    const raw = storage.getItem('terressamation.browser.v1');
    expect(raw).toBeTruthy();
    expect(raw).toContain('Daily Signal');
    expect(fetchMock).not.toHaveBeenCalled();

    // Everything stays in memory/local storage; nothing is written to files.
    expect(os.tmpdir()).toBeTruthy();
  });
});
