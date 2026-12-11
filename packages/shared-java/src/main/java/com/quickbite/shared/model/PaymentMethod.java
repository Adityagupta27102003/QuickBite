package com.quickbite.shared.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** How the customer chose to pay at checkout. */
public enum PaymentMethod {
  COD("cod"),
  CARD("card"),
  UPI("upi");

  private final String value;

  PaymentMethod(String value) {
    this.value = value;
  }

  /** The wire value, identical to the TypeScript enum, so JSON and SQL stay compatible. */
  @JsonValue
  public String value() {
    return value;
  }

  /** Null for anything that is not one of the values, so callers decide what that means. */
  @JsonCreator
  public static PaymentMethod from(String value) {
    for (PaymentMethod candidate : values()) {
      if (candidate.value.equals(value)) return candidate;
    }
    return null;
  }

  @Override
  public String toString() {
    return value;
  }
}
