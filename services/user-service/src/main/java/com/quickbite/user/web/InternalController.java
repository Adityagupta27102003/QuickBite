package com.quickbite.user.web;

import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.util.Hashing;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Messages;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Service-to-service routes, under /internal rather than /api/v1 so the gateway
 * - which only forwards /api/v1/* - never exposes them. The internal token is
 * the second lock, for anything that can reach this port directly.
 */
@RestController
@RequestMapping("/internal")
public class InternalController {
  public static final String INTERNAL_TOKEN_HEADER = "x-internal-token";

  private final Db db;
  private final String expected = Env.get("INTERNAL_API_TOKEN").orElse(null);

  public InternalController(Db db) {
    this.db = db;
  }

  /**
   * A user's name and phone, for another service to pass on. No authorization
   * beyond the internal token: whether a caller may see this person's contact
   * depends on an order, which only order-service knows about.
   */
  @GetMapping("/users/{id}/contact")
  public Map<String, Object> contact(@RequestHeader(value = INTERNAL_TOKEN_HEADER, required = false) String sent,
      @PathVariable String id) {
    // Both sides hashed first, so the comparison is constant-time whatever length was sent.
    if (expected == null || sent == null || !Hashing.constantTimeEquals(sent, expected)) {
      throw new ApiException(401, "Unauthorized");
    }
    if (!id.matches(Messages.UUID_REGEX)) throw new ApiException(400, "Invalid user id");

    Map<String, Object> user = db.one("SELECT name, phone FROM users WHERE id = ?", id)
        .orElseThrow(() -> new ApiException(404, "User not found"));
    Object phone = user.get("phone");
    Map<String, Object> contact = new LinkedHashMap<>();
    contact.put("name", user.get("name"));
    contact.put("phone", phone == null || "".equals(phone) ? null : phone);
    return ApiResponse.success(contact);
  }
}
