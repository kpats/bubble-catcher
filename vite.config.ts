import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  server: { host: '0.0.0.0' },
  build: {
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        tv: resolve(root, 'tv/index.html'),
        camera: resolve(root, 'camera/index.html'),
      },
    },
  },
});
