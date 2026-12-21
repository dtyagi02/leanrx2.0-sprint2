import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
import { resolve } from 'node:path';
import { federatedDependencies } from './vite.shared-federation.js';

// The admin app can run on its own (npm run dev:admin) or be loaded by the
// host as the "admin" remote. exposes.AdminApp is what the host imports.
export default defineConfig({
  root: resolve(process.cwd(), 'apps/admin'),
  cacheDir: resolve(process.cwd(), 'node_modules/.vite-admin'),
  plugins: [
    react(),
    federation({
      name: 'admin',
      filename: 'remoteEntry.js',
      exposes: { './AdminApp': resolve(process.cwd(), 'apps/admin/src/AdminApp.jsx') },
      shared: federatedDependencies,
    }),
  ],
  resolve: {
    alias: { '@shared': resolve(process.cwd(), 'packages/shared/src') },
  },
  server: { port: 5001, strictPort: true, fs: { allow: [process.cwd()] } },
  preview: { port: 5001, strictPort: true },
  build: {
    outDir: resolve(process.cwd(), 'dist/admin'),
    emptyOutDir: true,
    target: 'esnext',
  },
});
