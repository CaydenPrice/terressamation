import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store';
import { seedStore } from './seed';
import { createApp } from './app';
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

const server = app.listen(port, '0.0.0.0', () => {
  const mode = isProd ? 'app + API' : 'API';
  console.log(`[terressamation] ${mode} listening on http://127.0.0.1:${port}`);
  console.log(`[terressamation] data directory: ${dataDir}`);
  if (access.generated && access.keyFile) {
    console.log(`[terressamation] Studio access key generated and saved to ${access.keyFile}`);
    console.log('[terressamation] Open the UI and enter that key. Set TERRESSAMATION_ACCESS_KEY to choose your own.');
  } else if (access.accessKey) {
    console.log('[terressamation] Studio access key is required for the UI and internal API.');
  } else if (isProd) {
    console.log('[terressamation] WARNING: TERRESSAMATION_ALLOW_OPEN=true, so the studio API is open to anyone who can reach it.');
  } else {
    console.log('[terressamation] Studio access key: not set (development mode is open on this machine).');
  }
});

let closing = false;
function shutdown(signal: string): void {
  if (closing) return;
  closing = true;
  console.log(`[terressamation] ${signal} received, shutting down`);
  scheduler.stop();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
