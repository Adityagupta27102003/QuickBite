package com.quickbite.restaurant.web;

import com.quickbite.restaurant.store.Collections;
import com.quickbite.shared.kafka.KafkaReadiness;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
  private final Collections collections;
  private final StringRedisTemplate redis;
  private final KafkaReadiness kafka;

  public HealthController(Collections collections, StringRedisTemplate redis, KafkaReadiness kafka) {
    this.collections = collections;
    this.redis = redis;
    this.kafka = kafka;
  }

  @GetMapping("/health")
  public ResponseEntity<Map<String, Object>> health() {
    Map<String, Object> body = new LinkedHashMap<>();
    try {
      redis.execute(c -> c.ping(), true);
      try {
        collections.ping();
      } catch (RuntimeException e) {
        throw new IllegalStateException("MongoDB not connected");
      }
      String kafkaProblem = kafka.problem();
      if (kafkaProblem != null) throw new IllegalStateException(kafkaProblem);
      body.put("status", "ok");
      body.put("service", "restaurant-service");
      return ResponseEntity.ok(body);
    } catch (RuntimeException e) {
      body.put("status", "error");
      body.put("error", "Error: " + e.getMessage());
      return ResponseEntity.status(503).body(body);
    }
  }
}
