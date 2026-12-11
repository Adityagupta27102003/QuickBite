package com.quickbite.payment.events;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.payment.Payments;
import com.quickbite.payment.gateway.SimulatedGateway;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.shared.model.PaymentRecordStatus;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Component;

/**
 * Kafka consumers for the order lifecycle. Every handler is idempotent: Kafka
 * delivers at least once, so each state change is a conditional UPDATE (or an
 * INSERT that ignores a conflict) that simply matches nothing the second time.
 */
@Component
public class OrderListener {
  private static final Logger log = LoggerFactory.getLogger(OrderListener.class);
  private static final Set<String> METHODS = Set.of("cod", "card", "upi");

  private final Db db;
  private final Payments payments;
  private final ObjectMapper mapper;

  public OrderListener(Db db, Payments payments, ObjectMapper mapper) {
    this.db = db;
    this.payments = payments;
    this.mapper = mapper;
  }

  @KafkaListener(topics = {KafkaTopics.ORDER_PLACED, KafkaTopics.ORDER_DELIVERED, KafkaTopics.ORDER_CANCELLED})
  public void onMessage(@Payload(required = false) String raw, @Header(KafkaHeaders.RECEIVED_TOPIC) String topic) {
    if (raw == null) return;
    // A throw would have the message redelivered forever, stalling the partition.
    try {
      JsonNode event = parse(raw);
      if (event == null) return;
      switch (topic) {
        case KafkaTopics.ORDER_PLACED -> orderPlaced(event);
        case KafkaTopics.ORDER_DELIVERED -> orderDelivered(event);
        case KafkaTopics.ORDER_CANCELLED -> orderCancelled(event);
        default -> { }
      }
    } catch (Exception e) {
      log.error("Failed to process {}: {}", topic, e.toString());
    }
  }

  private JsonNode parse(String raw) {
    try {
      return mapper.readTree(raw);
    } catch (Exception e) {
      log.error("Discarding unparseable event");
      return null;
    }
  }

  private static String text(JsonNode event, String field) {
    JsonNode v = event.get(field);
    return v != null && v.isTextual() && !v.asText().isEmpty() ? v.asText() : null;
  }

  /** order.placed -> open a payment record for the order. */
  public String orderPlaced(JsonNode event) {
    String orderId = text(event, "orderId");
    String userId = text(event, "userId");
    String restaurantId = text(event, "restaurantId");
    JsonNode total = event.get("totalAmount");
    if (orderId == null || userId == null || restaurantId == null || total == null || !total.isNumber()) {
      return "ignored";
    }
    if (total.asDouble() < 0) return "ignored";

    // Events from before payments existed carry no method; they were all cash.
    String given = text(event, "paymentMethod");
    String method = given != null && METHODS.contains(given) ? given : "cod";
    boolean isCash = "cod".equals(method);

    boolean created = !db.query("""
        INSERT INTO payments (order_id, user_id, restaurant_id, amount, method, status, expires_at)
        VALUES (?, ?, ?, ?, ?, ?,
                CASE WHEN ?::boolean THEN NULL ELSE NOW() + make_interval(mins => ?) END)
        ON CONFLICT (order_id) DO NOTHING
        RETURNING id""",
        orderId, userId, restaurantId, total.asDouble(), method,
        isCash ? PaymentRecordStatus.COD_PENDING : PaymentRecordStatus.AWAITING_PAYMENT,
        isCash, Payments.PAYMENT_WINDOW_MINUTES).isEmpty();
    return created ? "created" : "duplicate";
  }

  /** order.delivered -> cash on delivery has now been collected. */
  public String orderDelivered(JsonNode event) {
    String orderId = text(event, "orderId");
    if (orderId == null) return "ignored";
    Optional<Map<String, Object>> captured = db.one("""
        UPDATE payments
           SET status = ?, captured_at = NOW(), updated_at = NOW()
         WHERE order_id = ? AND status = ?
         RETURNING *""",
        PaymentRecordStatus.CAPTURED, orderId, PaymentRecordStatus.COD_PENDING);
    if (captured.isEmpty()) return "noop";
    // The customer already got a "delivered" notification; a second one about
    // their cash would just be noise.
    payments.announceCaptured(captured.get(), false);
    return "captured";
  }

  /** order.cancelled -> refund money that was taken, or close out a payment that never moved any. */
  public String orderCancelled(JsonNode event) {
    String orderId = text(event, "orderId");
    if (orderId == null) return "ignored";

    // Only an online payment that was actually captured has money to return.
    Optional<Map<String, Object>> captured = db.one(
        "SELECT * FROM payments WHERE order_id = ? AND status = ? AND method <> ?",
        orderId, PaymentRecordStatus.CAPTURED, "cod");
    if (captured.isPresent()) {
      Map<String, Object> payment = captured.get();
      String refundRef = SimulatedGateway.refund((String) payment.get("provider_ref"),
          ((Number) payment.get("amount")).doubleValue());
      // Conditional on still being captured, so a redelivered event cannot refund twice.
      Optional<Map<String, Object>> refunded = db.one("""
          UPDATE payments
             SET status = ?, refund_ref = ?, refunded_at = NOW(), updated_at = NOW()
           WHERE id = ? AND status = ?
           RETURNING *""",
          PaymentRecordStatus.REFUNDED, refundRef, payment.get("id"), PaymentRecordStatus.CAPTURED);
      if (refunded.isEmpty()) return "noop";
      payments.announceRefunded(refunded.get());
      return "refunded";
    }

    // Includes processing: if a charge is mid-flight, the pay handler sees the
    // row is no longer processing when it records the capture, and refunds.
    boolean closed = !db.query("""
        UPDATE payments
           SET status = ?, updated_at = NOW()
         WHERE order_id = ? AND status = ANY(?)
         RETURNING id""",
        PaymentRecordStatus.CANCELLED, orderId,
        List.of(PaymentRecordStatus.AWAITING_PAYMENT, PaymentRecordStatus.FAILED,
            PaymentRecordStatus.PROCESSING, PaymentRecordStatus.COD_PENDING)).isEmpty();
    return closed ? "cancelled" : "noop";
  }
}
