package com.quickbite.shared.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** Every stage an order passes through. Transitions are defined in order-service's state machine. */
public enum OrderStatus {
  PENDING("pending"),
  CONFIRMED("confirmed"),
  PREPARING("preparing"),
  READY("ready"),
  PICKED_UP("picked_up"),
  DELIVERED("delivered"),
  CANCELLED("cancelled");

  private final String value;

  OrderStatus(String value) {
    this.value = value;
  }

  /** The wire value, identical to the TypeScript enum, so JSON and SQL stay compatible. */
  @JsonValue
  public String value() {
    return value;
  }

  /** Null for anything that is not one of the values, so callers decide what that means. */
  @JsonCreator
  public static OrderStatus from(String value) {
    for (OrderStatus candidate : values()) {
      if (candidate.value.equals(value)) return candidate;
    }
    return null;
  }

  @Override
  public String toString() {
    return value;
  }
}
