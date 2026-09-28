/**
 * Keeps retrying a startup connection until it succeeds.
 *
 * Services start at the same time as the brokers they depend on - Docker
 * Desktop restarts every container at once when the engine comes up, and
 * compose's `depends_on` is skipped entirely on that path. A connection that
 * gives up after a few attempts leaves a process that looks alive, answers
 * HTTP, and silently never produces or consumes an event again. Nothing
 * restarts it, because it never exits. Retrying for as long as it takes, with
 * the failures logged, turns that into a service that is late rather than
 * broken.
 */

export interface RetryOptions {
  /** Delay before the second attempt. Doubles each time up to maxDelayMs. */
  initialDelayMs?: number;
  maxDelayMs?: number;
  /** Injected by tests so they need not wait on real timers. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function retryForever<T>(
  label: string,
  task: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const sleep = options.sleep ?? defaultSleep;
  let delayMs = options.initialDelayMs ?? 1_000;

  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(
        `${label} failed (attempt ${attempt}): ${reason} - retrying in ${Math.round(delayMs / 1000)}s`
      );
      await sleep(delayMs);
      delayMs = Math.min(delayMs * 2, maxDelayMs);
    }
  }
}
