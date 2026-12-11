package com.quickbite.order.events;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.kafka.EventPublisher;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.shared.model.OrderStatus;
import com.quickbite.shared.model.PaymentStatus;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Component;

/**
 * Mirrors payment-service outcomes onto the order. payment-service owns the
 * payment; the order only carries the summary the kitchen, the driver and the
 * customer's order page need.
 *
 * Every update is conditional on the state it expects to move from, so a
 * redelivered or out-of-order event matches nothing instead of, say, turning a
 * refunded order back into a paid one.
 */
@Component
public class PaymentListener {
  private static final Logger log = LoggerFactory.getLogger(PaymentListener.class);

  private final Db db;
  private final EventPublisher events;
  private final ObjectMapper mapper;

  public PaymentListener(Db db, EventPublisher events, ObjectMapper mapper) {
    this.db = db;
    this.events = events;
    this.mapper = mapper;
  }

  @KafkaListener(topics = {KafkaTopics.PAYMENT_SUCCEEDED, KafkaTopics.PAYMENT_FAILED,
      KafkaTopics.PAYMENT_REFUNDED, KafkaTopics.PAYMENT_EXPIRED})
  public void onMessage(@Payload(required = false) String raw, @Header(KafkaHeaders.RECEIVED_TOPIC) String topic) {
    if (raw == null) return;
    // A throw would have the message redelivered forever, stalling everything behind it.
    try {
      handle(topic, raw);
    } catch (Exception e) {
      log.error("Failed to process {}: {}", topic, e.toString());
    }
  }

  public boolean handle(String topic, String raw) {
    String orderId = orderId(raw);
    if (orderId == null) return false;
    return switch (topic) {
      // A retry after a failure also lands on paid.
      case KafkaTopics.PAYMENT_SUCCEEDED -> setPaymentStatus(orderId, PaymentStatus.PAID,
          List.of(PaymentStatus.PENDING, PaymentStatus.FAILED));
      // Still retryable; a later success moves it to paid.
      case KafkaTopics.PAYMENT_FAILED -> setPaymentStatus(orderId, PaymentStatus.FAILED,
          List.of(PaymentStatus.PENDING));
      // Only money that was actually paid can come back.
      case KafkaTopics.PAYMENT_REFUNDED -> setPaymentStatus(orderId, PaymentStatus.REFUNDED,
          List.of(PaymentStatus.PAID));
      case KafkaTopics.PAYMENT_EXPIRED -> expire(orderId);
      default -> false;
    };
  }

  private String orderId(String raw) {
    try {
      JsonNode event = mapper.readTree(raw);
      JsonNode id = event == null ? null : event.get("orderId");
      return id != null && id.isTextual() && !id.asText().isEmpty() ? id.asText() : null;
    } catch (Exception e) {
      log.error("Discarding unparseable payment event");
      return null;
    }
  }

  private boolean setPaymentStatus(String orderId, PaymentStatus to, List<PaymentStatus> from) {
    return !db.query("""
        UPDATE orders SET payment_status = ?, updated_at = NOW()
         WHERE id = ? AND payment_status = ANY(?)
         RETURNING id""", to, orderId, from).isEmpty();
  }

  /**
   * The customer never paid, so cancel the order - but only while it is still
   * pending: if the restaurant somehow moved it on, cancelling underneath them
   * would be worse than a late payment. The customer's notification comes from
   * payment-service, which knows why.
   */
  private boolean expire(String orderId) {
    var cancelled = db.one("""
        UPDATE orders
           SET status = ?, payment_status = ?, updated_at = NOW()
         WHERE id = ? AND status = ? AND payment_status = ANY(?)
         RETURNING id, user_id, restaurant_id""",
        OrderStatus.CANCELLED, PaymentStatus.FAILED, orderId, OrderStatus.PENDING,
        List.of(PaymentStatus.PENDING, PaymentStatus.FAILED));
    if (cancelled.isEmpty()) return false;

    Map<String, Object> order = cancelled.get();
    Map<String, Object> event = new LinkedHashMap<>();
    event.put("orderId", order.get("id"));
    event.put("userId", order.get("user_id"));
    event.put("restaurantId", order.get("restaurant_id"));
    event.put("status", OrderStatus.CANCELLED);
    event.put("timestamp", Db.iso(Instant.now()));
    events.publish(KafkaTopics.ORDER_CANCELLED, event);
    return true;
  }
}
