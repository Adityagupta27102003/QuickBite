package com.quickbite.shared.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.SecretKey;

/**
 * HS256 JSON Web Tokens with the same claims the Node services used
 * ({@code userId, email, role, iat, exp}), so a token minted before the switch
 * to Java still verifies after it.
 */
public class JwtService {
  private final SecretKey key;

  public JwtService(String secret) {
    // The secret's UTF-8 bytes are the HMAC key, as with jsonwebtoken in Node.
    this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
  }

  public String sign(JwtPayload payload, Duration lifetime) {
    Instant now = Instant.now();
    return Jwts.builder()
        .claim("userId", payload.userId())
        .claim("email", payload.email())
        .claim("role", payload.role())
        .issuedAt(Date.from(now))
        .expiration(Date.from(now.plus(lifetime)))
        .signWith(key, Jwts.SIG.HS256)
        .compact();
  }

  /** The payload of a token whose signature and expiry check out, or empty. */
  public Optional<JwtPayload> verify(String token) {
    if (token == null || token.isBlank()) return Optional.empty();
    try {
      Claims claims = Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload();
      String userId = claims.get("userId", String.class);
      if (userId == null) return Optional.empty();
      return Optional.of(new JwtPayload(userId, claims.get("email", String.class), claims.get("role", String.class)));
    } catch (JwtException | IllegalArgumentException e) {
      return Optional.empty();
    }
  }

  private static final Pattern SPAN = Pattern.compile("^\\s*(\\d+(?:\\.\\d+)?)\\s*(ms|s|m|h|d|w|y)?\\s*$");

  /**
   * Parses the lifetimes .env uses ("7d", "30d", "15m", "3600") the way the
   * Node `ms` package did. A bare number is seconds, matching jsonwebtoken's
   * numeric expiresIn.
   */
  public static Duration parseLifetime(String value, Duration fallback) {
    if (value == null) return fallback;
    Matcher m = SPAN.matcher(value.toLowerCase());
    if (!m.matches()) return fallback;
    double amount = Double.parseDouble(m.group(1));
    String unit = m.group(2) == null ? "s" : m.group(2);
    double seconds = switch (unit) {
      case "ms" -> amount / 1000;
      case "m" -> amount * 60;
      case "h" -> amount * 3600;
      case "d" -> amount * 86_400;
      case "w" -> amount * 604_800;
      case "y" -> amount * 31_557_600;
      default -> amount;
    };
    return Duration.ofMillis((long) (seconds * 1000));
  }
}
