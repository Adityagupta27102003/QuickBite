package com.quickbite.payment.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.payment.migrations.Migrations;
import com.quickbite.shared.db.AppliedMigrations;
import com.quickbite.shared.db.DatabaseUrl;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.kafka.EventPublisher;
import com.quickbite.shared.kafka.KafkaReadiness;
import com.quickbite.shared.kafka.KafkaSupport;
import com.quickbite.shared.model.UserRole;
import com.quickbite.shared.security.JwtService;
import com.quickbite.shared.security.ServiceSecurity;
import com.quickbite.shared.web.ApiExceptionHandler;
import com.quickbite.shared.web.NullCheckAdvice;
import com.quickbite.shared.web.Hardening;
import com.quickbite.shared.web.StrictJson;
import javax.sql.DataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.cors.CorsConfigurationSource;

@Configuration
@Import({ApiExceptionHandler.class, StrictJson.class, NullCheckAdvice.class})
public class PaymentConfig {
  @Bean
  public DataSource dataSource() {
    return DatabaseUrl.toDataSource(Env.require("DATABASE_URL"), "payment-db");
  }

  /** Without its table the service can do nothing useful, so a failure stops startup. */
  @Bean
  public AppliedMigrations appliedMigrations(DataSource dataSource) {
    return AppliedMigrations.run(dataSource, Migrations.ALL);
  }

  @Bean
  public Db db(JdbcTemplate jdbc, PlatformTransactionManager transactions, ObjectMapper mapper,
      AppliedMigrations migrated) {
    return new Db(jdbc, new TransactionTemplate(transactions), mapper);
  }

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
    return ServiceSecurity.configure(http, jwt, mapper, Hardening.DEFAULTS.withMaxJsonBytes(10 * 1024))
        .authorizeHttpRequests(auth -> auth
            .requestMatchers("/api/v1/payments/test-instruments").permitAll()
            .requestMatchers("/api/v1/payments/order/**").hasAuthority(UserRole.CUSTOMER.toString())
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
