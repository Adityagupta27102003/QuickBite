package com.quickbite.shared.web;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.api.ApiResponse;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * What {@code helmet()} and {@code express.json({ limit })} gave every Node
 * service: the standard security response headers, and a cap on JSON request
 * bodies so a client cannot make a service buffer megabytes of JSON.
 *
 * @param maxJsonBytes        largest accepted JSON body (express.json's default was 100kb)
 * @param resourcePolicy      Cross-Origin-Resource-Policy; restaurant-service serves
 *                            images to the frontend's origin, so it uses {@code cross-origin}
 */
public record Hardening(long maxJsonBytes, String resourcePolicy) {
  public static final Hardening DEFAULTS = new Hardening(100 * 1024, "same-origin");
  public static final String TOO_LARGE = "Request body too large";

  public Hardening withMaxJsonBytes(long bytes) {
    return new Hardening(bytes, resourcePolicy);
  }

  public Hardening withResourcePolicy(String policy) {
    return new Hardening(maxJsonBytes, policy);
  }

  /** helmet's defaults with this service's resource policy. */
  public Map<String, String> headers() {
    return SecurityHeaders.helmet(resourcePolicy);
  }

  public OncePerRequestFilter filter(ObjectMapper mapper) {
    Map<String, String> headers = headers();
    return new OncePerRequestFilter() {
      @Override
      protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
          throws ServletException, IOException {
        headers.forEach(response::setHeader);
        if (!isJson(request)) {
          chain.doFilter(request, response);
          return;
        }
        long declared = request.getContentLengthLong();
        if (declared > maxJsonBytes) {
          response.setStatus(413);
          response.setContentType(MediaType.APPLICATION_JSON_VALUE);
          mapper.writeValue(response.getOutputStream(), ApiResponse.error(TOO_LARGE));
          return;
        }
        // A chunked body declares no length, so it is counted as it is read.
        chain.doFilter(declared >= 0 ? request : new Capped(request, maxJsonBytes), response);
      }
    };
  }

  private static boolean isJson(HttpServletRequest request) {
    String type = request.getContentType();
    if (type == null) return false;
    String t = type.toLowerCase();
    return t.startsWith("application/json") || t.matches("^application/[^;]*\\+json.*");
  }

  private static final class Capped extends HttpServletRequestWrapper {
    private final long max;
    private ServletInputStream stream;

    Capped(HttpServletRequest request, long max) {
      super(request);
      this.max = max;
    }

    @Override
    public ServletInputStream getInputStream() throws IOException {
      if (stream == null) {
        ServletInputStream in = super.getInputStream();
        stream = new ServletInputStream() {
          long read = 0;

          private void count(long n) {
            if (n > 0 && (read += n) > max) throw new ApiException(413, TOO_LARGE);
          }

          @Override
          public int read() throws IOException {
            int b = in.read();
            if (b >= 0) count(1);
            return b;
          }

          @Override
          public int read(byte[] buf, int off, int len) throws IOException {
            int n = in.read(buf, off, len);
            count(n);
            return n;
          }

          @Override
          public boolean isFinished() {
            return in.isFinished();
          }

          @Override
          public boolean isReady() {
            return in.isReady();
          }

          @Override
          public void setReadListener(ReadListener listener) {
            in.setReadListener(listener);
          }
        };
      }
      return stream;
    }
  }
}
