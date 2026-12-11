package com.quickbite.shared.web;

/**
 * {@code ?page=&limit=} parsing, with the same defaults, bounds and messages
 * as the zod schema every list endpoint used:
 * {@code page: coerce int >= 1 (default 1), limit: coerce int 1..50 (default 20)}.
 */
public record Pagination(int page, int limit) {
  public static final int MAX_LIMIT = 50;
  private static final java.util.regex.Pattern JS_DECIMAL =
      java.util.regex.Pattern.compile("^[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?$|^[+-]?Infinity$");

  public int offset() {
    return (page - 1) * limit;
  }

  public static Pagination parse(String page, String limit) {
    return new Pagination(parseInt(page, 1, 1, null), parseInt(limit, 20, 1, MAX_LIMIT));
  }

  /** Mirrors {@code z.coerce.number().int().min(min).max(max).optional().default(fallback)}. */
  static int parseInt(String raw, int fallback, int min, Integer max) {
    if (raw == null) return fallback;
    double value;
    String trimmed = raw.trim();
    if (trimmed.isEmpty()) {
      value = 0; // Number("") is 0 in JavaScript
    } else {
      // Only what JavaScript Number() accepts: Double.parseDouble would also
      // take Java suffixes such as "1d" or "2f", which zod rejects as NaN.
      if (!JS_DECIMAL.matcher(trimmed).matches()) {
        throw new ApiException(400, "Expected number, received nan");
      }
      value = Double.parseDouble(trimmed);
    }
    if (value != Math.rint(value) || Double.isInfinite(value)) {
      throw new ApiException(400, "Expected integer, received float");
    }
    if (value < min) throw new ApiException(400, "Number must be greater than or equal to " + min);
    if (max != null && value > max) throw new ApiException(400, "Number must be less than or equal to " + max);
    return (int) value;
  }
}
