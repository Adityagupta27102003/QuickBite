package com.quickbite.shared.env;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.function.Function;
import java.util.regex.Pattern;

/**
 * Startup-time secret validation.
 *
 * Every service verifies JWTs with the same secret, so a missing, weak or
 * still-default secret is not a config annoyance - it is an authentication
 * bypass waiting to happen. These checks run before Spring starts, so a
 * misconfigured deployment fails loudly at boot instead of silently accepting
 * forged tokens.
 */
public final class Secrets {
  /** Secrets shorter than this are brute-forceable; 32 bytes is the floor for HS256. */
  public static final int MIN_SECRET_LENGTH = 32;

  /** Values that ship in example files and tutorials: public knowledge, so no secret at all. */
  private static final List<Pattern> PLACEHOLDER_PATTERNS = List.of(
      Pattern.compile("change[-_ ]?(in[-_ ]?production|me)", Pattern.CASE_INSENSITIVE),
      Pattern.compile("your[-_ ]?(super[-_ ]?)?secret", Pattern.CASE_INSENSITIVE),
      Pattern.compile("^(secret|password|changeme|test|dev|example|placeholder|todo)$", Pattern.CASE_INSENSITIVE),
      Pattern.compile("^(my|the)[-_ ]?secret", Pattern.CASE_INSENSITIVE),
      Pattern.compile("xxx+", Pattern.CASE_INSENSITIVE));

  private Secrets() {}

  /** Reads a required secret and refuses anything guessable. */
  public static String require(String name) {
    return require(name, MIN_SECRET_LENGTH, Env::get);
  }

  static String require(String name, int minLength, Function<String, java.util.Optional<String>> lookup) {
    String value = lookup.apply(name).orElse(null);
    if (value == null) {
      throw new EnvException(name + " is not set. Generate one with `node scripts/generate-secrets.js`"
          + " and keep it out of version control.");
    }
    if (value.length() < minLength) {
      throw new EnvException(name + " is only " + value.length() + " characters; at least " + minLength
          + " are required. Generate one with `node scripts/generate-secrets.js`.");
    }
    for (Pattern pattern : PLACEHOLDER_PATTERNS) {
      if (pattern.matcher(value).find()) {
        throw new EnvException(name + " still looks like an example value (matched /" + pattern.pattern()
            + "/). Generate a real one with `node scripts/generate-secrets.js`.");
      }
    }
    if (value.chars().distinct().count() < 8) {
      throw new EnvException(name + " has too little variety to be random. Generate one with"
          + " `node scripts/generate-secrets.js`.");
    }
    return value;
  }

  /**
   * Validates every listed secret at once and reports all problems together, so
   * a misconfigured deployment does not have to be fixed one restart at a time.
   */
  public static void assertAll(String... names) {
    assertAll(Env::get, names);
  }

  static void assertAll(Function<String, java.util.Optional<String>> lookup, String... names) {
    List<String> problems = new ArrayList<>();
    for (String name : names) {
      try {
        require(name, MIN_SECRET_LENGTH, lookup);
      } catch (EnvException e) {
        problems.add("  - " + e.getMessage());
      }
    }
    if (!problems.isEmpty()) {
      throw new EnvException("Refusing to start - insecure configuration:\n" + String.join("\n", problems));
    }
  }

  /**
   * A short, non-reversible fingerprint of a secret, safe to log. Services must
   * share one JWT secret, and printing this at boot makes a mismatch obvious
   * (CI compares it across every container).
   */
  public static String fingerprint(String value) {
    try {
      byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest).substring(0, 8);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /**
   * The boot check every service runs first thing in main(): validates its
   * secrets and logs the JWT fingerprint. Exits the process on failure, like the
   * Node services did, rather than letting Spring start half-configured.
   */
  public static void checkAtBoot(String... names) {
    try {
      assertAll(names);
    } catch (EnvException e) {
      System.err.println(e.getMessage());
      System.exit(1);
    }
    System.out.println("JWT_SECRET fingerprint " + fingerprint(Env.get("JWT_SECRET").orElseThrow()));
  }
}
