package com.quickbite.shared.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** The payment state mirrored onto an order row, owned by order-service. */
public enum PaymentStatus {
  PENDING("pending"),
  PAID("paid"),
  FAILED("failed"),
  REFUNDED("refunded");

  private final String value;

  PaymentStatus(String value) {
    this.value = value;
  }

  /** The wire value, identical to the TypeScript enum, so JSON and SQL stay compatible. */
  @JsonValue
  public String value() {
    return value;
  }

  /** Null for anything that is not one of the values, so callers decide what that means. */
  @JsonCreator
  public static PaymentStatus from(String value) {
    for (PaymentStatus candidate : values()) {
      if (candidate.value.equals(value)) return candidate;
    }
    return null;
  }

  @Override
  public String toString() {
    return value;
  }
}
