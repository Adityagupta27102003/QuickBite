package com.quickbite.gateway;

import com.quickbite.shared.web.SecurityHeaders;
import java.util.Map;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;

/**
 * helmet() for the gateway's own responses (health, 404, 429, 502).
 *
 * Headers are only filled in where missing at commit time, so a proxied
 * response keeps what its service chose - restaurant-service's images say
 * Cross-Origin-Resource-Policy: cross-origin and must reach the browser that
 * way. WebSocket upgrades are left alone: their headers are read-only once the
 * handshake is handed to the proxied socket.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SecurityHeadersFilter implements WebFilter {
  private static final Map<String, String> HEADERS = SecurityHeaders.helmet("same-origin");

  @Override
  public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
    if ("websocket".equalsIgnoreCase(exchange.getRequest().getHeaders().getUpgrade())) {
      return chain.filter(exchange);
    }
    exchange.getResponse().beforeCommit(() -> {
      HttpHeaders headers = exchange.getResponse().getHeaders();
      HEADERS.forEach((name, value) -> {
        if (!headers.containsKey(name)) headers.set(name, value);
      });
      return Mono.empty();
    });
    return chain.filter(exchange);
  }
}
