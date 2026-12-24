import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: { lib: { entry: 'main/index.ts' } },
  },
  preload: {
    build: { lib: { entry: 'preload/index.ts' } },
  },
  renderer: {
    root: 'renderer',
    build: {
      outDir: 'out/renderer',
      // The page's content security policy blocks fonts inlined as data URLs.
      assetsInlineLimit: 0,
      rolldownOptions: { input: join(import.meta.dirname, 'renderer/index.html') },
    },
    plugins: [react(), tailwindcss()],
  },
});
