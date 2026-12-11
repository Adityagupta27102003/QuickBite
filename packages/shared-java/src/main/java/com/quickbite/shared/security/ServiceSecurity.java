package com.quickbite.shared.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.web.Hardening;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.session.DisableEncodeUrlFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

/**
 * The Spring Security setup every service shares: stateless JWT auth, no
 * sessions, no CSRF (there are no cookies to forge), permissive CORS like the
 * Express {@code cors()} middleware, and the same 401/403 bodies the Node
 * middleware sent. Each service only adds its own route rules.
 */
public final class ServiceSecurity {
  private ServiceSecurity() {}

  public static HttpSecurity configure(HttpSecurity http, JwtService jwt, ObjectMapper mapper) throws Exception {
    return configure(http, jwt, mapper, Hardening.DEFAULTS);
  }

  /**
   * Spring Security's own header writer is replaced by {@link Hardening}, which
   * sends exactly what helmet did; it sits first in the chain so 401s, 403s and
   * CORS preflights carry the headers too.
   */
  public static HttpSecurity configure(HttpSecurity http, JwtService jwt, ObjectMapper mapper, Hardening hardening)
      throws Exception {
    return http
        .headers(h -> h.disable())
        .addFilterBefore(hardening.filter(mapper), DisableEncodeUrlFilter.class)
        .csrf(AbstractHttpConfigurer::disable)
        .httpBasic(AbstractHttpConfigurer::disable)
        .formLogin(AbstractHttpConfigurer::disable)
        .logout(AbstractHttpConfigurer::disable)
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .cors(Customizer.withDefaults())
        .addFilterBefore(new JwtAuthFilter(jwt), UsernamePasswordAuthenticationFilter.class)
        .exceptionHandling(e -> e
            .authenticationEntryPoint(entryPoint(mapper))
            .accessDeniedHandler(accessDenied(mapper)));
  }

  /** 401 for a protected route reached without a valid token, worded as the Node middleware did. */
  public static AuthenticationEntryPoint entryPoint(ObjectMapper mapper) {
    return (request, response, ex) -> {
      boolean invalid = JwtAuthFilter.INVALID.equals(request.getAttribute(JwtAuthFilter.TOKEN_STATE));
      write(response, mapper, 401, invalid ? "Invalid or expired token" : "No token provided");
    };
  }

  /** 403 for a valid token whose role is not allowed on the route. */
  public static AccessDeniedHandler accessDenied(ObjectMapper mapper) {
    return (request, response, ex) -> write(response, mapper, 403, "Forbidden: insufficient permissions");
  }

  public static CorsConfigurationSource permissiveCors() {
    CorsConfiguration cors = new CorsConfiguration();
    cors.setAllowedOriginPatterns(List.of("*"));
    cors.setAllowedMethods(List.of("GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"));
    cors.setAllowedHeaders(List.of("*"));
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/**", cors);
    return source;
  }

  private static void write(HttpServletResponse response, ObjectMapper mapper, int status, String message)
      throws IOException {
    response.setStatus(status);
    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
    mapper.writeValue(response.getOutputStream(), ApiResponse.error(message));
  }
}
