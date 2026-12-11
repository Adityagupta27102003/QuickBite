package com.quickbite.shared.env;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

/**
 * Configuration lookup: real environment variables first, then .env files.
 *
 * Inside Docker, compose sets every variable and no .env file is present. When a
 * service is run straight from the IDE or {@code mvn spring-boot:run}, the
 * service's own .env is read first (its localhost URLs win), then the repo-root
 * .env supplies the secrets every service shares - the same order the Node
 * services used with dotenv. A value already set is never overwritten.
 */
public final class Env {
  private static final Map<String, String> FILE_VALUES = loadDotEnvFiles();

  private Env() {}

  public static Optional<String> get(String name) {
    String value = System.getenv(name);
    if (value == null) value = FILE_VALUES.get(name);
    if (value == null) return Optional.empty();
    value = value.trim();
    return value.isEmpty() ? Optional.empty() : Optional.of(value);
  }

  public static String get(String name, String fallback) {
    return get(name).orElse(fallback);
  }

  /** A positive number, or the fallback when unset or not a positive finite number. */
  public static double positiveNumber(String name, double fallback) {
    Optional<String> raw = get(name);
    if (raw.isEmpty()) return fallback;
    try {
      double parsed = Double.parseDouble(raw.get());
      return Double.isFinite(parsed) && parsed > 0 ? parsed : fallback;
    } catch (NumberFormatException e) {
      return fallback;
    }
  }

  /** Reads a required non-secret variable (a URL, a host, a port). */
  public static String require(String name) {
    return get(name).orElseThrow(() ->
        new EnvException(name + " is not set. Copy .env.example to .env and fill it in."));
  }

  /**
   * Makes .env values visible to Spring's {@code ${...}} placeholders, which only
   * read real environment variables and system properties. Real environment
   * variables still win; this only fills gaps when running outside Docker.
   */
  public static void exportToSystemProperties() {
    FILE_VALUES.forEach((key, value) -> {
      if (System.getenv(key) == null && System.getProperty(key) == null) System.setProperty(key, value);
    });
  }

  public static boolean isProduction() {
    return "production".equalsIgnoreCase(get("APP_ENV", get("NODE_ENV", "")));
  }

  private static Map<String, String> loadDotEnvFiles() {
    Map<String, String> values = new HashMap<>();
    Path cwd = Path.of("").toAbsolutePath();
    readInto(cwd.resolve(".env"), values);
    // Walk up to the repo root (the directory holding docker-compose.yml).
    for (Path dir = cwd; dir != null; dir = dir.getParent()) {
      if (Files.exists(dir.resolve("docker-compose.yml"))) {
        readInto(dir.resolve(".env"), values);
        break;
      }
    }
    return values;
  }

  private static void readInto(Path file, Map<String, String> values) {
    if (!Files.isRegularFile(file)) return;
    try {
      for (String line : Files.readAllLines(file)) {
        String trimmed = line.trim();
        if (trimmed.isEmpty() || trimmed.startsWith("#")) continue;
        if (trimmed.startsWith("export ")) trimmed = trimmed.substring(7).trim();
        int eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        String key = trimmed.substring(0, eq).trim();
        String value = trimmed.substring(eq + 1).trim();
        if (value.length() >= 2
            && ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'")))) {
          value = value.substring(1, value.length() - 1);
        } else {
          int comment = value.indexOf(" #");
          if (comment >= 0) value = value.substring(0, comment).trim();
        }
        values.putIfAbsent(key, value);
      }
    } catch (IOException ignored) {
      // An unreadable .env is the same as no .env: required values are still checked.
    }
  }
}
