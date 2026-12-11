package com.quickbite.user.web;

import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.model.UserRole;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.web.ApiException;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The signed-in user's own profile and saved addresses. */
@RestController
@RequestMapping("/api/v1/users/me")
public class UserController {
  private final Db db;

  public UserController(Db db) {
    this.db = db;
  }

  @GetMapping
  public Map<String, Object> profile(@AuthenticationPrincipal JwtPayload user) {
    return ApiResponse.success(db.one("SELECT id, name, email, phone, role, created_at FROM users WHERE id = ?",
            user.userId())
        .orElseThrow(() -> new ApiException(404, "User not found")));
  }

  @PatchMapping
  public Map<String, Object> updateProfile(@AuthenticationPrincipal JwtPayload user,
      @Valid @RequestBody Requests.UpdateProfile body) {
    // Customers are shown the phone of the driver carrying their order.
    if ("".equals(body.phone()) && user.hasRole(UserRole.DRIVER)) {
      throw new ApiException(400, "Drivers need a phone number so customers can reach them");
    }
    db.update("""
        UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone), updated_at = NOW()
        WHERE id = ?""", body.name(), body.phone(), user.userId());
    return ApiResponse.success(null, "Profile updated");
  }

  @GetMapping("/addresses")
  public Map<String, Object> addresses(@AuthenticationPrincipal JwtPayload user) {
    return ApiResponse.success(db.query(
        "SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC", user.userId()));
  }

  @PostMapping("/addresses")
  public ResponseEntity<Map<String, Object>> addAddress(@AuthenticationPrincipal JwtPayload user,
      @Valid @RequestBody Requests.Address body) {
    if (body.isDefault()) {
      db.update("UPDATE addresses SET is_default = false WHERE user_id = ?", user.userId());
    }
    Map<String, Object> row = db.one("""
        INSERT INTO addresses (user_id, label, street, city, state, pincode, lat, lng, is_default)
        VALUES (?,?,?,?,?,?,?,?,?) RETURNING id""",
        user.userId(), body.label(), body.street(), body.city(), body.state(), body.pincode(),
        body.lat(), body.lng(), body.isDefault()).orElseThrow();
    return ResponseEntity.status(201).body(ApiResponse.success(Map.of("id", row.get("id")), "Address added"));
  }

  @DeleteMapping("/addresses/{addressId}")
  public Map<String, Object> deleteAddress(@AuthenticationPrincipal JwtPayload user,
      @PathVariable String addressId) {
    // Scoping the DELETE by user_id means another user's id simply matches nothing.
    if (db.query("DELETE FROM addresses WHERE id = ? AND user_id = ? RETURNING id", addressId, user.userId())
        .isEmpty()) {
      throw new ApiException(404, "Address not found");
    }
    return ApiResponse.success(null, "Address removed");
  }

  @PatchMapping("/addresses/{addressId}/default")
  public Map<String, Object> setDefault(@AuthenticationPrincipal JwtPayload user, @PathVariable String addressId) {
    db.transaction(() -> {
      if (db.query("SELECT id FROM addresses WHERE id = ? AND user_id = ?", addressId, user.userId()).isEmpty()) {
        throw new ApiException(404, "Address not found");
      }
      // Exactly one default per user, so clearing and setting must be atomic.
      db.update("UPDATE addresses SET is_default = false WHERE user_id = ?", user.userId());
      db.update("UPDATE addresses SET is_default = true WHERE id = ?", addressId);
      return null;
    });
    return ApiResponse.success(null, "Default address updated");
  }
}
