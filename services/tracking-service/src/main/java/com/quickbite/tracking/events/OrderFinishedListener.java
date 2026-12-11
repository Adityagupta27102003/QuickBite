package com.quickbite.tracking.events;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.tracking.store.PositionStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Component;

/**
 * A delivery that has ended stops being tracked - promptly, so a simulated
 * courier stops the instant the real driver marks the order delivered.
 * Idempotent: deleting keys that are already gone is a no-op.
 */
@Component
public class OrderFinishedListener {
  private static final Logger log = LoggerFactory.getLogger(OrderFinishedListener.class);

  private final PositionStore store;
  private final ObjectMapper mapper;

  public OrderFinishedListener(PositionStore store, ObjectMapper mapper) {
    this.store = store;
    this.mapper = mapper;
  }

  @KafkaListener(topics = {KafkaTopics.ORDER_DELIVERED, KafkaTopics.ORDER_CANCELLED})
  public void onMessage(@Payload(required = false) String raw, @Header(KafkaHeaders.RECEIVED_TOPIC) String topic) {
    if (raw == null) return;
    try {
      JsonNode orderId = mapper.readTree(raw).path("orderId");
      if (orderId.isTextual() && !orderId.asText().isEmpty()) store.clearTracking(orderId.asText());
    } catch (Exception e) {
      log.error("Failed to process {}: {}", topic, e.toString());
    }
  }
}
