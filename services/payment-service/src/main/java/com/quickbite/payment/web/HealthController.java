package com.quickbite.payment.web;

import com.quickbite.shared.kafka.KafkaReadiness;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
  private final JdbcTemplate jdbc;
  private final KafkaReadiness kafka;

  public HealthController(JdbcTemplate jdbc, KafkaReadiness kafka) {
    this.jdbc = jdbc;
    this.kafka = kafka;
  }

  @GetMapping("/health")
  public ResponseEntity<Map<String, Object>> health() {
    Map<String, Object> body = new LinkedHashMap<>();
    try {
      jdbc.queryForObject("SELECT 1", Integer.class);
      String problem = kafka.problem();
      if (problem != null) throw new IllegalStateException(problem);
      body.put("status", "ok");
      body.put("service", "payment-service");
      return ResponseEntity.ok(body);
    } catch (RuntimeException e) {
      body.put("status", "error");
      body.put("error", "Error: " + e.getMessage());
      return ResponseEntity.status(503).body(body);
    }
  }
}
