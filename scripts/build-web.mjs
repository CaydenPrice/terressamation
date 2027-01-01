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
if (!html.includes('Content-Security-Policy')) {
  fail(`${label}/index.html is missing the Content-Security-Policy meta tag.`);
}
if (!html.includes('name="referrer"') || !html.includes('strict-origin-when-cross-origin')) {
  fail(`${label}/index.html is missing the strict-origin-when-cross-origin referrer policy.`);
}

// GitHub Pages cannot send X-Frame-Options or a frame-ancestors header, so the
// static build ships a same-origin frame-bust script and must load it.
if (!fs.existsSync(path.join(outDir, 'frame-bust.js'))) {
  fail(`${label}/frame-bust.js is missing.`);
}
if (!/<script\b[^>]*\bsrc=["'](?:\.\/|\/)frame-bust\.js["']/.test(html)) {
  fail(`${label}/index.html does not load frame-bust.js.`);
}

for (const required of ['robots.txt', 'security.txt', '.well-known/security.txt']) {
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

const scriptSources = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map((match) => match[1]);
const externalScripts = scriptSources.filter((src) => !/^(\.\/|\/)/.test(src));
if (externalScripts.length) {
  fail(`${label}/index.html loads non-local scripts: ${externalScripts.join(', ')}`);
}
const externalStyles = [...html.matchAll(/<link\b[^>]*>/gi)]
  .map((match) => match[0])
  .filter((tag) => /\brel=["']stylesheet["']/i.test(tag))
  .map((tag) => /\bhref=["']([^"']+)["']/i.exec(tag)?.[1] ?? '')
  .filter((href) => href && !/^(\.\/|\/)/.test(href));
if (externalStyles.length) {
  fail(`${label}/index.html loads non-local stylesheets: ${externalStyles.join(', ')}`);
}

console.log(`\n[build:web] Ready: ${label}/index.html + ${label}/assets/ + trust files`);
