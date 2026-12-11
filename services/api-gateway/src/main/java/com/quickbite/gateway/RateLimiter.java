package com.quickbite.gateway;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * A fixed-window counter per client, in memory - what express-rate-limit's
 * MemoryStore did. Each client's window starts at its first request; once it
 * ends, the count starts again.
 */
public class RateLimiter {
  /** The outcome of one request: its hit number in the window and when that window ends. */
  public record Hit(int count, long resetAtMs) {}

  private record Window(int count, long resetAtMs) {}

  private final long windowMs;
  private final int max;
  private final String message;
  private final Map<String, Window> clients = new ConcurrentHashMap<>();
  private volatile long lastSweepMs = 0;

  public RateLimiter(long windowMs, int max, String message) {
    this.windowMs = windowMs;
    this.max = max;
    this.message = message;
  }

  public Hit hit(String client, long nowMs) {
    sweep(nowMs);
    Window w = clients.compute(client, (k, current) ->
        current == null || current.resetAtMs() <= nowMs
            ? new Window(1, nowMs + windowMs)
            : new Window(current.count() + 1, current.resetAtMs()));
    return new Hit(w.count(), w.resetAtMs());
  }

  /** Drops finished windows now and then, so the map cannot grow without bound. */
  private void sweep(long nowMs) {
    if (nowMs - lastSweepMs < windowMs) return;
    lastSweepMs = nowMs;
    clients.entrySet().removeIf(e -> e.getValue().resetAtMs() <= nowMs);
  }

  public int max() {
    return max;
  }

  public long windowMs() {
    return windowMs;
  }

  public String message() {
    return message;
  }
}
