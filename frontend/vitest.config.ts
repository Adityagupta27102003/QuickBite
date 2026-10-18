import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

/**
 * Extends the app's own vite config so tests resolve @quickbite/shared through
 * the same CommonJS interop the app build uses - otherwise importing the shared
 * enums from a test fails where it works at runtime.
 */
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      name: 'frontend',
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./test/setup.ts'],
      include: ['test/**/*.test.{ts,tsx}'],
      // frontend/.env is gitignored, so on CI or a fresh clone these are
      // undefined and api/client.ts throws at import. Tests must not depend on
      // a developer's local env file.
      env: {
        VITE_API_BASE_URL: 'http://localhost:3000/api/v1',
        VITE_WS_URL: 'ws://localhost:3000/ws',
      },
    },
  })
);
