import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store';
import { seedStore } from './seed';
import { createApp } from './app';
import { getLogConfig, logInfo, logWarn } from './log';
import { resolveAccessKey } from './access';
import { startScheduler } from './scheduler';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const isProd = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';

const dataDir = process.env.TERRESSAMATION_DATA_DIR
  ? path.resolve(process.env.TERRESSAMATION_DATA_DIR)
  : path.join(rootDir, '.data');

const store = new Store(dataDir);
await seedStore(store);

const access = resolveAccessKey(dataDir, isProd);
const app = createApp(store, {
  ...(isProd ? { staticDir: path.join(rootDir, 'dist') } : {}),
  ...(access.accessKey ? { accessKey: access.accessKey } : {}),
});
const scheduler = startScheduler(store);
const port = Number(isProd ? process.env.PORT || 3000 : process.env.API_PORT || 3001);
// Production listens on all interfaces so containers and proxies can reach it.
// Development stays on loopback unless the developer explicitly opts in.
const host = isProd ? process.env.HOST || '0.0.0.0' : process.env.API_HOST || '127.0.0.1';
const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;

const server = app.listen(port, host, () => {
  const mode = isProd ? 'app + API' : 'API';
  const log = getLogConfig();
  logInfo(`${mode} listening on http://${displayHost}:${port}`, {
    mode: isProd ? 'app+api' : 'api',
    port,
    host,
    dataDir,
    logFormat: log.format,
    logLevel: log.level,
  });
  logInfo(`data directory: ${dataDir}`, { dataDir });
  if (access.generated && access.keyFile) {
    logWarn(`Studio access key generated and saved to ${access.keyFile}`, {
      accessState: 'generated',
      keyFile: access.keyFile,
    });
    logInfo('Open the UI and enter that key. Set TERRESSAMATION_ACCESS_KEY to choose your own.', {
      accessState: 'generated',
    });
  } else if (access.accessKey) {
    logInfo('Studio access key is required for the UI and internal API.', { accessState: 'required' });
  } else if (isProd) {
    logWarn('WARNING: TERRESSAMATION_ALLOW_OPEN=true, so the studio API is open to anyone who can reach it.', {
      accessState: 'open',
    });
  } else {
    logInfo('Studio access key: not set (development mode is open on this machine).', {
      accessState: 'dev-open',
    });
  }
});

let closing = false;
function shutdown(signal: string): void {
  if (closing) return;
  closing = true;
  logInfo(`${signal} received, shutting down`, { signal });
  scheduler.stop();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
