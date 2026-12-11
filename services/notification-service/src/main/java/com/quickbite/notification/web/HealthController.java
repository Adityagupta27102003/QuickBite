package com.quickbite.notification.web;

import com.quickbite.shared.kafka.KafkaReadiness;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
  private final StringRedisTemplate redis;
  private final KafkaReadiness kafka;

  public HealthController(StringRedisTemplate redis, KafkaReadiness kafka) {
    this.redis = redis;
    this.kafka = kafka;
  }

  @GetMapping("/health")
  public ResponseEntity<Map<String, Object>> health() {
    Map<String, Object> body = new LinkedHashMap<>();
    try {
      redis.execute(c -> c.ping(), true);
      String problem = kafka.problem();
      if (problem != null) throw new IllegalStateException(problem);
      body.put("status", "ok");
      body.put("service", "notification-service");
      return ResponseEntity.ok(body);
    } catch (RuntimeException e) {
      body.put("status", "error");
      body.put("error", "Error: " + e.getMessage());
      return ResponseEntity.status(503).body(body);
    }
  }
}
