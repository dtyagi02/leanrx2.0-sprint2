import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
import { resolve } from 'node:path';
import { federatedDependencies } from './vite.shared-federation.js';

// The host app is the "shell" - it owns the browser URL and lazily loads
// the admin and student apps as remote modules (Module Federation).
export default defineConfig({
  root: resolve(process.cwd(), 'apps/host'),
  cacheDir: resolve(process.cwd(), 'node_modules/.vite-host'),
  optimizeDeps: {
    entries: [
      resolve(process.cwd(), 'apps/host/index.html'),
      resolve(process.cwd(), 'apps/admin/src/AdminApp.jsx'),
      resolve(process.cwd(), 'apps/student/src/StudentApp.jsx'),
    ],
  },
  plugins: [
    react(),
    federation({
      remotes: {
        admin: 'http://localhost:5001/assets/remoteEntry.js',
        student: 'http://localhost:5002/assets/remoteEntry.js',
      },
      shared: federatedDependencies,
    }),
  ],
  resolve: {
    alias: { '@shared': resolve(process.cwd(), 'packages/shared/src') },
  },
  server: { port: 5000, strictPort: true, fs: { allow: [process.cwd()] } },
  preview: { port: 5000, strictPort: true },
  build: {
    outDir: resolve(process.cwd(), 'dist/host'),
    emptyOutDir: true,
    target: 'esnext',
  },
});
