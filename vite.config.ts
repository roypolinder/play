import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./src/client', import.meta.url));
const shared = fileURLToPath(new URL('./src/shared', import.meta.url));

export default defineConfig({
  root,
  resolve: { alias: { '@shared': shared } },
  build: { outDir: fileURLToPath(new URL('./dist/client', import.meta.url)), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 900 },
  server: {
    port: 5173,
    proxy: { '/ws': { target: 'ws://127.0.0.1:3000', ws: true } },
  },
  test: {
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
  },
} as import('vite').UserConfig & { test: unknown });
