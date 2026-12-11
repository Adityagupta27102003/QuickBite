package com.quickbite.shared.kafka;

import java.util.List;

/**
 * Every topic in the system. The names are the contract between services, so
 * they live in one place: a producer and its consumers can never disagree on a
 * spelling.
 */
public final class KafkaTopics {
  public static final String ORDER_PLACED = "order.placed";
  public static final String ORDER_CONFIRMED = "order.confirmed";
  public static final String ORDER_PREPARING = "order.preparing";
  public static final String ORDER_READY = "order.ready";
  public static final String ORDER_PICKED_UP = "order.picked_up";
  public static final String ORDER_DELIVERED = "order.delivered";
  public static final String ORDER_CANCELLED = "order.cancelled";
  public static final String NOTIFICATION_SEND = "notification.send";
  public static final String REVIEW_SUBMITTED = "review.submitted";
  public static final String PAYMENT_SUCCEEDED = "payment.succeeded";
  public static final String PAYMENT_FAILED = "payment.failed";
  public static final String PAYMENT_REFUNDED = "payment.refunded";
  public static final String PAYMENT_EXPIRED = "payment.expired";
  public static final String DELIVERY_LOCATION = "delivery.location";

  public static final List<String> ALL = List.of(
      ORDER_PLACED, ORDER_CONFIRMED, ORDER_PREPARING, ORDER_READY, ORDER_PICKED_UP,
      ORDER_DELIVERED, ORDER_CANCELLED, NOTIFICATION_SEND, REVIEW_SUBMITTED,
      PAYMENT_SUCCEEDED, PAYMENT_FAILED, PAYMENT_REFUNDED, PAYMENT_EXPIRED, DELIVERY_LOCATION);

  private KafkaTopics() {}
}
