package com.quickbite.shared.env;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

/** Startup refuses guessable secrets, so a copied .env.example never reaches production. */
class SecretsTest {
  static final String GOOD = "f3a9c1e07b5d28c4a6e9b0d17f2c3e8a5b6d9c0e1f2a3b4c";

  static Function<String, Optional<String>> env(Map<String, String> values) {
    return name -> Optional.ofNullable(values.get(name));
  }

  @Test
  void acceptsARandomSecret() {
    assertThat(Secrets.require("JWT_SECRET", 32, env(Map.of("JWT_SECRET", GOOD)))).isEqualTo(GOOD);
  }

  @Test
  void rejectsMissingShortPlaceholderAndRepetitiveValues() {
    assertThatThrownBy(() -> Secrets.require("JWT_SECRET", 32, env(Map.of())))
        .isInstanceOf(EnvException.class).hasMessageContaining("is not set");
    assertThatThrownBy(() -> Secrets.require("JWT_SECRET", 32, env(Map.of("JWT_SECRET", "abc123"))))
        .hasMessageContaining("only 6 characters");
    assertThatThrownBy(() -> Secrets.require("JWT_SECRET", 32,
        env(Map.of("JWT_SECRET", "change-me-to-a-long-random-string-please"))))
        .hasMessageContaining("example value");
    assertThatThrownBy(() -> Secrets.require("JWT_SECRET", 32, env(Map.of("JWT_SECRET", "ab".repeat(20)))))
        .hasMessageContaining("too little variety");
  }

  @Test
  void reportsEveryProblemAtOnce() {
    assertThatThrownBy(() -> Secrets.assertAll(env(Map.of()), "JWT_SECRET", "INTERNAL_API_TOKEN"))
        .hasMessageContaining("JWT_SECRET is not set")
        .hasMessageContaining("INTERNAL_API_TOKEN is not set");
  }

  @Test
  void fingerprintIsShortAndStable() {
    assertThat(Secrets.fingerprint(GOOD)).hasSize(8).isEqualTo(Secrets.fingerprint(GOOD));
    assertThat(Secrets.fingerprint(GOOD)).isNotEqualTo(Secrets.fingerprint(GOOD + "x"));
  }
}
