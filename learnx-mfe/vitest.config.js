import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// A dedicated config for Vitest only - it is never passed to `vite`/`vite build`,
// so it can't affect dev/build/preview for host, admin, or student.
// It intentionally skips the module-federation plugin (irrelevant for tests)
// but reuses the same `@shared` alias as the three build configs so test
// files can import from apps/* and packages/shared with identical paths.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@shared': resolve(process.cwd(), 'packages/shared/src') },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    testTimeout: 15000,
    setupFiles: ['./vitest.setup.js'],
    css: true,
    include: [
      'apps/**/src/**/*.{test,spec}.{js,jsx}',
      'packages/**/src/**/*.{test,spec}.{js,jsx}',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['apps/**/src/**', 'packages/**/src/**'],
      exclude: ['**/*.test.{js,jsx}', '**/*.spec.{js,jsx}'],
    },
  },
});
