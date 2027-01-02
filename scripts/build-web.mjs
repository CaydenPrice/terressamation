#!/usr/bin/env node
/**
 * Build the static browser edition into docs/ for GitHub Pages.
 * Keeps the Markdown guides in docs/ and removes only old app build files.
 *
 * Pass `--out-dir <dir>` (or `--out-dir=<dir>`) to build into another folder
 * without changing docs/. CI uses this to validate the web build.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.join(root, 'docs');

function readOutDir() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out-dir') {
      const value = args[i + 1];
      if (!value) {
        console.error('[build:web] --out-dir needs a folder path.');
        process.exit(1);
      }
      return path.resolve(root, value);
    }
    if (args[i].startsWith('--out-dir=')) {
      const value = args[i].slice('--out-dir='.length);
      if (!value) {
        console.error('[build:web] --out-dir needs a folder path.');
        process.exit(1);
      }
      return path.resolve(root, value);
    }
  }
  return docs;
}

const outDir = readOutDir();
const isDefaultOut = outDir === docs;
const relativeOut = path.relative(root, outDir);
const label = isDefaultOut ? 'docs' : relativeOut && !relativeOut.startsWith('..') ? relativeOut : outDir;

const stale = [
  'assets',
  'index.html',
  'manifest.webmanifest',
  'favicon.svg',
  'site.css',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
];
if (isDefaultOut) {
  for (const name of stale) {
    fs.rmSync(path.join(docs, name), { recursive: true, force: true });
  }
} else {
  fs.rmSync(outDir, { recursive: true, force: true });
}
fs.mkdirSync(outDir, { recursive: true });
if (isDefaultOut) fs.writeFileSync(path.join(docs, '.nojekyll'), '');

function run(stepLabel, args) {
  console.log(`\n[build:web] ${stepLabel}`);
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function fail(message) {
  console.error(`[build:web] ${message}`);
  process.exit(1);
}

function collectFiles(dir, base = dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, base, list);
    else list.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return list;
}

run('Typecheck', [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit']);
run(
  `Build browser edition into ${label}/`,
  [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'build',
    '--mode',
    'web',
    ...(isDefaultOut ? [] : ['--outDir', outDir, '--emptyOutDir']),
  ],
);

const indexFile = path.join(outDir, 'index.html');
if (!fs.existsSync(indexFile)) fail(`${label}/index.html was not created.`);
const html = fs.readFileSync(indexFile, 'utf8');
if (!html.includes('./assets/')) {
  fail(`${label}/index.html does not point at the relative assets folder.`);
}
if (!html.includes('name="referrer"') || !html.includes('strict-origin-when-cross-origin')) {
  fail(`${label}/index.html is missing the strict-origin-when-cross-origin referrer policy.`);
}

function readBuilt(relative) {
  return fs.readFileSync(path.join(outDir, relative), 'utf8');
}

function parseCsp(source) {
  const meta = /<meta\s+http-equiv=["']Content-Security-Policy["']\s+content=(["'])([\s\S]*?)\1\s*\/?>/i.exec(source);
  if (!meta) fail(`${label}/index.html is missing the Content-Security-Policy meta tag.`);
  const directives = new Map();
  for (const part of meta[2].split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) directives.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return directives;
}

function expectDirective(csp, name, allowed, required = allowed) {
  const tokens = csp.get(name) ?? [];
  for (const token of tokens) {
    if (!allowed.includes(token)) fail(`${label}/index.html CSP ${name} has unexpected token ${token}.`);
  }
  for (const token of required) {
    if (!tokens.includes(token)) fail(`${label}/index.html CSP ${name} must include ${token}.`);
  }
}

const csp = parseCsp(html);
expectDirective(csp, 'default-src', ["'self'"]);
expectDirective(csp, 'script-src', ["'self'", "'unsafe-eval'", "'wasm-unsafe-eval'"], ["'self'"]);
expectDirective(csp, 'style-src', ["'self'", "'unsafe-inline'"], ["'self'"]);
expectDirective(csp, 'img-src', ["'self'", 'data:', 'blob:'], ["'self'"]);
expectDirective(csp, 'font-src', ["'self'", 'data:'], ["'self'"]);
expectDirective(csp, 'connect-src', ["'self'", 'https:', 'http:'], ["'self'"]);
expectDirective(csp, 'manifest-src', ["'self'"]);
expectDirective(csp, 'object-src', ["'none'"]);
expectDirective(csp, 'base-uri', ["'self'"]);
expectDirective(csp, 'form-action', ["'self'"]);
for (const name of ['worker-src', 'frame-src', 'media-src', 'child-src']) {
  expectDirective(csp, name, ["'none'"]);
}
if (/https?:\/\//i.test(html)) fail(`${label}/index.html contains an absolute http(s) URL.`);
if (/<base\b/i.test(html)) fail(`${label}/index.html contains a base tag.`);
if (/<img\b|<iframe\b/i.test(html)) fail(`${label}/index.html contains an image or frame tag.`);
if (/<style\b/i.test(html) || /\sstyle=/i.test(html)) fail(`${label}/index.html contains inline styles.`);

// Scripts must be local files with no inline body, and frame-bust must run first.
const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
if (!scriptTags.length) fail(`${label}/index.html loads no scripts.`);
for (const match of scriptTags) {
  const src = /\bsrc=["']([^"']+)["']/i.exec(match[1])?.[1] ?? '';
  if (!src) fail(`${label}/index.html contains an inline script.`);
  if (!/^\.\//.test(src)) fail(`${label}/index.html loads a non-local script: ${src}`);
  if (!fs.existsSync(path.join(outDir, src.replace(/^\.\//, '')))) fail(`${label}/${src} is missing.`);
  if (match[2].trim()) fail(`${label}/index.html script ${src} has inline content.`);
}
const frameBustAt = html.indexOf('./frame-bust.js');
const appScriptAt = html.indexOf('./assets/index-');
if (frameBustAt === -1) fail(`${label}/index.html does not load frame-bust.js.`);
if (appScriptAt === -1 || frameBustAt > appScriptAt) {
  fail(`${label}/index.html must load frame-bust.js before the app script.`);
}

// Links must be local, exist in the build, and never prefetch or preconnect.
for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
  const tag = match[0];
  const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1] ?? '';
  if (!/^\.\//.test(href)) fail(`${label}/index.html contains a non-local link: ${tag}`);
  if (!fs.existsSync(path.join(outDir, href.replace(/^\.\//, '')))) fail(`${label}/${href} is missing.`);
  if (/\brel=["'](?:preconnect|dns-prefetch|prefetch|preload|modulepreload)["']/i.test(tag)) {
    fail(`${label}/index.html contains a resource hint that can load remote hosts: ${tag}`);
  }
}

const externalScripts = scriptTags
  .map((match) => /\bsrc=["']([^"']+)["']/i.exec(match[1])?.[1] ?? '')
  .filter((src) => !/^\.\//.test(src));
if (externalScripts.length) {
  fail(`${label}/index.html loads non-local scripts: ${externalScripts.join(', ')}`);
}
const externalStyles = [...html.matchAll(/<link\b[^>]*>/gi)]
  .map((match) => match[0])
  .filter((tag) => /\brel=["']stylesheet["']/i.test(tag))
  .map((tag) => /\bhref=["']([^"']+)["']/i.exec(tag)?.[1] ?? '')
  .filter((href) => href && !/^\.\//.test(href));
if (externalStyles.length) {
  fail(`${label}/index.html loads non-local stylesheets: ${externalStyles.join(', ')}`);
}

for (const required of ['robots.txt', 'security.txt', '.well-known/security.txt', 'manifest.webmanifest', 'favicon.svg']) {
  if (!fs.existsSync(path.join(outDir, required))) {
    fail(`${label}/${required} is missing.`);
  }
}
if (isDefaultOut && !fs.existsSync(path.join(docs, '.nojekyll'))) {
  fail('docs/.nojekyll is missing.');
}

const files = collectFiles(outDir);
const sourceMaps = files.filter((file) => file.endsWith('.map'));
if (sourceMaps.length) fail(`${label} contains source maps: ${sourceMaps.join(', ')}`);

const forbiddenFiles = [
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
  /(^|\/)(?:access-key\.txt|secret\.key|credentials\.json|api-keys\.json|workflows\.json|executions\.json|variables\.json|versions\.json|retention\.json|audit-log\.json|webhook-log\.json|public-limits\.json|folders\.json|custom-nodes\.json|schedules\.json)$/,
];
for (const file of files) {
  if (forbiddenFiles.some((pattern) => pattern.test(file))) {
    fail(`${label}/${file} must not be published.`);
  }
}

for (const name of [
  'frame-bust.js',
  'manifest.webmanifest',
  'robots.txt',
  'security.txt',
  '.well-known/security.txt',
  'favicon.svg',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
]) {
  const publicFile = path.join(root, 'public', name);
  if (!fs.existsSync(publicFile)) fail(`public/${name} is missing.`);
  if (!fs.existsSync(path.join(outDir, name))) fail(`${label}/${name} is missing.`);
  if (!fs.readFileSync(publicFile).equals(fs.readFileSync(path.join(outDir, name)))) {
    fail(`${label}/${name} does not match public/${name}.`);
  }
}

const manifestRaw = readBuilt('manifest.webmanifest');
if (/https?:\/\//i.test(manifestRaw)) fail(`${label}/manifest.webmanifest contains an absolute http(s) URL.`);
let manifest;
try {
  manifest = JSON.parse(manifestRaw);
} catch {
  fail(`${label}/manifest.webmanifest is not valid JSON.`);
}
if (!String(manifest.start_url ?? '').startsWith('./') || !String(manifest.scope ?? '').startsWith('./')) {
  fail(`${label}/manifest.webmanifest start_url and scope must be relative.`);
}
if ('permissions' in manifest || 'related_applications' in manifest) {
  fail(`${label}/manifest.webmanifest must not request extra permissions.`);
}
for (const icon of manifest.icons ?? []) {
  const src = String(icon.src ?? '');
  if (/^(?:https?:)?\/\//i.test(src) || src.startsWith('/')) {
    fail(`${label}/manifest.webmanifest has a non-local icon: ${src}`);
  }
  if (!fs.existsSync(path.join(outDir, src.replace(/^\.\//, '')))) {
    fail(`${label}/manifest.webmanifest icon ${src} is missing.`);
  }
}

const assetDir = path.join(outDir, 'assets');
if (fs.existsSync(assetDir)) {
  const assetNames = fs.readdirSync(assetDir);
  const cssFiles = assetNames.filter((name) => name.endsWith('.css'));
  const jsFiles = assetNames.filter((name) => name.endsWith('.js'));
  if (!jsFiles.length) fail(`${label}/assets has no JavaScript files.`);

  const forbiddenCss = [/@import\b/i, /url\(\s*['"]?(?:https?:)?\/\//i];
  for (const name of cssFiles) {
    const css = fs.readFileSync(path.join(assetDir, name), 'utf8');
    for (const pattern of forbiddenCss) {
      if (pattern.test(css)) fail(`${label}/assets/${name} loads a remote CSS asset (${pattern}).`);
    }
    for (const match of css.matchAll(/url\(\s*(['"]?)(\.\/[^'")]+)\1\s*\)/gi)) {
      const target = path.join(assetDir, match[2].replace(/^\.\//, ''));
      if (!fs.existsSync(target)) fail(`${label}/assets/${name} references a missing local file ${match[2]}.`);
    }
  }

  const forbiddenJs = [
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
    const code = fs.readFileSync(path.join(assetDir, name), 'utf8');
    for (const sink of forbiddenJs) {
      if (code.includes(sink)) fail(`${label}/assets/${name} must not contain ${sink}.`);
    }
  }
}

console.log(`\n[build:web] Ready: ${label}/index.html + ${label}/assets/ + trust files`);
