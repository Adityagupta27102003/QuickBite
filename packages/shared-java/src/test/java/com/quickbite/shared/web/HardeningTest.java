package com.quickbite.shared.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class HardeningTest {
  static final ObjectMapper JSON = new ObjectMapper();

  static MockHttpServletRequest json(int bytes) {
    MockHttpServletRequest request = new MockHttpServletRequest("POST", "/x");
    request.setContentType("application/json");
    request.setContent(new byte[bytes]);
    return request;
  }

  @Test
  void sendsHelmetHeaders() throws Exception {
    MockHttpServletResponse response = new MockHttpServletResponse();
    Hardening.DEFAULTS.withResourcePolicy("cross-origin")
        .filter(JSON).doFilter(new MockHttpServletRequest("GET", "/x"), response, (q, r) -> {});
    assertThat(response.getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
    assertThat(response.getHeader("X-Frame-Options")).isEqualTo("SAMEORIGIN");
    assertThat(response.getHeader("Cross-Origin-Resource-Policy")).isEqualTo("cross-origin");
    assertThat(response.getHeader("Content-Security-Policy")).startsWith("default-src 'self'");
  }

  @Test
  void refusesAJsonBodyOverTheLimit() throws Exception {
    MockHttpServletResponse response = new MockHttpServletResponse();
    FilterChain chain = (q, r) -> { throw new AssertionError("should not reach the handler"); };
    new Hardening(10, "same-origin").filter(JSON).doFilter(json(11), response, chain);
    assertThat(response.getStatus()).isEqualTo(413);
    assertThat(response.getContentAsString()).isEqualTo("{\"success\":false,\"error\":\"Request body too large\"}");
  }

  @Test
  void letsABodyAtTheLimitThrough() throws Exception {
    AtomicReference<Boolean> reached = new AtomicReference<>(false);
    new Hardening(10, "same-origin").filter(JSON).doFilter(json(10), new MockHttpServletResponse(),
        (q, r) -> reached.set(true));
    assertThat(reached.get()).isTrue();
  }

  @Test
  void ignoresNonJsonBodiesSuchAsUploads() throws Exception {
    MockHttpServletRequest upload = new MockHttpServletRequest("POST", "/x");
    upload.setContentType("multipart/form-data; boundary=x");
    upload.setContent(new byte[100]);
    AtomicReference<Boolean> reached = new AtomicReference<>(false);
    new Hardening(10, "same-origin").filter(JSON).doFilter(upload, new MockHttpServletResponse(),
        (q, r) -> reached.set(true));
    assertThat(reached.get()).isTrue();
  }

  @Test
  void countsAChunkedBodyAsItIsRead() throws Exception {
    MockHttpServletRequest chunked = new MockHttpServletRequest("POST", "/x") {
      @Override
      public long getContentLengthLong() {
        return -1;
      }
    };
    chunked.setContentType("application/json");
    chunked.setContent(new byte[11]);
    assertThatThrownBy(() -> new Hardening(10, "same-origin").filter(JSON).doFilter(chunked,
        new MockHttpServletResponse(), (q, r) -> q.getInputStream().readAllBytes()))
        .isInstanceOf(ApiException.class).hasMessage("Request body too large");
  }
}
