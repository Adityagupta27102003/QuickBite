package com.quickbite.shared.db;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/**
 * Turns the {@code postgresql://user:pass@host:port/db} URL that docker-compose
 * and .env already use into a pooled JDBC DataSource, so the Java services read
 * the same configuration the Node ones did.
 */
public final class DatabaseUrl {
  private DatabaseUrl() {}

  public static HikariDataSource toDataSource(String url, String poolName) {
    URI uri = URI.create(url.replaceFirst("^postgres(ql)?://", "http://"));
    String userInfo = uri.getRawUserInfo();
    String user = null;
    String password = null;
    if (userInfo != null) {
      int colon = userInfo.indexOf(':');
      user = decode(colon >= 0 ? userInfo.substring(0, colon) : userInfo);
      password = colon >= 0 ? decode(userInfo.substring(colon + 1)) : null;
    }
    int port = uri.getPort() == -1 ? 5432 : uri.getPort();

    HikariConfig config = new HikariConfig();
    config.setPoolName(poolName);
    // stringtype=unspecified sends string parameters untyped, the way
    // node-postgres does, so Postgres infers uuid/jsonb from the column and
    // the SQL carried over from the Node services needs no casts.
    config.setJdbcUrl("jdbc:postgresql://" + uri.getHost() + ":" + port + uri.getPath() + "?stringtype=unspecified");
    config.setUsername(user);
    config.setPassword(password);
    config.setMaximumPoolSize(20);
    config.setMinimumIdle(2);
    config.setIdleTimeout(30_000);
    config.setConnectionTimeout(5_000);
    // Fail at boot, like the Node services, rather than serve 500s later.
    config.setInitializationFailTimeout(30_000);
    return new HikariDataSource(config);
  }

  private static String decode(String value) {
    return URLDecoder.decode(value, StandardCharsets.UTF_8);
  }
}
