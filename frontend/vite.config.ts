import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
  },
  // @quickbite/shared is a workspace symlink compiled to CommonJS (the backend
  // services need CJS). Vite doesn't auto-run its esbuild CJS->ESM interop on
  // symlinked workspace packages the way it does for regular node_modules deps,
  // so it must be listed explicitly to avoid "does not provide an export" errors.
  optimizeDeps: {
    include: ['@quickbite/shared'],
  },
  build: {
    // Same interop gap, but for the production build: Rollup's commonjs
    // plugin only transforms node_modules by default, and a symlinked
    // workspace package resolves outside that path.
    commonjsOptions: {
      include: [/packages\/shared/, /node_modules/],
    },
  },
});
