package com.quickbite.shared.util;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class HashingTest {
  @Test
  void hashesToKnownHex() {
    assertThat(Hashing.sha256Hex("abc"))
        .isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  }

  @Test
  void comparesTokens() {
    assertThat(Hashing.constantTimeEquals("token-a", "token-a")).isTrue();
    assertThat(Hashing.constantTimeEquals("token-a", "token-b")).isFalse();
    assertThat(Hashing.constantTimeEquals("short", "much-longer")).isFalse();
    assertThat(Hashing.constantTimeEquals(null, "x")).isFalse();
  }
}
