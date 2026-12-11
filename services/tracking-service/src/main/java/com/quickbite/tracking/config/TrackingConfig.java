package com.quickbite.tracking.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.http.ServiceHttp;
import com.quickbite.shared.kafka.EventPublisher;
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
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfigurationSource;

@Configuration
@Import({ApiExceptionHandler.class, StrictJson.class, NullCheckAdvice.class, Bodies.class})
public class TrackingConfig {
  @Bean
  public JwtService accessTokens() {
    return new JwtService(Env.require("JWT_SECRET"));
  }

  @Bean
  public ServiceHttp serviceHttp(ObjectMapper mapper) {
    return new ServiceHttp(mapper);
  }

  @Bean
  public CorsConfigurationSource corsConfigurationSource() {
    return ServiceSecurity.permissiveCors();
  }

  @Bean
  public SecurityFilterChain security(HttpSecurity http, JwtService jwt, ObjectMapper mapper) throws Exception {
    String driver = UserRole.DRIVER.toString();
    return ServiceSecurity.configure(http, jwt, mapper, Hardening.DEFAULTS.withMaxJsonBytes(4 * 1024))
        .authorizeHttpRequests(auth -> auth
            .requestMatchers(HttpMethod.GET, "/api/v1/tracking/capabilities").authenticated()
            // Readable by whoever order-service lets read the order.
            .requestMatchers(HttpMethod.GET, "/api/v1/tracking/orders/*").authenticated()
            .requestMatchers(HttpMethod.POST, "/api/v1/tracking/orders/*/position").hasAuthority(driver)
            .requestMatchers(HttpMethod.POST, "/api/v1/tracking/orders/*/simulate").hasAuthority(driver)
            .anyRequest().permitAll())
        .build();
  }

  // ─── Kafka ──────────────────────────────────────────────────────

  @Bean
  public KafkaAdmin.NewTopics topics() {
    return KafkaSupport.allTopics();
  }

  @Bean
  public EventPublisher eventPublisher(KafkaTemplate<String, String> template, ObjectMapper mapper) {
    return KafkaSupport.publisher(template, mapper);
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
