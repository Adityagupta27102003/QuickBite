package com.quickbite.gateway;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.env.Env;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.List;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * Rate limits for the API, with the standard RateLimit-* headers.
 *
 * Tracking has its own budget: a live map polls and a driver sharing GPS
 * pushes, and on the general budget a customer watching one delivery would
 * lock themselves out of the rest of the API within minutes. Uploads and the
 * socket are not limited at all.
 */
@Component
public class RateLimitFilter implements GlobalFilter, Ordered {
  private final RateLimiter general = new RateLimiter(15 * 60 * 1000, 1000, "Too many requests, please slow down");
  private final RateLimiter tracking = new RateLimiter(60 * 1000, 240, "Too many tracking requests");
  private final int trustedHops = trustedHops();
  private final ObjectMapper mapper;

  public RateLimitFilter(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  /**
   * Behind a reverse proxy every request arrives from the proxy, so the limiter
   * would count all visitors as one. TRUST_PROXY is the number of proxy hops in
   * front of the gateway (1 for the Caddy in docker-compose.prod.yml); unset
   * means none, so a directly-exposed gateway never trusts a forged
   * X-Forwarded-For.
   */
  private static int trustedHops() {
    try {
      double n = Double.parseDouble(Env.get("TRUST_PROXY", "0"));
      return n == Math.rint(n) && n > 0 ? (int) n : 0;
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  @Override
  public int getOrder() {
    return Ordered.HIGHEST_PRECEDENCE + 100;
  }

  @Override
  public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
    String path = exchange.getRequest().getPath().value();
    RateLimiter limiter = path.startsWith("/api/v1/tracking") ? tracking
        : path.startsWith("/api/v1/") ? general
        : null;
    if (limiter == null) return chain.filter(exchange);

    long now = System.currentTimeMillis();
    RateLimiter.Hit hit = limiter.hit(clientIp(exchange.getRequest()), now);
    ServerHttpResponse response = exchange.getResponse();
    HttpHeaders headers = response.getHeaders();
    headers.set("RateLimit-Policy", limiter.max() + ";w=" + limiter.windowMs() / 1000);
    headers.set("RateLimit-Limit", String.valueOf(limiter.max()));
    headers.set("RateLimit-Remaining", String.valueOf(Math.max(0, limiter.max() - hit.count())));
    headers.set("RateLimit-Reset", String.valueOf(Math.max(0, (long) Math.ceil((hit.resetAtMs() - now) / 1000.0))));

    if (hit.count() <= limiter.max()) return chain.filter(exchange);

    response.setStatusCode(HttpStatus.TOO_MANY_REQUESTS);
    headers.setContentType(MediaType.APPLICATION_JSON);
    byte[] body;
    try {
      body = mapper.writeValueAsBytes(ApiResponse.error(limiter.message()));
    } catch (Exception e) {
      body = new byte[0];
    }
    return response.writeWith(Mono.just(response.bufferFactory().wrap(body)));
  }

  /** The client address, honouring exactly {@code trustedHops} proxies as Express's "trust proxy" did. */
  String clientIp(ServerHttpRequest request) {
    InetSocketAddress remote = request.getRemoteAddress();
    String socketIp = remote == null || remote.getAddress() == null ? "unknown" : remote.getAddress().getHostAddress();
    if (trustedHops <= 0) return socketIp;
    // Nearest first: the socket peer, then X-Forwarded-For from right to left.
    List<String> chain = new ArrayList<>();
    chain.add(socketIp);
    String forwarded = request.getHeaders().getFirst("X-Forwarded-For");
    if (forwarded != null) {
      String[] parts = forwarded.split(",");
      for (int i = parts.length - 1; i >= 0; i--) {
        String part = parts[i].strip();
        if (!part.isEmpty()) chain.add(part);
      }
    }
    return chain.get(Math.min(trustedHops, chain.size() - 1));
  }
}
