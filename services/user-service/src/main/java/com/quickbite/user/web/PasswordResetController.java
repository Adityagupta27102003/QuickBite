package com.quickbite.user.web;

import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.util.Hashing;
import com.quickbite.shared.web.ApiException;
import com.quickbite.user.mail.Mailer;
import jakarta.validation.Valid;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Password reset by emailed link.
 *
 * - The response never says whether an email is registered (same message, and
 *   the email is sent without waiting on SMTP).
 * - Only a hash of the token is stored; the token exists only in the email.
 * - A link works once, for RESET_TTL_MINUTES, and asking again replaces it.
 * - Using it signs the account out everywhere a refresh token was issued.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class PasswordResetController {
  private static final Logger log = LoggerFactory.getLogger(PasswordResetController.class);

  public static final int RESET_TTL_MINUTES = 30;
  /** One email per address per minute, so the endpoint cannot flood an inbox. */
  public static final Duration REQUEST_COOLDOWN = Duration.ofSeconds(60);
  public static final String FORGOT_PASSWORD_MESSAGE =
      "If an account exists for that email, we have sent a link to reset its password.";

  private static final SecureRandom RANDOM = new SecureRandom();

  private final Db db;
  private final StringRedisTemplate redis;
  private final PasswordEncoder passwords;
  private final Mailer mailer;

  public PasswordResetController(Db db, StringRedisTemplate redis, PasswordEncoder passwords, Mailer mailer) {
    this.db = db;
    this.redis = redis;
    this.passwords = passwords;
    this.mailer = mailer;
  }

  @PostMapping("/forgot-password")
  public Map<String, Object> forgotPassword(@Valid @RequestBody Requests.ForgotPassword body) {
    String email = body.email();

    // Keyed on a hash so Redis never holds a list of addresses people typed.
    Boolean fresh = redis.opsForValue().setIfAbsent(
        "pwreset:cooldown:" + Hashing.sha256Hex(email.toLowerCase(Locale.ROOT)), "1", REQUEST_COOLDOWN);
    if (!Boolean.TRUE.equals(fresh)) return ApiResponse.success(null, FORGOT_PASSWORD_MESSAGE);

    var found = db.one("SELECT id, name, email FROM users WHERE email = ?", email);
    if (found.isEmpty()) return ApiResponse.success(null, FORGOT_PASSWORD_MESSAGE);
    Map<String, Object> user = found.get();
    String userId = (String) user.get("id");

    byte[] bytes = new byte[32];
    RANDOM.nextBytes(bytes);
    String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);

    // A new request replaces any link still outstanding, so only the latest works.
    db.update("DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL", userId);
    db.update("""
        INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
        VALUES (?, ?, NOW() + make_interval(mins => ?))""",
        userId, Hashing.sha256Hex(token), RESET_TTL_MINUTES);

    // In the fragment, not the query string: browsers never send a fragment to
    // any server, so the token cannot leak into access logs or a Referer header.
    String base = Env.get("APP_BASE_URL", "http://localhost:8081").replaceAll("/+$", "");
    String link = base + "/reset-password#token=" + token;

    // Not awaited: waiting on SMTP would make a registered address answer
    // measurably slower than an unknown one.
    mailer.send(resetEmail((String) user.get("email"), (String) user.get("name"), link))
        .exceptionally(err -> {
          log.error("password reset email failed: {}", err.getMessage());
          return null;
        });

    return ApiResponse.success(null, FORGOT_PASSWORD_MESSAGE);
  }

  @PostMapping("/reset-password")
  public Map<String, Object> resetPassword(@Valid @RequestBody Requests.ResetPassword body) {
    String passwordHash = passwords.encode(body.password());

    String userId = db.transaction(() -> {
      // The conditional UPDATE is the claim: of two submissions of the same
      // link racing each other, only one gets a row back.
      var claimed = db.one("""
          UPDATE password_reset_tokens SET used_at = NOW()
          WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
          RETURNING user_id""", Hashing.sha256Hex(body.token()));
      if (claimed.isEmpty()) {
        throw new ApiException(400, "This reset link is invalid or has expired. Request a new one.");
      }
      String id = (String) claimed.get().get("user_id");
      db.update("UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?", passwordHash, id);
      db.update("DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL", id);
      return id;
    });

    // Whoever knew the old password may still hold a session; revoking the
    // refresh token ends it when its current access token expires.
    try {
      redis.delete(AuthController.refreshKey(userId));
    } catch (RuntimeException e) {
      log.error("refresh revoke failed: {}", e.getMessage());
    }
    return ApiResponse.success(null, "Your password has been changed. Log in with the new one.");
  }

  static Mailer.Mail resetEmail(String to, String name, String link) {
    String text = "Hi " + name + ",\n\n"
        + "Someone asked to reset the password for your QuickBite account. If it was you, open this link within "
        + RESET_TTL_MINUTES + " minutes:\n\n"
        + link + "\n\n"
        + "If it was not you, ignore this email - your password has not changed.\n";
    String html = "<p>Hi " + escapeHtml(name) + ",</p>"
        + "<p>Someone asked to reset the password for your QuickBite account. If it was you, "
        + "<a href=\"" + escapeHtml(link) + "\">choose a new password</a> within " + RESET_TTL_MINUTES + " minutes.</p>"
        + "<p>If it was not you, ignore this email - your password has not changed.</p>";
    return new Mailer.Mail(to, "Reset your QuickBite password", text, html);
  }

  static String escapeHtml(String value) {
    StringBuilder out = new StringBuilder(value.length());
    for (char c : value.toCharArray()) {
      if ("&<>\"'".indexOf(c) >= 0) out.append("&#").append((int) c).append(';');
      else out.append(c);
    }
    return out.toString();
  }
}
