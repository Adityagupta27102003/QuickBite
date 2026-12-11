package com.quickbite.shared.security;

import com.quickbite.shared.model.UserRole;

/**
 * What every access token carries. Minted by user-service, verified by every
 * other service with the shared JWT_SECRET, never looked up in a database.
 */
public record JwtPayload(String userId, String email, String role) {
  public boolean hasRole(UserRole expected) {
    return expected.value().equals(role);
  }
}
