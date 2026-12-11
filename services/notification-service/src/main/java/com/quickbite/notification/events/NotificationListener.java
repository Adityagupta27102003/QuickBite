package com.quickbite.notification.events;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.notification.store.NotificationStore;
import com.quickbite.notification.ws.SocketHub;
import com.quickbite.shared.kafka.KafkaTopics;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Component;

/**
 * This service owns the only socket the frontend keeps open, so anything that
 * has to reach a signed-in user live comes through here - two topics, handled
 * differently on purpose:
 *
 * - notification.send is news: stored, counted as unread, replayable later.
 * - delivery.location is state: only the current value means anything, so it
 *   is relayed to the socket and never written down - storing a position every
 *   few seconds would bury real notifications and inflate the unread badge.
 */
@Component
public class NotificationListener {
  private static final Logger log = LoggerFactory.getLogger(NotificationListener.class);
  private static final TypeReference<LinkedHashMap<String, Object>> MAP = new TypeReference<>() {};

  private final NotificationStore store;
  private final SocketHub sockets;
  private final ObjectMapper mapper;

  public NotificationListener(NotificationStore store, SocketHub sockets, ObjectMapper mapper) {
    this.store = store;
    this.sockets = sockets;
    this.mapper = mapper;
  }

  @KafkaListener(topics = {KafkaTopics.NOTIFICATION_SEND, KafkaTopics.DELIVERY_LOCATION})
  public void onMessage(@Payload(required = false) String raw, @Header(KafkaHeaders.RECEIVED_TOPIC) String topic) {
    if (raw == null) return;
    try {
      if (KafkaTopics.DELIVERY_LOCATION.equals(topic)) {
        JsonNode event = mapper.readTree(raw);
        Map<String, Object> message = new LinkedHashMap<>();
        message.put("type", "delivery_location");
        message.put("orderId", event.get("orderId"));
        message.put("position", event.get("position"));
        message.put("etaMinutes", event.get("etaMinutes"));
        message.put("timestamp", event.get("timestamp"));
        sockets.broadcastToUser(event.path("userId").asText(null), message);
        return;
      }

      Map<String, Object> event = mapper.readValue(raw, MAP);
      Map<String, Object> notification = store.save(event);
      Object userId = event.get("userId");
      sockets.broadcastToUser(userId == null ? null : String.valueOf(userId), notification);
    } catch (Exception e) {
      log.error("Failed to process {} event: {}", topic, e.toString());
    }
  }
}
