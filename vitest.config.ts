import { defineConfig } from 'vitest/config';

/**
 * Two projects because the code under test needs two different environments:
 * services and the shared package run in plain node, the React frontend needs
 * a DOM. Keeping them in one root config means `npm test` covers everything.
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'backend',
          environment: 'node',
          include: ['packages/*/test/**/*.test.ts', 'services/*/test/**/*.test.ts'],
          setupFiles: ['./test/setup-backend.ts'],
          // Controllers are tested with their data layer mocked, so no test
          // needs a live database - but a stray unmocked call would otherwise
          // hang for the pg connection timeout instead of failing.
          testTimeout: 10_000,
        },
      },
      './frontend',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: [
        'packages/*/src/**/*.ts',
        'services/*/src/**/*.ts',
        'frontend/src/**/*.{ts,tsx}',
      ],
      exclude: [
        // Bootstrap and config wiring is exercised by starting the stack, not
        // by unit tests; counting it just dilutes the signal.
        '**/src/index.ts',
        '**/src/config/**',
        '**/*.d.ts',
        'frontend/src/main.tsx',
      ],
      /**
       * Thresholds are set per module rather than globally. Most of this
       * codebase is React pages and route wiring that the smoke test covers
       * end-to-end, so a global percentage would be a number to game rather
       * than a signal. These are the modules where a regression is expensive -
       * money, authorization, and the order lifecycle - and they are held at
       * the level the current suite actually reaches.
       */
      thresholds: {
        'packages/shared/src/env.ts': { lines: 100, functions: 100, branches: 95 },
        'services/order-service/src/utils/stateMachine.ts': {
          lines: 100,
          functions: 100,
          branches: 100,
        },
        'services/order-service/src/controllers/order.controller.ts': {
          lines: 80,
          functions: 80,
          branches: 75,
        },
        'services/order-service/src/controllers/review.controller.ts': {
          lines: 90,
          functions: 100,
          branches: 80,
        },
        'services/user-service/src/controllers/user.controller.ts': {
          lines: 90,
          functions: 100,
          branches: 80,
        },
        'frontend/src/store/cartStore.ts': { lines: 100, functions: 100, branches: 90 },
      },
    },
  },
});
