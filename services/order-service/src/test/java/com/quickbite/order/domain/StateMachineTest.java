package com.quickbite.order.domain;

import static com.quickbite.shared.model.OrderStatus.*;
import static com.quickbite.shared.model.UserRole.*;
import static org.assertj.core.api.Assertions.assertThat;

import com.quickbite.shared.model.OrderStatus;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/** Who may move an order where. Every transition not listed here must be refused. */
class StateMachineTest {
  @Test
  void restaurantRunsTheKitchenSide() {
    assertThat(StateMachine.allowedRoles(PENDING, CONFIRMED)).containsExactly(RESTAURANT_OWNER);
    assertThat(StateMachine.allowedRoles(CONFIRMED, PREPARING)).containsExactly(RESTAURANT_OWNER);
    assertThat(StateMachine.allowedRoles(PREPARING, READY)).containsExactly(RESTAURANT_OWNER);
  }

  @Test
  void driverRunsTheDelivery() {
    assertThat(StateMachine.allowedRoles(READY, PICKED_UP)).containsExactly(DRIVER);
    assertThat(StateMachine.allowedRoles(PICKED_UP, DELIVERED)).containsExactly(DRIVER);
  }

  @Test
  void customerMayCancelOnlyBeforeConfirmation() {
    assertThat(StateMachine.allowedRoles(PENDING, CANCELLED)).contains(CUSTOMER, RESTAURANT_OWNER);
    assertThat(StateMachine.allowedRoles(CONFIRMED, CANCELLED)).containsExactly(RESTAURANT_OWNER);
    assertThat(StateMachine.allowedRoles(PREPARING, CANCELLED)).isNull();
  }

  @Test
  void refusesSkipsAndReversals() {
    assertThat(StateMachine.allowedRoles(PENDING, DELIVERED)).isNull();
    assertThat(StateMachine.allowedRoles(READY, PREPARING)).isNull();
    assertThat(StateMachine.allowedRoles(PENDING, PENDING)).isNull();
    assertThat(StateMachine.allowedRoles(null, CONFIRMED)).isNull();
    assertThat(StateMachine.allowedRoles(PENDING, null)).isNull();
  }

  @ParameterizedTest
  @EnumSource(value = OrderStatus.class, names = {"DELIVERED", "CANCELLED"})
  void terminalStatesGoNowhere(OrderStatus terminal) {
    for (OrderStatus to : OrderStatus.values()) {
      assertThat(StateMachine.allowedRoles(terminal, to)).as(terminal + " -> " + to).isNull();
    }
  }
}
