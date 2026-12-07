/**
 * Browser build of Groundplan (`npm run build:web`, output in `dist-web/`).
 *
 * The desktop main process, preload and renderer are bundled together into one
 * page. Electron and the Node modules they use are swapped for the shims in
 * `src/web/shims`, so the editor's own code is the same as the desktop app's.
 * See docs/web-build.md.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string };
const shim = (name: string) => resolve(__dirname, 'src/web/shims', name);

export default defineConfig({
  root: resolve(__dirname, 'src/web'),
  base: './',
  plugins: [react()],
  define: {
    __GROUNDPLAN_VERSION__: JSON.stringify(pkg.version),
    // The main process finds its window files relative to its own folder.
    __dirname: JSON.stringify('/app/out/main'),
    __filename: JSON.stringify('/app/out/main/index.js'),
  },
  resolve: {
    alias: [
      { find: /^electron$/, replacement: shim('electron.ts') },
      { find: /^(node:)?fs\/promises$/, replacement: shim('fs-promises.ts') },
      { find: /^(node:)?fs$/, replacement: shim('fs.ts') },
      { find: /^(node:)?path$/, replacement: 'path-browserify' },
      { find: /^(node:)?crypto$/, replacement: shim('crypto.ts') },
      { find: /^(node:)?url$/, replacement: shim('url.ts') },
      { find: /^(node:)?(http|https|child_process)$/, replacement: shim('unavailable.ts') },
      { find: /^(node:)?buffer$/, replacement: resolve(__dirname, 'node_modules/buffer/index.js') },
      { find: /^(node:)?events$/, replacement: resolve(__dirname, 'node_modules/events/events.js') },
      { find: /^(node:)?stream$/, replacement: 'stream-browserify' },
      { find: /^(node:)?process$/, replacement: shim('process-module.ts') },
    ],
  },
  build: {
    outDir: resolve(__dirname, 'dist-web'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    assetsInlineLimit: 0,
  },
  worker: { format: 'es' },
});
