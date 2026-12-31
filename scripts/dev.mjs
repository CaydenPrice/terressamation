import { spawn } from 'node:child_process';
import path from 'node:path';

const cwd = process.cwd();
const binExt = process.platform === 'win32' ? '.cmd' : '';
const previewHost =
  process.env.PREVIEW_HOSTNAME ||
  'pv-3a4926d5a617-agent37-11dac35e-fe12-4404-b17a-8ec4846e40ce.freebuff.site,k3y07xdwgt-3000.agent37.app';

const sharedEnv = {
  ...process.env,
  __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS || previewHost,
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
  ['--host', '0.0.0.0', '--port', '3000'],
);
