package com.quickbite.shared.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** The full lifecycle of a payment record, owned by payment-service. Richer than PaymentStatus because it tells a retryable failure from an expired one, and uncollected cash from a capture. */
public enum PaymentRecordStatus {
  AWAITING_PAYMENT("awaiting_payment"),
  PROCESSING("processing"),
  CAPTURED("captured"),
  FAILED("failed"),
  EXPIRED("expired"),
  REFUNDED("refunded"),
  COD_PENDING("cod_pending"),
  CANCELLED("cancelled");

  private final String value;

  PaymentRecordStatus(String value) {
    this.value = value;
  }

  /** The wire value, identical to the TypeScript enum, so JSON and SQL stay compatible. */
  @JsonValue
  public String value() {
    return value;
  }

  /** Null for anything that is not one of the values, so callers decide what that means. */
  @JsonCreator
  public static PaymentRecordStatus from(String value) {
    for (PaymentRecordStatus candidate : values()) {
      if (candidate.value.equals(value)) return candidate;
    }
    return null;
  }

  @Override
  public String toString() {
    return value;
  }
}
