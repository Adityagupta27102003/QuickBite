import { defineConfig } from 'vitest/config';

/**
 * Two projects because the code under test needs two different environments:
 * the shared TypeScript package runs in plain node, the React frontend needs a
 * DOM. The backend services are Java and have their own suite (`mvn test`).
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'shared',
          environment: 'node',
          include: ['packages/*/test/**/*.test.ts'],
          testTimeout: 10_000,
        },
      },
      './frontend',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['packages/*/src/**/*.ts', 'frontend/src/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts', 'frontend/src/main.tsx'],
      /**
       * Thresholds are set per module rather than globally: most of the
       * frontend is pages the smoke test covers end-to-end, so a global
       * percentage would be a number to game rather than a signal.
       */
      thresholds: {
        'packages/shared/src/geo.ts': { lines: 95, functions: 100, branches: 90 },
        'frontend/src/store/cartStore.ts': { lines: 100, functions: 100, branches: 90 },
        'frontend/src/utils/geo.ts': { lines: 100, functions: 100, branches: 100 },
        'frontend/src/utils/tracking.ts': { lines: 100, functions: 100, branches: 95 },
      },
    },
  },
});
