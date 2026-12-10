import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    // `mdb-reader` ships ESM only. The main process is bundled as CommonJS, so
    // leaving it external makes the packaged app die on `require()` of an ES
    // module — a failure that only appears once packaged, never in dev.
    // Bundling it lets Rollup convert it.
    //
    // `three` is bundled for the same kind of reason. The AI tools share gear
    // code with the 3D view, which imports `three/examples/jsm/...`.
    // electron-builder strips every `examples` folder from node_modules, so an
    // external require of that path crashed 1.4.3 at launch. Bundled, Rollup
    // drops the 3D code the main process never calls.
    plugins: [externalizeDepsPlugin({ exclude: ['mdb-reader', 'three'] })],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') },
      },
    },
  },
});
