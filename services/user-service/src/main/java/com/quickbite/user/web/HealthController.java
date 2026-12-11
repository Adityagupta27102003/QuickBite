package com.quickbite.user.web;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
  private final JdbcTemplate jdbc;
  private final StringRedisTemplate redis;

  public HealthController(JdbcTemplate jdbc, StringRedisTemplate redis) {
    this.jdbc = jdbc;
    this.redis = redis;
  }

  @GetMapping("/health")
  public ResponseEntity<Map<String, Object>> health() {
    Map<String, Object> body = new LinkedHashMap<>();
    try {
      jdbc.queryForObject("SELECT 1", Integer.class);
      redis.execute(c -> c.ping(), true);
      body.put("status", "ok");
      body.put("service", "user-service");
      return ResponseEntity.ok(body);
    } catch (RuntimeException e) {
      body.put("status", "error");
      body.put("error", String.valueOf(e.getMessage()));
      return ResponseEntity.status(503).body(body);
    }
  }
}
