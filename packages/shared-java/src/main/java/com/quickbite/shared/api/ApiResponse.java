package com.quickbite.shared.api;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The envelope every endpoint answers with: {@code { success, data?, message?, error? }}.
 *
 * Built as an ordered map rather than a record so the JSON is byte-for-byte what
 * the frontend has always received: {@code data} is present (even as null) on a
 * success, and {@code message} only when there is one.
 */
public final class ApiResponse {
  private ApiResponse() {}

  public static Map<String, Object> success(Object data) {
    return success(data, null);
  }

  public static Map<String, Object> success(Object data, String message) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("success", true);
    body.put("data", data);
    if (message != null) body.put("message", message);
    return body;
  }

  public static Map<String, Object> error(String error) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("success", false);
    body.put("error", error);
    return body;
  }

  /** An error that still carries a payload, e.g. a declined payment with its attempt count. */
  public static Map<String, Object> error(String error, Object data) {
    Map<String, Object> body = error(error);
    if (data != null) body.put("data", data);
    return body;
  }

  /** The standard paginated list: {@code { data, total, page, limit, totalPages }}. */
  public static Map<String, Object> page(Object data, long total, int page, int limit) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("data", data);
    body.put("total", total);
    body.put("page", page);
    body.put("limit", limit);
    body.put("totalPages", (long) Math.ceil((double) total / limit));
    return body;
  }
}
