package com.quickbite.shared.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Reads {@code Authorization: Bearer <jwt>} and, if the token verifies, puts the
 * caller in the security context with their role as an authority.
 *
 * It never rejects a request itself. A public route ignores the header
 * entirely - a stale token left in the browser must not lock anyone out of the
 * restaurant list - and a protected route is refused later by Spring Security's
 * entry point, which reads the attribute set here to say *why*: no token, or a
 * token that did not verify.
 */
public class JwtAuthFilter extends OncePerRequestFilter {
  public static final String TOKEN_STATE = JwtAuthFilter.class.getName() + ".state";
  public static final String MISSING = "missing";
  public static final String INVALID = "invalid";

  private final JwtService jwt;

  public JwtAuthFilter(JwtService jwt) {
    this.jwt = jwt;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    String header = request.getHeader("Authorization");
    if (header == null || !header.startsWith("Bearer ")) {
      request.setAttribute(TOKEN_STATE, MISSING);
    } else {
      // Mirrors `authHeader.split(' ')[1]`: the token is the second word.
      String[] parts = header.split(" ");
      String token = parts.length > 1 ? parts[1] : "";
      jwt.verify(token).ifPresentOrElse(
          payload -> {
            var auth = new UsernamePasswordAuthenticationToken(
                payload, token, List.of(new SimpleGrantedAuthority(String.valueOf(payload.role()))));
            SecurityContextHolder.getContext().setAuthentication(auth);
          },
          () -> request.setAttribute(TOKEN_STATE, INVALID));
    }
    chain.doFilter(request, response);
  }
}
