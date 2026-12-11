package com.quickbite.payment;

import com.quickbite.shared.db.Db;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.kafka.EventPublisher;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.shared.util.Js;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Component;

/** The payment record's public shape, and the events and notifications each outcome sends. */
@Component
public class Payments {
  /** How long a card/UPI order can wait for payment before it is cancelled. */
  public static final int PAYMENT_WINDOW_MINUTES = windowMinutes();

  /** Failed attempts allowed before the payment stops accepting retries. */
  public static final int MAX_ATTEMPTS = 5;

  /**
   * A charge left in processing this long means the process died mid-payment.
   * The simulated charge is synchronous and in-process, so nothing was captured.
   */
  public static final int PROCESSING_TIMEOUT_SECONDS = 120;

  private final EventPublisher events;

  public Payments(EventPublisher events) {
    this.events = events;
  }

  private static int windowMinutes() {
    // Number(env) || 15: anything unset, zero or unparseable falls back.
    try {
      double value = Double.parseDouble(Env.get("PAYMENT_WINDOW_MINUTES", "15"));
      return value == 0 || Double.isNaN(value) ? 15 : (int) value;
    } catch (NumberFormatException e) {
      return 15;
    }
  }

  /** What the customer sees. Provider and refund ids and the restaurant stay server-side. */
  public static Map<String, Object> toPublic(Map<String, Object> row) {
    int attempts = ((Number) row.get("attempts")).intValue();
    Map<String, Object> p = new LinkedHashMap<>();
    p.put("id", row.get("id"));
    p.put("orderId", row.get("order_id"));
    p.put("amount", amount(row));
    p.put("currency", row.get("currency"));
    p.put("method", row.get("method"));
    p.put("status", row.get("status"));
    p.put("cardBrand", row.get("card_brand"));
    p.put("cardLast4", row.get("card_last4"));
    p.put("upiVpaMasked", row.get("upi_vpa_masked"));
    p.put("failureReason", row.get("failure_reason"));
    p.put("attempts", attempts);
    p.put("attemptsRemaining", Math.max(0, MAX_ATTEMPTS - attempts));
    p.put("expiresAt", row.get("expires_at"));
    p.put("capturedAt", row.get("captured_at"));
    p.put("refundedAt", row.get("refunded_at"));
    p.put("createdAt", row.get("created_at"));
    p.put("testMode", "simulated".equals(row.get("provider")));
    return p;
  }

  static double amount(Map<String, Object> row) {
    return ((Number) row.get("amount")).doubleValue();
  }

  /** "Visa •••• 1111", "UPI su***@quickbite", or "cash". */
  public static String describeInstrument(Map<String, Object> row) {
    String method = String.valueOf(row.get("method"));
    if ("card".equals(method) && row.get("card_last4") != null) {
      Object brand = row.get("card_brand");
      return (brand == null ? "Card" : brand) + " •••• " + row.get("card_last4");
    }
    if ("upi".equals(method) && row.get("upi_vpa_masked") != null) return "UPI " + row.get("upi_vpa_masked");
    if ("cod".equals(method)) return "cash";
    return method.toUpperCase(Locale.ROOT);
  }

  public static String formatAmount(double amount) {
    return "₹" + Js.toFixedString(amount, 2).replaceAll("\\.00$", "");
  }

  private static Map<String, Object> eventFor(Map<String, Object> row, String reason) {
    Map<String, Object> e = new LinkedHashMap<>();
    e.put("paymentId", row.get("id"));
    e.put("orderId", row.get("order_id"));
    e.put("userId", row.get("user_id"));
    e.put("restaurantId", row.get("restaurant_id"));
    e.put("amount", amount(row));
    e.put("method", row.get("method"));
    if (reason != null && !reason.isEmpty()) e.put("reason", reason);
    e.put("timestamp", Db.iso(Instant.now()));
    return e;
  }

  private void notify(Map<String, Object> row, String title, String message) {
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("orderId", row.get("order_id"));
    metadata.put("paymentId", row.get("id"));
    metadata.put("status", row.get("status"));
    Map<String, Object> n = new LinkedHashMap<>();
    n.put("userId", row.get("user_id"));
    n.put("type", "payment");
    n.put("title", title);
    n.put("message", message);
    n.put("metadata", metadata);
    n.put("timestamp", Db.iso(Instant.now()));
    events.publish(KafkaTopics.NOTIFICATION_SEND, n);
  }

  // Publishing never blocks or fails the operation that triggered it: the row
  // is already the source of truth (EventPublisher is fire-and-forget).

  public void announceCaptured(Map<String, Object> row, boolean notifyCustomer) {
    events.publish(KafkaTopics.PAYMENT_SUCCEEDED, eventFor(row, null));
    if (notifyCustomer) {
      notify(row, "Payment received",
          formatAmount(amount(row)) + " paid with " + describeInstrument(row) + ".");
    }
  }

  public void announceFailed(Map<String, Object> row) {
    Object stored = row.get("failure_reason");
    String reason = stored == null ? "The payment was declined." : stored.toString();
    events.publish(KafkaTopics.PAYMENT_FAILED, eventFor(row, reason));
    int remaining = MAX_ATTEMPTS - ((Number) row.get("attempts")).intValue();
    notify(row, "Payment failed",
        remaining > 0 ? reason + " You can try again." : reason + " No attempts remain for this order.");
  }

  public void announceRefunded(Map<String, Object> row) {
    events.publish(KafkaTopics.PAYMENT_REFUNDED, eventFor(row, null));
    notify(row, "Refund issued",
        formatAmount(amount(row)) + " is on its way back to your " + describeInstrument(row) + ".");
  }

  public void announceExpired(Map<String, Object> row) {
    events.publish(KafkaTopics.PAYMENT_EXPIRED, eventFor(row, null));
    notify(row, "Order cancelled", "Payment wasn't completed within " + PAYMENT_WINDOW_MINUTES
        + " minutes, so the order was cancelled. You have not been charged.");
  }
}
