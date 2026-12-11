package com.quickbite.order.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.order.migrations.Migrations;
import com.quickbite.shared.db.AppliedMigrations;
import com.quickbite.shared.db.DatabaseUrl;
import com.quickbite.shared.db.Db;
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
import com.quickbite.shared.web.StrictJson;
import javax.sql.DataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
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
public class OrderConfig {
  @Bean
  public DataSource dataSource() {
    return DatabaseUrl.toDataSource(Env.require("DATABASE_URL"), "order-db");
  }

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
  public ServiceHttp serviceHttp(ObjectMapper mapper) {
    return new ServiceHttp(mapper);
  }

  @Bean
  public CorsConfigurationSource corsConfigurationSource() {
    return ServiceSecurity.permissiveCors();
  }

  @Bean
  public SecurityFilterChain security(HttpSecurity http, JwtService jwt, ObjectMapper mapper) throws Exception {
    String customer = UserRole.CUSTOMER.toString();
    String driver = UserRole.DRIVER.toString();
    String owner = UserRole.RESTAURANT_OWNER.toString();
    return ServiceSecurity.configure(http, jwt, mapper)
        .authorizeHttpRequests(auth -> auth
            .requestMatchers(HttpMethod.POST, "/api/v1/orders").hasAuthority(customer)
            .requestMatchers(HttpMethod.GET, "/api/v1/orders/my").hasAuthority(customer)
            .requestMatchers(HttpMethod.GET, "/api/v1/orders/available").hasAuthority(driver)
            .requestMatchers(HttpMethod.GET, "/api/v1/orders/restaurant/*").hasAuthority(owner)
            .requestMatchers(HttpMethod.GET, "/api/v1/orders/*/driver").hasAuthority(customer)
            .requestMatchers(HttpMethod.GET, "/api/v1/orders/*").authenticated()
            .requestMatchers(HttpMethod.PATCH, "/api/v1/orders/*/status").authenticated()
            .requestMatchers(HttpMethod.POST, "/api/v1/reviews").hasAuthority(customer)
            .requestMatchers(HttpMethod.GET, "/api/v1/reviews/mine").hasAuthority(customer)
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
