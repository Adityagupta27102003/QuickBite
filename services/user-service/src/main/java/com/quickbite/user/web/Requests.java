package com.quickbite.user.web;

import static com.quickbite.shared.web.Messages.*;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Request bodies for user-service, each validated before a controller sees it. */
public final class Requests {
  private Requests() {}

  public record Register(
      @NotNull(message = REQUIRED) @Size(min = 2, message = MIN_2) @Size(max = 100, message = MAX_100) String name,
      @NotNull(message = REQUIRED) @Email(regexp = EMAIL_REGEX, flags = Pattern.Flag.CASE_INSENSITIVE,
          message = INVALID_EMAIL) String email,
      @NotNull(message = REQUIRED) @Size(min = 8, message = MIN_8) String password,
      @Size(max = 20, message = MAX_20) String phone,
      @Pattern(regexp = "customer|restaurant_owner|driver",
          message = "Invalid enum value. Expected 'customer' | 'restaurant_owner' | 'driver', received '${validatedValue}'")
      String role) {

    public Register {
      phone = phone == null ? null : phone.strip();
      if (role == null) role = "customer";
    }

    /**
     * A customer waiting on a delivery is shown the driver's number, so a driver
     * without one would leave them with no way to reach whoever has their food.
     */
    @AssertTrue(message = "Drivers need a phone number so customers can reach them")
    public boolean isPhoneGivenForDriver() {
      return !"driver".equals(role) || (phone != null && !phone.isEmpty());
    }
  }

  public record Login(
      @NotNull(message = REQUIRED) @Email(regexp = EMAIL_REGEX, flags = Pattern.Flag.CASE_INSENSITIVE,
          message = INVALID_EMAIL) String email,
      @NotNull(message = REQUIRED) String password) {}

  public record UpdateProfile(
      @Size(min = 2, message = MIN_2) @Size(max = 100, message = MAX_100) String name,
      @Size(max = 20, message = MAX_20) String phone) {
    public UpdateProfile {
      phone = phone == null ? null : phone.strip();
    }
  }

  public record Address(
      String label,
      @NotNull(message = REQUIRED) String street,
      @NotNull(message = REQUIRED) String city,
      String state,
      @NotNull(message = REQUIRED) String pincode,
      Double lat,
      Double lng,
      @JsonProperty("is_default") Boolean isDefault) {
    public Address {
      if (label == null) label = "home";
      if (isDefault == null) isDefault = false;
    }
  }

  public record ForgotPassword(
      @NotNull(message = REQUIRED) @Email(regexp = EMAIL_REGEX, flags = Pattern.Flag.CASE_INSENSITIVE,
          message = INVALID_EMAIL) String email) {}

  public record ResetPassword(
      @NotNull(message = REQUIRED) @Size(min = 32, message = MIN_32) @Size(max = 128, message = MAX_128) String token,
      @NotNull(message = REQUIRED) @Size(min = 8, message = "Password must be at least 8 characters") String password) {}
}
