import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
import { resolve } from 'node:path';
import { federatedDependencies } from './vite.shared-federation.js';

// Same idea as the admin config, but for the student app.
export default defineConfig({
  root: resolve(process.cwd(), 'apps/student'),
  cacheDir: resolve(process.cwd(), 'node_modules/.vite-student'),
  plugins: [
    react(),
    federation({
      name: 'student',
      filename: 'remoteEntry.js',
      exposes: { './StudentApp': resolve(process.cwd(), 'apps/student/src/StudentApp.jsx') },
      shared: federatedDependencies,
    }),
  ],
  resolve: {
    alias: { '@shared': resolve(process.cwd(), 'packages/shared/src') },
  },
  server: { port: 5002, strictPort: true, fs: { allow: [process.cwd()] } },
  preview: { port: 5002, strictPort: true },
  build: {
    outDir: resolve(process.cwd(), 'dist/student'),
    emptyOutDir: true,
    target: 'esnext',
  },
});
