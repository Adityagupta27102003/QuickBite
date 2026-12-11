package com.quickbite.tracking.web;

import static com.quickbite.shared.web.Messages.REQUIRED;

import com.quickbite.shared.web.NullAllowed;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;

public final class Requests {
  private Requests() {}

  public record Position(
      @NotNull(message = REQUIRED)
      @DecimalMin(value = "-90", message = "Number must be greater than or equal to -90")
      @DecimalMax(value = "90", message = "Number must be less than or equal to 90") Double lat,
      @NotNull(message = REQUIRED)
      @DecimalMin(value = "-180", message = "Number must be greater than or equal to -180")
      @DecimalMax(value = "180", message = "Number must be less than or equal to 180") Double lng,
      /** Compass heading from the device, when it reports one. */
      @NullAllowed
      @DecimalMin(value = "0", message = "Number must be greater than or equal to 0")
      @DecimalMax(value = "360", message = "Number must be less than or equal to 360") Double heading,
      @NullAllowed
      @DecimalMin(value = "0", message = "Number must be greater than or equal to 0")
      @DecimalMax(value = "400", message = "Number must be less than or equal to 400") Double speedKph,
      @NullAllowed
      @DecimalMin(value = "0", message = "Number must be greater than or equal to 0") Double accuracyM) {}

  public record Simulate(@NotNull(message = REQUIRED) Boolean enabled) {}
}
