import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const exists = (relative: string) => fs.existsSync(path.join(root, relative));

const SHA = '[0-9a-f]{40}';

describe('platform and build hardening', () => {
  it('blocks local data and key files in the Vite dev server', () => {
    const config = read('vite.config.ts');
    expect(config).toContain('fs:');
    expect(config).toContain('strict: true');
    expect(config).toContain('deny: DEV_FS_DENY');
    for (const pattern of [
      "'.env'",
      "'.env.*'",
      "'.data'",
      "'.data/**'",
      "'**/.data/**'",
      "'**/access-key.txt'",
      "'**/secret.key'",
      "'**/workflows.json'",
      "'**/folders.json'",
      "'**/custom-nodes.json'",
      "'**/schedules.json'",
      "'**/audit-log.json'",
      "'**/webhook-log.json'",
      "'**/public-limits.json'",
      "'**/retention.json'",
      "'**/credentials.json'",
      "'**/executions.json'",
      "'**/*.{crt,pem,key}'",
    ]) {
      expect(config).toContain(pattern);
    }
    expect(config).not.toMatch(/host:\s*['"]0\.0\.0\.0['"]/);
    expect(config).toContain("process.env.TERRESSAMATION_DEV_HOST || '127.0.0.1'");
    expect(config).toContain("'X-Frame-Options': 'DENY'");
    expect(config).toContain("frame-ancestors 'none'");
    expect(config).toContain("'Referrer-Policy': 'strict-origin-when-cross-origin'");
  });

  it('dev script binds loopback by default and has no hardcoded preview hosts', () => {
    const dev = read('scripts/dev.mjs');
    expect(dev).not.toContain('freebuff.site');
    expect(dev).not.toContain('agent37.app');
    expect(dev).not.toMatch(/PREVIEW_HOSTNAME\s*\|\|\s*['"]http/);
    expect(dev).not.toMatch(/PREVIEW_HOSTNAME\s*\|\|\s*['"][a-z0-9]/);
    expect(dev).toContain("process.env.TERRESSAMATION_DEV_HOST || '127.0.0.1'");
    expect(dev).toContain("['--host', devHost, '--port', '3000']");
    expect(dev).toContain('PREVIEW_HOSTNAME');
    expect(dev).toMatch(/previewHost\s*&&\s*!process\.env\.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS/);
  });

  it('development API binds loopback by default and allows an explicit opt-in', () => {
    const server = read('server/index.ts');
    expect(server).toContain("process.env.API_HOST || '127.0.0.1'");
    expect(server).toContain('app.listen(port, host');
    expect(server).not.toContain("app.listen(port, '0.0.0.0'");
    expect(server).toContain("isProd ? process.env.HOST || '0.0.0.0'");
  });

  it('index.html sets a referrer policy and loads the static frame-bust script', () => {
    const html = read('index.html');
    expect(html).toContain('<meta name="referrer" content="strict-origin-when-cross-origin" />');
    expect(html).toContain('<script src="%BASE_URL%frame-bust.js"></script>');
    const frameScriptAt = html.indexOf('%BASE_URL%frame-bust.js');
    const appScriptAt = html.indexOf('/src/main.tsx');
    expect(frameScriptAt).toBeGreaterThan(-1);
    expect(appScriptAt).toBeGreaterThan(frameScriptAt);
    expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    const config = read('vite.config.ts');
    expect(config).toContain('webCspPlugin');
    expect(config).toContain('Content-Security-Policy');
    expect(config).toContain('sourcemap: false');
  });

  it('public/frame-bust.js is valid, self-contained, and hides framed pages', () => {
    expect(exists('public/frame-bust.js')).toBe(true);
    const script = read('public/frame-bust.js');
    expect(script).toContain('window.top === window.self');
    expect(script).toContain('window.top.location = window.self.location.href');
    expect(script).toContain('frame-bust-notice');
    expect(script).not.toContain('innerHTML');
    expect(script).not.toContain('eval(');
    expect(script).not.toMatch(/<script/i);
    const checked = spawnSync(process.execPath, ['--check', path.join(root, 'public/frame-bust.js')], {
      encoding: 'utf8',
    });
    expect(checked.status, checked.stderr).toBe(0);
  });

  it('ships robots.txt and RFC 9116 security.txt contacts', () => {
    expect(read('public/robots.txt')).toContain('User-agent: *');
    expect(read('public/robots.txt')).toContain('Allow: /');
    for (const file of ['public/.well-known/security.txt', 'public/security.txt']) {
      expect(exists(file)).toBe(true);
      const text = read(file);
      expect(text).toMatch(/^Contact: mailto:kidder797@gmail\.com$/m);
      expect(text).toMatch(/^Expires: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/m);
      expect(text).toMatch(/^Preferred-Languages: en$/m);
      expect(text).toMatch(/^Policy: https:\/\/github\.com\/caydenwolfe\/terressamation\/blob\/main\/SECURITY\.md$/m);
    }
    expect(read('public/.well-known/security.txt')).toContain(
      'Canonical: https://caydenwolfe.github.io/terressamation/.well-known/security.txt',
    );
    const expires = new Date(/^Expires: (.+)$/m.exec(read('public/.well-known/security.txt'))?.[1] ?? '');
    expect(Number.isNaN(expires.getTime())).toBe(false);
    expect(expires.getUTCFullYear()).toBeGreaterThanOrEqual(2027);
  });

  it('build-web script validates trust files, framing, maps, and local-only assets', () => {
    const script = read('scripts/build-web.mjs');
    for (const check of [
      '--out-dir',
      'Content-Security-Policy',
      'strict-origin-when-cross-origin',
      'frame-bust.js',
      'robots.txt',
      'security.txt',
      '.well-known/security.txt',
      '.nojekyll',
      'folders\\.json|custom-nodes\\.json|schedules\\.json',
      "endsWith('.map')",
      'externalScripts',
      'externalStyles',
    ]) {
      expect(script).toContain(check);
    }
    expect(script).toContain("const isDefaultOut = outDir === docs;");
  });

  it('CI pins Actions to commit SHAs and runs production audit plus web build check', () => {
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toContain('permissions:\n  contents: read');
    expect(ci).not.toContain('pull_request_target');
    expect(ci).not.toContain('write-all');
    expect(ci).toContain('persist-credentials: false');
    expect(ci).toContain('npm audit --omit=dev --audit-level=high');
    expect(ci).toContain('node scripts/build-web.mjs --out-dir /tmp/terressamation-web-build');
    expect(ci).toContain('timeout-minutes: 15');

    const usesLines = ci.split('\n').filter((line) => /^\s*uses:/.test(line));
    expect(usesLines.length).toBeGreaterThanOrEqual(3);
    for (const line of usesLines) {
      expect(line).toMatch(new RegExp(`^\\s*uses: [\\w.-]+/[\\w.-]+@${SHA}\\s+#\\s+v\\d`));
    }
    expect(ci).toContain('actions/checkout@11d5960a326750d5838078e36cf38b85af677262');
    expect(ci).toContain('actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020');
    expect(ci).toContain('actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02');
  });

  it('Dependabot watches npm and GitHub Actions', () => {
    expect(exists('.github/dependabot.yml')).toBe(true);
    const dependabot = read('.github/dependabot.yml');
    expect(dependabot).toContain('version: 2');
    expect(dependabot).toContain('package-ecosystem: "npm"');
    expect(dependabot).toContain('package-ecosystem: "github-actions"');
    expect(dependabot).toMatch(/interval: "weekly"/);
  });

  it('shows a notice when framed and does nothing at top level', () => {
    const code = read('public/frame-bust.js');
    const run = (sameTop: boolean) => {
      const appended: any[] = [];
      const root = { style: { display: '' } };
      const body = { appendChild(el: any) { appended.push(el); } };
      const mount = { textContent: 'app' };
      const doc = {
        documentElement: root,
        body,
        readyState: 'complete',
        getElementById(id: string) {
          if (id === 'root') return mount;
          if (id === 'frame-bust-notice') return appended[0] ?? null;
          return null;
        },
        createElement(tag: string) {
          return {
            tag,
            style: {},
            children: [] as any[],
            setAttribute(key: string, value: string) { (this as any)[key] = value; },
            appendChild(child: any) { this.children.push(child); },
          };
        },
        addEventListener() {},
      };
      const win: any = { setTimeout: (fn: () => void) => fn() };
      if (sameTop) {
        win.self = win;
        win.top = win;
        win.location = { href: 'https://caydenwolfe.github.io/terressamation/' };
      } else {
        win.self = { location: { href: 'https://caydenwolfe.github.io/terressamation/' } };
        win.top = {
          get location(): unknown {
            return {};
          },
          set location(_value: unknown) {
            throw new Error('SecurityError');
          },
        };
      }
      // The script only reads window/document and uses no other browser APIs.
      new Function('window', 'document', code).call(win, win, doc);
      return { root, mount, notice: appended[0] };
    };

    const top = run(true);
    expect(top.notice).toBeUndefined();
    expect(top.mount.textContent).toBe('app');

    const framed = run(false);
    expect(framed.notice.id).toBe('frame-bust-notice');
    expect(framed.notice.role).toBe('alert');
    expect(framed.notice.children[0].textContent).toContain('cannot be shown inside another site');
    expect(framed.notice.children[2].target).toBe('_top');
    expect(framed.root.style.display).toBe('');
  });

  it('container configs keep the app unprivileged and drop capabilities', () => {
    const dockerfile = read('Dockerfile');
    expect(dockerfile).toMatch(/^USER node$/m);
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(dockerfile).not.toMatch(/^USER root$/m);
    const compose = read('docker-compose.yml');
    expect(compose).toContain('no-new-privileges:true');
    expect(compose).toContain('cap_drop:');
    expect(compose).toContain('- ALL');
    expect(compose).toContain('init: true');
    expect(compose).not.toContain('privileged: true');
    const ignore = read('.dockerignore');
    for (const entry of ['.git', '.env', '.data', '.logs', 'node_modules']) {
      expect(ignore).toContain(entry);
    }
  });
});
