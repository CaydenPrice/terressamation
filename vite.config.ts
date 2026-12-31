import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Content Security Policy for the static browser edition (GitHub Pages cannot
// send response headers). Scripts come only from the site; 'unsafe-eval' is
// needed for the workflow expression engine (new Function). Network calls are
// limited to HTTPS/HTTP so integration nodes can still reach their services.
const WEB_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: http:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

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
      alias: {
        // The workflow engine imports node:crypto. In browser bundles it gets a
        // small synchronous WebCrypto-free stand-in with the same calls.
        'node:crypto': fileURLToPath(new URL('./src/lib/browser/crypto.ts', import.meta.url)),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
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
