package com.quickbite.shared.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** Who a user is. Carried in every JWT. */
public enum UserRole {
  CUSTOMER("customer"),
  RESTAURANT_OWNER("restaurant_owner"),
  DRIVER("driver");

  private final String value;

  UserRole(String value) {
    this.value = value;
  }

  /** The wire value, identical to the TypeScript enum, so JSON and SQL stay compatible. */
  @JsonValue
  public String value() {
    return value;
  }

  /** Null for anything that is not one of the values, so callers decide what that means. */
  @JsonCreator
  public static UserRole from(String value) {
    for (UserRole candidate : values()) {
      if (candidate.value.equals(value)) return candidate;
    }
    return null;
  }

  @Override
  public String toString() {
    return value;
  }
}
