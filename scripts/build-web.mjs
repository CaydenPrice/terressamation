#!/usr/bin/env node
/**
 * Build the static browser edition into docs/ for GitHub Pages.
 * Keeps the Markdown guides in docs/ and removes only old app build files.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.join(root, 'docs');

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
for (const name of stale) {
  fs.rmSync(path.join(docs, name), { recursive: true, force: true });
}
fs.mkdirSync(docs, { recursive: true });
fs.writeFileSync(path.join(docs, '.nojekyll'), '');

function run(label, args) {
  console.log(`\n[build:web] ${label}`);
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('Typecheck', [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit']);
run('Build browser edition into docs/', [
  path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
  'build',
  '--mode',
  'web',
]);

const indexFile = path.join(docs, 'index.html');
if (!fs.existsSync(indexFile)) {
  console.error('[build:web] docs/index.html was not created.');
  process.exit(1);
}
const html = fs.readFileSync(indexFile, 'utf8');
if (!html.includes('./assets/')) {
  console.error('[build:web] docs/index.html does not point at the relative assets folder.');
  process.exit(1);
}
if (!html.includes('Content-Security-Policy')) {
  console.error('[build:web] docs/index.html is missing the Content-Security-Policy meta tag.');
  process.exit(1);
}
console.log('\n[build:web] Ready: docs/index.html + docs/assets/');
