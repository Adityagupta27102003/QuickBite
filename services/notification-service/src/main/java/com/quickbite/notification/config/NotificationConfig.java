package com.quickbite.notification.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.notification.ws.SocketHub;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.kafka.KafkaReadiness;
import com.quickbite.shared.kafka.KafkaSupport;
import com.quickbite.shared.security.JwtService;
import com.quickbite.shared.security.ServiceSecurity;
import com.quickbite.shared.web.ApiExceptionHandler;
import com.quickbite.shared.web.NullCheckAdvice;
import com.quickbite.shared.web.StrictJson;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration
@EnableWebSocket
@Import({ApiExceptionHandler.class, StrictJson.class, NullCheckAdvice.class})
public class NotificationConfig implements WebSocketConfigurer {
  private final SocketHub hub;

  public NotificationConfig(SocketHub hub) {
    this.hub = hub;
  }

  @Bean
  public static JwtService accessTokens() {
    return new JwtService(Env.require("JWT_SECRET"));
  }

  /** The socket the frontend keeps open; the token is checked once it connects. */
  @Override
  public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
    registry.addHandler(hub, "/ws").setAllowedOriginPatterns("*");
  }

  @Bean
  public CorsConfigurationSource corsConfigurationSource() {
    return ServiceSecurity.permissiveCors();
  }

  @Bean
  public SecurityFilterChain security(HttpSecurity http, JwtService jwt, ObjectMapper mapper) throws Exception {
    return ServiceSecurity.configure(http, jwt, mapper)
        .authorizeHttpRequests(auth -> auth
            .requestMatchers("/api/v1/notifications/**", "/api/v1/notifications").authenticated()
            .anyRequest().permitAll())
        .build();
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
