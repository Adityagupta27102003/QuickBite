package com.quickbite.order.domain;

import static com.quickbite.shared.model.OrderStatus.*;
import static com.quickbite.shared.model.UserRole.*;

import com.quickbite.shared.model.OrderStatus;
import com.quickbite.shared.model.UserRole;
import java.util.List;
import java.util.Map;

/** Which role may move an order from one status to the next. Anything not listed is not allowed. */
public final class StateMachine {
  private StateMachine() {}

  private static final Map<OrderStatus, Map<OrderStatus, List<UserRole>>> TRANSITIONS = Map.of(
      PENDING, Map.of(
          CONFIRMED, List.of(RESTAURANT_OWNER),
          CANCELLED, List.of(RESTAURANT_OWNER, CUSTOMER)),
      CONFIRMED, Map.of(
          PREPARING, List.of(RESTAURANT_OWNER),
          CANCELLED, List.of(RESTAURANT_OWNER)),
      PREPARING, Map.of(READY, List.of(RESTAURANT_OWNER)),
      READY, Map.of(PICKED_UP, List.of(DRIVER)),
      PICKED_UP, Map.of(DELIVERED, List.of(DRIVER)),
      DELIVERED, Map.of(),
      CANCELLED, Map.of());

  /** The roles allowed to make this transition, or null if no one may. */
  public static List<UserRole> allowedRoles(OrderStatus from, OrderStatus to) {
    if (from == null || to == null) return null;
    return TRANSITIONS.getOrDefault(from, Map.of()).get(to);
  }
}
