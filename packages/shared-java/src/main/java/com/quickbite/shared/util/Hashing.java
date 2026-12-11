package com.quickbite.shared.util;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** SHA-256 helpers for tokens that must be stored or compared without leaking anything. */
public final class Hashing {
  private Hashing() {}

  public static byte[] sha256(String value) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  public static String sha256Hex(String value) {
    return HexFormat.of().formatHex(sha256(value));
  }

  /**
   * Constant-time comparison. Both sides are hashed first so the time taken
   * does not depend on how long the attacker's guess was either.
   */
  public static boolean constantTimeEquals(String sent, String expected) {
    if (sent == null || expected == null) return false;
    return MessageDigest.isEqual(sha256(sent), sha256(expected));
  }
}
