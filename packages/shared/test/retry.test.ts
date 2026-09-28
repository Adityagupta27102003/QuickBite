import { describe, it, expect, vi } from 'vitest';
import { retryForever } from '../src/retry';

describe('retryForever', () => {
  it('returns straight away when the first attempt works', async () => {
    const sleep = vi.fn(async () => undefined);
    await expect(retryForever('kafka', async () => 'ok', { sleep })).resolves.toBe('ok');
    expect(sleep).not.toHaveBeenCalled();
  });

  // The failure this exists for: the broker takes longer to come up than a
  // fixed retry budget, and the service used to give up for good.
  it('keeps going well past the point a fixed budget would have given up', async () => {
    let calls = 0;
    const task = vi.fn(async () => {
      calls++;
      if (calls < 12) throw new Error('ECONNREFUSED');
      return 'connected';
    });

    await expect(retryForever('kafka', task, { sleep: async () => undefined })).resolves.toBe('connected');
    expect(task).toHaveBeenCalledTimes(12);
  });

  it('backs off exponentially up to the cap', async () => {
    const delays: number[] = [];
    let calls = 0;

    await retryForever(
      'kafka',
      async () => {
        if (++calls < 6) throw new Error('down');
      },
      { initialDelayMs: 1000, maxDelayMs: 5000, sleep: async (ms) => void delays.push(ms) }
    );

    expect(delays).toEqual([1000, 2000, 4000, 5000, 5000]);
  });

  it('logs each failure with the label and the reason', async () => {
    let calls = 0;
    await retryForever(
      'Kafka producer',
      async () => {
        if (++calls < 2) throw new Error('connect ECONNREFUSED');
      },
      { sleep: async () => undefined }
    );

    expect(console.error).toHaveBeenCalledWith(
      expect.stringMatching(/Kafka producer failed \(attempt 1\): connect ECONNREFUSED/)
    );
  });
});
