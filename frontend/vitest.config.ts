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
    },
  })
);
