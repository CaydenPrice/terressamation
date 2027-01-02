import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = path.join(root, 'docs');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

function walk(dir: string, base = dir, list: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, list);
    else list.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return list;
}

function cspDirectives(html: string): Map<string, string[]> {
  const meta = /<meta\s+http-equiv=["']Content-Security-Policy["']\s+content=(["'])([\s\S]*?)\1\s*\/?>/i.exec(html);
  expect(meta, 'docs/index.html needs a meta Content-Security-Policy').toBeTruthy();
  const map = new Map<string, string[]>();
  for (const part of meta![2].split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) map.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return map;
}

describe('browser edition build stays local-only', () => {
  it('loads only same-origin assets and keeps CSP protections in docs/index.html', () => {
    const html = read('docs/index.html');
    const csp = cspDirectives(html);

    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    expect(csp.get('manifest-src')).toEqual(["'self'"]);

    const scriptSrc = csp.get('script-src') ?? [];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    for (const token of scriptSrc) {
      expect(["'self'", "'unsafe-eval'", "'wasm-unsafe-eval'"]).toContain(token);
    }

    const connectSrc = csp.get('connect-src') ?? [];
    for (const token of connectSrc) {
      expect(["'self'", 'https:', 'http:']).toContain(token);
    }
    const fontSrc = csp.get('font-src') ?? [];
    for (const token of fontSrc) expect(["'self'", 'data:']).toContain(token);
    const imgSrc = csp.get('img-src') ?? [];
    expect(imgSrc).toContain("'self'");
    for (const token of imgSrc) expect(["'self'", 'data:', 'blob:']).toContain(token);
    for (const directive of ['worker-src', 'frame-src', 'media-src', 'child-src']) {
      expect(csp.get(directive), `${directive} must be locked down`).toEqual(["'none'"]);
    }

    expect(html).toContain('<meta name="referrer" content="strict-origin-when-cross-origin" />');
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/<style\b/i);
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<base\b/i);

    // No inline scripts. Every script is a local file, and frame-bust runs first.
    const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const match of scripts) {
      const src = /\bsrc=["']([^"']+)["']/i.exec(match[1])?.[1] ?? '';
      expect(src, 'inline scripts are not allowed in the static build').toMatch(/^\.\//);
      expect(fs.existsSync(path.join(docsDir, src.replace(/^\.\//, ''))), `${src} exists`).toBe(true);
    }
    const frameBustAt = html.indexOf('./frame-bust.js');
    const appScriptAt = html.indexOf('./assets/index-');
    expect(frameBustAt).toBeGreaterThan(-1);
    expect(appScriptAt).toBeGreaterThan(frameBustAt);

    // Links must be local, and the build must not add prefetch or preconnect hints.
    for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
      const tag = match[0];
      const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1] ?? '';
      expect(href, tag).toMatch(/^\.\//);
      expect(fs.existsSync(path.join(docsDir, href.replace(/^\.\//, ''))), `${href} exists`).toBe(true);
      expect(tag, 'prefetch/preconnect/modulepreload hints can load remote hosts').not.toMatch(
        /\brel=["'](?:preconnect|dns-prefetch|prefetch|modulepreload|preload)["']/i,
      );
    }
  });

  it('ships no source maps, remote CSS assets, or telemetry and beacon sinks', () => {
    const allFiles = walk(docsDir);
    expect(allFiles.filter((file) => file.endsWith('.map'))).toEqual([]);

    const assetFiles = fs.readdirSync(path.join(docsDir, 'assets'));
    const jsFiles = assetFiles.filter((name) => name.endsWith('.js'));
    const cssFiles = assetFiles.filter((name) => name.endsWith('.css'));
    expect(jsFiles.length).toBeGreaterThan(0);
    expect(cssFiles.length).toBeGreaterThan(0);

    const forbiddenSinks = [
      'navigator.sendBeacon',
      'new WebSocket',
      'new EventSource',
      'serviceWorker.register',
      'importScripts(',
      'document.cookie',
      'new Image(',
      'sourceMappingURL',
      'googletagmanager',
      'google-analytics.com',
      'doubleclick.net',
      'connect.facebook.net',
      'hotjar.com',
      'clarity.ms',
      'fullstory.com',
      'cdn.jsdelivr.net',
      'unpkg.com',
      'cdnjs.cloudflare.com',
    ];
    for (const name of jsFiles) {
      const code = fs.readFileSync(path.join(docsDir, 'assets', name), 'utf8');
      for (const sink of forbiddenSinks) {
        expect(code.includes(sink), `${name} must not contain ${sink}`).toBe(false);
      }
    }

    for (const name of cssFiles) {
      const css = fs.readFileSync(path.join(docsDir, 'assets', name), 'utf8');
      expect(css, `${name} must not @import remote CSS`).not.toMatch(/@import\b/i);
      expect(css, `${name} must not fetch remote url() assets`).not.toMatch(/url\(\s*['"]?https?:/i);
      for (const match of css.matchAll(/url\(\s*['"]?(\.\/[^'")]+)['"]?\s*\)/g)) {
        expect(fs.existsSync(path.join(docsDir, 'assets', match[1].replace(/^\.\//, ''))), match[1]).toBe(true);
      }
      expect(css, `${name} should bundle local font files`).toMatch(/\.woff2/);
    }
    expect(assetFiles.some((name) => name.endsWith('.woff2'))).toBe(true);
  });

  it('keeps server-only File and DNS helpers out of the browser bundle', () => {
    const jsFiles = fs.readdirSync(path.join(docsDir, 'assets')).filter((name) => name.endsWith('.js'));
    expect(jsFiles.length).toBeGreaterThan(0);
    const serverOnly = ['node:fs', 'node:path', 'node:dns', 'getBuiltinModule', 'File path escapes the files folder.'];
    for (const name of jsFiles) {
      const code = fs.readFileSync(path.join(docsDir, 'assets', name), 'utf8');
      for (const text of serverOnly) {
        expect(code.includes(text), `${name} must not contain ${text}`).toBe(false);
      }
    }
  });

  it('keeps the web manifest local-only with no extra capabilities', () => {
    const raw = read('docs/manifest.webmanifest');
    expect(raw).not.toMatch(/https?:\/\//i);
    const manifest = JSON.parse(raw) as Record<string, unknown> & { icons?: { src: string }[] };
    expect(String(manifest.start_url)).toMatch(/^\.\//);
    expect(String(manifest.scope)).toMatch(/^\.\//);
    expect('permissions' in manifest).toBe(false);
    expect('related_applications' in manifest).toBe(false);
    for (const icon of manifest.icons ?? []) {
      expect(icon.src).not.toMatch(/^(?:https?:)?\/\//);
      expect(fs.existsSync(path.join(docsDir, icon.src.replace(/^\.\//, ''))), icon.src).toBe(true);
    }
  });

  it('publishes no local data, secret, or build-leftover files from docs/', () => {
    const files = walk(docsDir);
    const forbidden = [
      /(^|\/)\.data(\/|$)/,
      /(^|\/)\.git(\/|$)/,
      /(^|\/)node_modules(\/|$)/,
      /(^|\/)(?:server|src|scripts)(\/|$)/,
      /(^|\/)\.env(?:\.|$)/,
      /\.map$/,
      /\.log$/,
      /\.pem$/,
      /\.key$/,
      /(^|\/)(?:id_rsa|id_ed25519)$/,
      /(^|\/)(?:access-key\.txt|secret\.key|credentials\.json|api-keys\.json|workflows\.json|executions\.json|variables\.json|versions\.json|retention\.json|audit-log\.json|webhook-log\.json|public-limits\.json)$/,
    ];
    for (const file of files) {
      for (const pattern of forbidden) {
        expect(pattern.test(file), `docs/${file} must not be published`).toBe(false);
      }
    }
    for (const required of ['index.html', 'frame-bust.js', 'robots.txt', 'security.txt', '.well-known/security.txt', 'USAGE.md']) {
      expect(files, `docs/${required} is required`).toContain(required);
    }
    // Static trust files in docs/ must match public/ copies.
    for (const file of ['frame-bust.js', 'manifest.webmanifest', 'robots.txt', 'security.txt', '.well-known/security.txt', 'favicon.svg']) {
      expect(read(`docs/${file}`), `docs/${file} matches public/${file}`).toBe(read(`public/${file}`));
    }
    const frameBust = read('docs/frame-bust.js');
    expect(frameBust).not.toMatch(/innerHTML|\beval\(|<script/i);
  });

  it('uses no telemetry packages, install hooks, or non-registry dependencies', () => {
    const pkg = JSON.parse(read('package.json')) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
      expect(pkg.scripts?.[hook], `package.json must not define ${hook}`).toBeUndefined();
    }
    expect(pkg.dependencies?.['@fontsource-variable/instrument-sans']).toBeTruthy();
    expect(pkg.dependencies?.['@fontsource-variable/jetbrains-mono']).toBeTruthy();
    expect(pkg.dependencies?.['@fontsource/instrument-serif']).toBeTruthy();

    const lock = JSON.parse(read('package-lock.json')) as {
      packages?: Record<string, { resolved?: string; hasInstallScript?: boolean; dev?: boolean; optional?: boolean }>;
    };
    const entries = Object.entries(lock.packages ?? {});
    const packageNames = entries.filter(([key]) => key).map(([key]) => key.replace(/.*node_modules\//, ''));
    const tracker = /telemetry|analytics|sentry|posthog|mixpanel|segment|amplitude|tracking|beacon|bugsnag|newrelic|rollbar|logrocket|plausible|umami|matomo|hotjar|clarity|fullstory/i;
    expect(packageNames.filter((name) => tracker.test(name))).toEqual([]);

    for (const [key, meta] of entries) {
      if (meta.resolved) {
        expect(new URL(meta.resolved).host, `${key} resolved host`).toBe('registry.npmjs.org');
      }
    }
    const installScripts = entries.filter(([, meta]) => meta.hasInstallScript).map(([key]) => key);
    for (const key of installScripts) {
      expect(['node_modules/esbuild', 'node_modules/fsevents'], `${key} install script`).toContain(key);
    }
    const fontFiles = walk(path.join(docsDir, 'assets')).filter((file) => file.endsWith('.woff2'));
    expect(fontFiles.length).toBeGreaterThanOrEqual(3);
  });
});
