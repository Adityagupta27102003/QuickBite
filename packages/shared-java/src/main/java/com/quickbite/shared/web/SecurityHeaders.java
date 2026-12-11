package com.quickbite.shared.web;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * helmet 7's default response headers, header for header. Free of servlet and
 * reactive types so both the services ({@link Hardening}) and the reactive
 * gateway can use it.
 */
public final class SecurityHeaders {
  private SecurityHeaders() {}

  /** @param resourcePolicy the Cross-Origin-Resource-Policy value */
  public static Map<String, String> helmet(String resourcePolicy) {
    Map<String, String> h = new LinkedHashMap<>();
    h.put("Content-Security-Policy", "default-src 'self';base-uri 'self';font-src 'self' https: data:;"
        + "form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self';"
        + "script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests");
    h.put("Cross-Origin-Opener-Policy", "same-origin");
    h.put("Cross-Origin-Resource-Policy", resourcePolicy);
    h.put("Origin-Agent-Cluster", "?1");
    h.put("Referrer-Policy", "no-referrer");
    h.put("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    h.put("X-Content-Type-Options", "nosniff");
    h.put("X-DNS-Prefetch-Control", "off");
    h.put("X-Download-Options", "noopen");
    h.put("X-Frame-Options", "SAMEORIGIN");
    h.put("X-Permitted-Cross-Domain-Policies", "none");
    h.put("X-XSS-Protection", "0");
    return h;
  }
}
