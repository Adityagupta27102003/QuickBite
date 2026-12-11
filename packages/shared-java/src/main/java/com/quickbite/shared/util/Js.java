package com.quickbite.shared.util;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * The few JavaScript number behaviours whose exact output other components
 * read back - strings stored in Redis by the Node services, values the
 * frontend compares - kept identical so old and new data mix cleanly.
 */
public final class Js {
  private Js() {}

  /** {@code String(n)}: "19", not "19.0"; "0.0001", not "1.0E-4". */
  public static String numberToString(double n) {
    if (n == Math.rint(n) && Math.abs(n) < 1e15) return Long.toString((long) n);
    return BigDecimal.valueOf(n).stripTrailingZeros().toPlainString();
  }

  /** {@code Number(n.toFixed(digits))}. */
  public static double toFixed(double n, int digits) {
    return Double.parseDouble(toFixedString(n, digits));
  }

  /**
   * {@code n.toFixed(digits)}. JavaScript rounds the exact binary value, not
   * its shortest decimal form - 1.005 is really 1.00499... and becomes "1.00" -
   * so this rounds {@code new BigDecimal(n)}, never {@code BigDecimal.valueOf(n)}.
   */
  public static String toFixedString(double n, int digits) {
    return new BigDecimal(n).setScale(digits, RoundingMode.HALF_UP).toPlainString();
  }
}
