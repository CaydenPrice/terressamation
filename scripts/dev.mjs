import { spawn } from 'node:child_process';
import path from 'node:path';

const cwd = process.cwd();
const binExt = process.platform === 'win32' ? '.cmd' : '';

// Bind to loopback by default so other machines on the network cannot reach
// the dev server (which serves project files). Set TERRESSAMATION_DEV_HOST to
// an explicit address, for example 0.0.0.0, only when you need LAN or preview
// access.
const devHost = process.env.TERRESSAMATION_DEV_HOST || '127.0.0.1';

// Extra Host header names are allowed only when PREVIEW_HOSTNAME is set on
// purpose. No preview or tunnel domains are trusted by default.
const previewHost = (process.env.PREVIEW_HOSTNAME || '').trim();
const sharedEnv = {
  ...process.env,
  ...(previewHost && !process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS
    ? { __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: previewHost }
    : {}),
};

const children = [];
let stopping = false;

function start(label, command, args, env = {}) {
  const child = spawn(command, args, {
    cwd,
    env: { ...sharedEnv, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);

  const forward = (stream, target) => {
    let buffer = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) target.write(`[${label}] ${line}\n`);
    });
    stream.on('end', () => {
      if (buffer) target.write(`[${label}] ${buffer}\n`);
    });
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);

  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.error(`[${label}] exited (${signal ?? code}). Stopping dev servers.`);
    shutdown(code ?? 1);
  });
  return child;
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 400);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

start(
  'api',
  path.join(cwd, 'node_modules', '.bin', `tsx${binExt}`),
  ['watch', 'server/index.ts'],
  { API_PORT: process.env.API_PORT || '3001' },
);

start(
  'web',
  path.join(cwd, 'node_modules', '.bin', `vite${binExt}`),
  ['--host', devHost, '--port', '3000'],
);
