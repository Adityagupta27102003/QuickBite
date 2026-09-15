import { beforeEach, afterAll, vi } from 'vitest';

/**
 * Controllers log to console.error on the error paths that several tests drive
 * on purpose (rollbacks, unreachable Kafka, rejected input). Those logs are
 * correct behaviour but they bury the actual test results, so they are captured
 * rather than printed.
 *
 * Captured, not discarded: a test that wants to assert on a log can read
 * `console.error.mock.calls`, and anything genuinely unexpected is still
 * reachable when a test fails.
 */
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterAll(() => {
  vi.restoreAllMocks();
});
