package com.quickbite.user.web;

import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.security.JwtService;
import com.quickbite.shared.web.ApiException;
import jakarta.validation.Valid;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Registration, login, refresh and logout.
 *
 * Two JWTs per session: a short-lived access token every service verifies on
 * its own, and a refresh token that is also stored in Redis under
 * {@code refresh:<userId>}. Storing it is what makes logout real - delete the
 * key and the refresh token stops working - and every refresh rotates it, so a
 * stolen old one is useless.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
  static final Duration REFRESH_TTL = Duration.ofDays(30);

  private final Db db;
  private final StringRedisTemplate redis;
  private final PasswordEncoder passwords;
  private final JwtService accessTokens;
  private final JwtService refreshTokens;
  private final Duration accessLifetime =
      JwtService.parseLifetime(Env.get("JWT_EXPIRES_IN", "7d"), Duration.ofDays(7));
  private final Duration refreshLifetime =
      JwtService.parseLifetime(Env.get("JWT_REFRESH_EXPIRES_IN", "30d"), Duration.ofDays(30));

  public AuthController(Db db, StringRedisTemplate redis, PasswordEncoder passwords,
      @Qualifier("access") JwtService accessTokens, @Qualifier("refresh") JwtService refreshTokens) {
    this.db = db;
    this.redis = redis;
    this.passwords = passwords;
    this.accessTokens = accessTokens;
    this.refreshTokens = refreshTokens;
  }

  @PostMapping("/register")
  public ResponseEntity<Map<String, Object>> register(@Valid @RequestBody Requests.Register body) {
    if (!db.query("SELECT id FROM users WHERE email = ?", body.email()).isEmpty()) {
      throw new ApiException(409, "Email already registered");
    }

    String passwordHash = passwords.encode(body.password());
    String id = UUID.randomUUID().toString();
    db.update("INSERT INTO users (id, name, email, password_hash, phone, role) VALUES (?, ?, ?, ?, ?, ?)",
        id, body.name(), body.email(), passwordHash, body.phone(), body.role());

    Map<String, String> tokens = issueTokens(new JwtPayload(id, body.email(), body.role()));

    Map<String, Object> data = new LinkedHashMap<>(tokens);
    data.put("user", user(id, body.name(), body.email(), body.role()));
    return ResponseEntity.status(201).body(ApiResponse.success(data, "Registered successfully"));
  }

  @PostMapping("/login")
  public Map<String, Object> login(@Valid @RequestBody Requests.Login body) {
    Map<String, Object> user = db.one("SELECT id, name, email, password_hash, role FROM users WHERE email = ?",
            body.email())
        .orElseThrow(() -> new ApiException(401, "Invalid credentials"));

    if (!passwords.matches(body.password(), (String) user.get("password_hash"))) {
      throw new ApiException(401, "Invalid credentials");
    }

    String id = (String) user.get("id");
    String email = (String) user.get("email");
    String role = (String) user.get("role");
    Map<String, Object> data = new LinkedHashMap<>(issueTokens(new JwtPayload(id, email, role)));
    data.put("user", user(id, (String) user.get("name"), email, role));
    return ApiResponse.success(data, "Login successful");
  }

  @PostMapping("/refresh")
  public Map<String, Object> refresh(@RequestBody(required = false) Map<String, Object> body) {
    Object token = body == null ? null : body.get("token");
    if (!(token instanceof String raw) || raw.isEmpty()) throw new ApiException(400, "Refresh token required");

    JwtPayload payload = refreshTokens.verify(raw)
        .orElseThrow(() -> new ApiException(401, "Invalid or expired refresh token"));

    // The token must also be the one Redis holds: logout deletes it, and every
    // refresh replaces it, so an old or revoked token fails here.
    String stored = redis.opsForValue().get(refreshKey(payload.userId()));
    if (!raw.equals(stored)) throw new ApiException(401, "Invalid refresh token");

    return ApiResponse.success(issueTokens(payload));
  }

  @PostMapping("/logout")
  public Map<String, Object> logout(@AuthenticationPrincipal JwtPayload user) {
    redis.delete(refreshKey(user.userId()));
    return ApiResponse.success(null, "Logged out successfully");
  }

  private Map<String, String> issueTokens(JwtPayload payload) {
    String access = accessTokens.sign(payload, accessLifetime);
    String refresh = refreshTokens.sign(payload, refreshLifetime);
    redis.opsForValue().set(refreshKey(payload.userId()), refresh, REFRESH_TTL);
    Map<String, String> tokens = new LinkedHashMap<>();
    tokens.put("accessToken", access);
    tokens.put("refreshToken", refresh);
    return tokens;
  }

  static String refreshKey(String userId) {
    return "refresh:" + userId;
  }

  private static Map<String, Object> user(String id, String name, String email, String role) {
    Map<String, Object> user = new LinkedHashMap<>();
    user.put("id", id);
    user.put("name", name);
    user.put("email", email);
    user.put("role", role);
    return user;
  }
}
