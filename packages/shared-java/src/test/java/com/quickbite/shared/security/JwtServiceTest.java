package com.quickbite.shared.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import org.junit.jupiter.api.Test;

class JwtServiceTest {
  static final String SECRET = "f3a9c1e07b5d28c4a6e9b0d17f2c3e8a5b6d9c0e1f2a3b4c";

  @Test
  void roundTripsAPayload() {
    JwtService jwt = new JwtService(SECRET);
    JwtPayload payload = new JwtPayload("u1", "a@b.co", "customer");
    assertThat(jwt.verify(jwt.sign(payload, Duration.ofMinutes(5)))).contains(payload);
  }

  @Test
  void rejectsForeignExpiredAndGarbageTokens() {
    JwtService jwt = new JwtService(SECRET);
    JwtService other = new JwtService(SECRET.replace('f', 'e'));
    JwtPayload payload = new JwtPayload("u1", "a@b.co", "customer");
    assertThat(jwt.verify(other.sign(payload, Duration.ofMinutes(5)))).isEmpty();
    assertThat(jwt.verify(jwt.sign(payload, Duration.ofSeconds(-10)))).isEmpty();
    assertThat(jwt.verify("not.a.token")).isEmpty();
  }

  @Test
  void parsesLifetimesLikeTheMsPackage() {
    Duration fallback = Duration.ofHours(1);
    assertThat(JwtService.parseLifetime("7d", fallback)).isEqualTo(Duration.ofDays(7));
    assertThat(JwtService.parseLifetime("15m", fallback)).isEqualTo(Duration.ofMinutes(15));
    assertThat(JwtService.parseLifetime("3600", fallback)).isEqualTo(Duration.ofHours(1));
    assertThat(JwtService.parseLifetime("soon", fallback)).isSameAs(fallback);
    assertThat(JwtService.parseLifetime(null, fallback)).isSameAs(fallback);
  }
}
