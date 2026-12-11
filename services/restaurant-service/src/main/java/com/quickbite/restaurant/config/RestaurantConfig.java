package com.quickbite.restaurant.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.kafka.KafkaReadiness;
import com.quickbite.shared.kafka.KafkaSupport;
import com.quickbite.shared.model.UserRole;
import com.quickbite.shared.security.JwtService;
import com.quickbite.shared.security.ServiceSecurity;
import com.quickbite.shared.web.ApiExceptionHandler;
import com.quickbite.shared.web.NullCheckAdvice;
import com.quickbite.shared.web.Hardening;
import com.quickbite.shared.web.Bodies;
import com.quickbite.shared.web.StrictJson;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@Import({ApiExceptionHandler.class, StrictJson.class, NullCheckAdvice.class, Bodies.class})
public class RestaurantConfig implements WebMvcConfigurer {
  /** Where uploaded images are written and served from (a volume in Docker). */
  public static final Path UPLOADS_DIR =
      Path.of(Env.get("UPLOADS_DIR", "uploads")).toAbsolutePath().normalize();

  @Bean
  public JwtService accessTokens() {
    return new JwtService(Env.require("JWT_SECRET"));
  }

  @Bean
  public CorsConfigurationSource corsConfigurationSource() {
    return ServiceSecurity.permissiveCors();
  }

  @Bean
  public SecurityFilterChain security(HttpSecurity http, JwtService jwt, ObjectMapper mapper) throws Exception {
    String owner = UserRole.RESTAURANT_OWNER.toString();
    return ServiceSecurity.configure(http, jwt, mapper, Hardening.DEFAULTS.withResourcePolicy("cross-origin"))
        .authorizeHttpRequests(auth -> auth
            .requestMatchers(HttpMethod.GET, "/api/v1/restaurants/mine").hasAuthority(owner)
            .requestMatchers(HttpMethod.POST, "/api/v1/restaurants", "/api/v1/restaurants/*/image").hasAuthority(owner)
            .requestMatchers(HttpMethod.PATCH, "/api/v1/restaurants/*").hasAuthority(owner)
            .requestMatchers(HttpMethod.DELETE, "/api/v1/restaurants/*").hasAuthority(owner)
            .requestMatchers(HttpMethod.POST, "/api/v1/menus/*", "/api/v1/menus/*/*/image").hasAuthority(owner)
            .requestMatchers(HttpMethod.PATCH, "/api/v1/menus/*/*").hasAuthority(owner)
            .requestMatchers(HttpMethod.DELETE, "/api/v1/menus/*/*").hasAuthority(owner)
            .anyRequest().permitAll())
        .build();
  }

  @Override
  public void addResourceHandlers(ResourceHandlerRegistry registry) {
    try {
      Files.createDirectories(UPLOADS_DIR);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot create uploads directory " + UPLOADS_DIR, e);
    }
    registry.addResourceHandler("/uploads/**")
        .addResourceLocations(UPLOADS_DIR.toUri().toString())
        .setCachePeriod(0);
  }

  // ─── Kafka ──────────────────────────────────────────────────────

  @Bean
  public KafkaAdmin.NewTopics topics() {
    return KafkaSupport.allTopics();
  }

  @Bean
  public KafkaReadiness kafkaReadiness(KafkaAdmin admin) {
    return new KafkaReadiness(admin, true);
  }

  @Bean
  public ConcurrentKafkaListenerContainerFactory<String, String> kafkaListenerContainerFactory(
      ConsumerFactory<String, String> consumerFactory, KafkaReadiness readiness) {
    return KafkaSupport.listenerFactory(consumerFactory, readiness);
  }
}
