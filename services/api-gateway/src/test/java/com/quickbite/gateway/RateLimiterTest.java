package com.quickbite.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class RateLimiterTest {
  @Test
  void countsPerClientWithinAWindow() {
    RateLimiter limiter = new RateLimiter(60_000, 2, "slow down");
    assertThat(limiter.hit("a", 1_000).count()).isEqualTo(1);
    assertThat(limiter.hit("a", 2_000).count()).isEqualTo(2);
    RateLimiter.Hit third = limiter.hit("a", 3_000);
    assertThat(third.count()).isEqualTo(3).isGreaterThan(limiter.max());
    assertThat(third.resetAtMs()).isEqualTo(61_000);
    assertThat(limiter.hit("b", 3_000).count()).isEqualTo(1);
  }

  @Test
  void startsAFreshWindowOnceTheOldOneEnds() {
    RateLimiter limiter = new RateLimiter(60_000, 2, "slow down");
    limiter.hit("a", 0);
    limiter.hit("a", 1);
    RateLimiter.Hit next = limiter.hit("a", 60_000);
    assertThat(next.count()).isEqualTo(1);
    assertThat(next.resetAtMs()).isEqualTo(120_000);
  }
}
