package com.quickbite.user.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.db.AppliedMigrations;
import com.quickbite.shared.db.DatabaseUrl;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.security.JwtService;
import com.quickbite.shared.security.ServiceSecurity;
import com.quickbite.shared.web.ApiExceptionHandler;
import com.quickbite.shared.web.NullCheckAdvice;
import com.quickbite.shared.web.StrictJson;
import com.quickbite.user.migrations.Migrations;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.cors.CorsConfigurationSource;

@Configuration
@Import({ApiExceptionHandler.class, StrictJson.class, NullCheckAdvice.class})
public class UserConfig {
  @Bean
  public DataSource dataSource() {
    return DatabaseUrl.toDataSource(Env.require("DATABASE_URL"), "user-db");
  }

  /** Runs before the web server starts, so no request ever meets an old schema. */
  @Bean
  public AppliedMigrations appliedMigrations(DataSource dataSource) {
    return AppliedMigrations.run(dataSource, Migrations.ALL);
  }

  @Bean
  public Db db(JdbcTemplate jdbc, PlatformTransactionManager transactions, ObjectMapper mapper,
      AppliedMigrations migrated) {
    return new Db(jdbc, new TransactionTemplate(transactions), mapper);
  }

  /** Verifies access tokens - and, since this service mints them, signs them too. */
  @Bean
  @Qualifier("access")
  public JwtService accessTokens() {
    return new JwtService(Env.require("JWT_SECRET"));
  }

  /** A different secret, so a leaked access-token secret cannot mint refresh tokens. */
  @Bean
  @Qualifier("refresh")
  public JwtService refreshTokens() {
    return new JwtService(Env.require("JWT_REFRESH_SECRET"));
  }

  /** Cost 12, as before: deliberately slow, so a leaked hash is expensive to brute-force. */
  @Bean
  public PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder(12);
  }

  @Bean
  public CorsConfigurationSource corsConfigurationSource() {
    return ServiceSecurity.permissiveCors();
  }

  @Bean
  public SecurityFilterChain security(HttpSecurity http, @Qualifier("access") JwtService jwt, ObjectMapper mapper)
      throws Exception {
    return ServiceSecurity.configure(http, jwt, mapper)
        .authorizeHttpRequests(auth -> auth
            .requestMatchers(HttpMethod.POST, "/api/v1/auth/logout").authenticated()
            .requestMatchers("/api/v1/users/**").authenticated()
            // Public: register, login, refresh, forgot/reset password, health.
            // /internal is guarded by the internal token in its controller, and
            // the gateway never forwards it at all.
            .anyRequest().permitAll())
        .build();
  }
}
