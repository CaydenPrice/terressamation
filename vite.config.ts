import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `vite build --mode web` builds the static browser edition into docs/ for
// GitHub Pages. The default build produces the self-hosted server UI in dist/.
export default defineConfig(({ mode }) => {
  const web = mode === 'web';
  return {
    plugins: [react()],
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
