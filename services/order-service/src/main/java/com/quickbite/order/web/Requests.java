package com.quickbite.order.web;

import static com.quickbite.shared.web.Messages.*;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

public final class Requests {
  private Requests() {}

  /** Serialized into the order row and the order.placed event, so absent fields stay absent. */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Address(
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String street,
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String city,
      String state,
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String pincode,
      Double lat,
      Double lng) {}

  public record Item(
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String menuItemId,
      @NotNull(message = REQUIRED) @Positive(message = POSITIVE) Integer quantity,
      Map<String, Object> customizations) {}

  public record PlaceOrder(
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String restaurantId,
      @NotNull(message = REQUIRED) @Size(min = 1, message = ARRAY_MIN_1) List<@NotNull(message = REQUIRED) @Valid Item> items,
      @NotNull(message = REQUIRED) @Valid Address deliveryAddress,
      @Pattern(regexp = "cod|card|upi",
          message = "Invalid enum value. Expected 'cod' | 'card' | 'upi', received '${validatedValue}'")
      String paymentMethod,
      @Size(max = 500, message = MAX_500) String notes) {
    public PlaceOrder {
      if (paymentMethod == null) paymentMethod = "cod";
    }
  }

  public record UpdateStatus(
      @NotNull(message = REQUIRED)
      @Pattern(regexp = "pending|confirmed|preparing|ready|picked_up|delivered|cancelled",
          message = "Invalid enum value. Expected 'pending' | 'confirmed' | 'preparing' | 'ready' | 'picked_up' | "
              + "'delivered' | 'cancelled', received '${validatedValue}'")
      String status) {}

  public record SubmitReview(
      @NotNull(message = REQUIRED) @Pattern(regexp = UUID_REGEX, message = INVALID_UUID) String orderId,
      @NotNull(message = REQUIRED) @Min(value = 1, message = AT_LEAST_1) @Max(value = 5, message = AT_MOST_5)
      Integer rating,
      @Size(max = 1000, message = MAX_1000) String comment) {}
}
