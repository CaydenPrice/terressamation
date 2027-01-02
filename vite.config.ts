import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Content Security Policy for the static browser edition (GitHub Pages cannot
// send response headers). Scripts come only from the site; 'unsafe-eval' is
// needed by the workflow Code node (it compiles operator code). Network calls
// are limited to HTTPS/HTTP so integration nodes can still reach their services.
const WEB_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https: http:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "worker-src 'none'",
  "frame-src 'none'",
  "media-src 'none'",
  "child-src 'none'",
].join('; ');

// The dev server must never serve local workflow data, saved connections,
// keys, or env files. Keep Vite's own defaults and add the data folder and
// data file names. These patterns apply to direct requests and /@fs/ requests.
const DEV_FS_DENY = [
  '.env',
  '.env.*',
  '**/.env',
  '**/.env.*',
  '*.{crt,pem,key}',
  '**/*.{crt,pem,key}',
  '**/.git/**',
  '.data',
  '.data/**',
  '**/.data/**',
  '**/access-key.txt',
  '**/secret.key',
  '**/credentials.json',
  '**/api-keys.json',
  '**/executions.json',
  '**/variables.json',
  '**/versions.json',
  '**/workflows.json',
  '**/folders.json',
  '**/custom-nodes.json',
  '**/schedules.json',
  '**/audit-log.json',
  '**/webhook-log.json',
  '**/public-limits.json',
  '**/retention.json',
];

function webCspPlugin(): Plugin {
  return {
    name: 'terressamation-web-csp',
    transformIndexHtml(html) {
      const meta = `<meta http-equiv="Content-Security-Policy" content="${WEB_CSP}" />`;
      return html.replace('<head>', `<head>\n    ${meta}`);
    },
  };
}

// `vite build --mode web` builds the static browser edition into docs/ for
// GitHub Pages. The default build produces the self-hosted server UI in dist/.
export default defineConfig(({ mode }) => {
  const web = mode === 'web';
  return {
    plugins: web ? [react(), webCspPlugin()] : [react()],
    base: web ? './' : '/',
    resolve: {
      alias: web
        ? [
            {
              find: 'node:crypto',
              replacement: fileURLToPath(new URL('./src/lib/browser/crypto.ts', import.meta.url)),
            },
            // Keep server-only File and DNS helpers out of the static bundle.
            {
              find: /^\.\/file-node$/,
              replacement: fileURLToPath(new URL('./src/lib/browser/file-node.ts', import.meta.url)),
            },
            {
              find: /^\.\/outbound-dns$/,
              replacement: fileURLToPath(new URL('./src/lib/browser/outbound-dns.ts', import.meta.url)),
            },
          ]
        : {
            // The workflow engine imports node:crypto. In browser bundles it gets a
            // small synchronous WebCrypto-free stand-in with the same calls.
            'node:crypto': fileURLToPath(new URL('./src/lib/browser/crypto.ts', import.meta.url)),
          },
    },
    server: {
      // Loopback by default. Set TERRESSAMATION_DEV_HOST=0.0.0.0 explicitly
      // when you need to reach the dev server from another device.
      host: process.env.TERRESSAMATION_DEV_HOST || '127.0.0.1',
      port: 3000,
      strictPort: true,
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Content-Security-Policy': "frame-ancestors 'none'",
      },
      fs: {
        strict: true,
        deny: DEV_FS_DENY,
      },
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3001',
        },
      },
    },
    build: {
      outDir: web ? 'docs' : 'dist',
      // docs/ also holds the Markdown guides, so the web build must not empty it.
      emptyOutDir: !web,
      sourcemap: false,
    },
  };
});
