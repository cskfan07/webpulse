import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  root: fileURLToPath(new URL('../video-benchmark', import.meta.url)),
  build: { outDir: fileURLToPath(new URL('../dist-video-benchmark', import.meta.url)), emptyOutDir: true },
});
