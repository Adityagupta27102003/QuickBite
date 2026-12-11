package com.quickbite.restaurant.web;

import static com.quickbite.shared.web.Messages.*;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Request bodies, with the zod schemas' rules and wording. */
public final class Requests {
  private Requests() {}

  public record Address(
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String street,
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String city,
      String state,
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String pincode,
      Double lat,
      Double lng) {

    public Map<String, Object> toDocument() {
      Map<String, Object> doc = new LinkedHashMap<>();
      doc.put("street", street);
      doc.put("city", city);
      if (state != null) doc.put("state", state);
      doc.put("pincode", pincode);
      if (lat != null) doc.put("lat", lat);
      if (lng != null) doc.put("lng", lng);
      return doc;
    }
  }

  public record CreateRestaurant(
      @NotNull(message = REQUIRED) @Size(min = 2, message = MIN_2) @Size(max = 150, message = MAX_150) String name,
      @Size(max = 1000, message = MAX_1000) String description,
      List<String> cuisine,
      @NotNull(message = REQUIRED) @Valid Address address,
      String phone,
      @Email(regexp = EMAIL_REGEX, flags = Pattern.Flag.CASE_INSENSITIVE, message = INVALID_EMAIL) String email,
      @DecimalMin(value = "0", message = NON_NEGATIVE) Double deliveryFee,
      @DecimalMin(value = "0", message = NON_NEGATIVE) Double minOrderAmount,
      @DecimalMin(value = "1", message = AT_LEAST_1) Double avgPreparationTime,
      List<String> images) {

    public CreateRestaurant {
      if (name != null) name = name.strip();
      if (cuisine == null) cuisine = List.of();
      if (deliveryFee == null) deliveryFee = 0.0;
      if (minOrderAmount == null) minOrderAmount = 0.0;
      if (avgPreparationTime == null) avgPreparationTime = 30.0;
      if (images == null) images = List.of();
    }
  }

  /** Every field optional, and only the ones sent are changed. */
  public record UpdateRestaurant(
      @Size(min = 2, message = MIN_2) @Size(max = 150, message = MAX_150) String name,
      @Size(max = 1000, message = MAX_1000) String description,
      List<String> cuisine,
      @Valid Address address,
      String phone,
      @Email(regexp = EMAIL_REGEX, flags = Pattern.Flag.CASE_INSENSITIVE, message = INVALID_EMAIL) String email,
      @DecimalMin(value = "0", message = NON_NEGATIVE) Double deliveryFee,
      @DecimalMin(value = "0", message = NON_NEGATIVE) Double minOrderAmount,
      @DecimalMin(value = "1", message = AT_LEAST_1) Double avgPreparationTime,
      List<String> images,
      Boolean isOpen) {

    public Map<String, Object> changes() {
      Map<String, Object> set = new LinkedHashMap<>();
      if (name != null) set.put("name", name.strip());
      if (description != null) set.put("description", description);
      if (cuisine != null) set.put("cuisine", cuisine);
      if (address != null) set.put("address", address.toDocument());
      if (phone != null) set.put("phone", phone);
      if (email != null) set.put("email", email);
      if (deliveryFee != null) set.put("deliveryFee", deliveryFee);
      if (minOrderAmount != null) set.put("minOrderAmount", minOrderAmount);
      if (avgPreparationTime != null) set.put("avgPreparationTime", avgPreparationTime);
      if (images != null) set.put("images", images);
      if (isOpen != null) set.put("isOpen", isOpen);
      return set;
    }
  }

  public record CustomizationOption(
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String label,
      Double priceDelta) {
    public CustomizationOption {
      if (priceDelta == null) priceDelta = 0.0;
    }

    Map<String, Object> toDocument() {
      Map<String, Object> doc = new LinkedHashMap<>();
      doc.put("label", label);
      doc.put("priceDelta", priceDelta);
      return doc;
    }
  }

  public record CustomizationGroup(
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String name,
      Boolean required,
      Boolean multiple,
      List<@Valid CustomizationOption> options) {
    public CustomizationGroup {
      if (required == null) required = false;
      if (multiple == null) multiple = false;
      if (options == null) options = List.of();
    }

    Map<String, Object> toDocument() {
      Map<String, Object> doc = new LinkedHashMap<>();
      doc.put("name", name);
      doc.put("required", required);
      doc.put("multiple", multiple);
      doc.put("options", options.stream().map(CustomizationOption::toDocument).toList());
      return doc;
    }
  }

  static List<Map<String, Object>> customizationDocs(List<CustomizationGroup> groups) {
    return groups.stream().map(CustomizationGroup::toDocument).toList();
  }

  public record CreateMenuItem(
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) @Size(max = 150, message = MAX_150) String name,
      @Size(max = 1000, message = MAX_1000) String description,
      @NotNull(message = REQUIRED) @Positive(message = POSITIVE) Double price,
      @NotNull(message = REQUIRED) @Size(min = 1, message = MIN_1) String category,
      Boolean isVeg,
      Boolean isAvailable,
      String imageUrl,
      List<@Valid CustomizationGroup> customizations) {
    public CreateMenuItem {
      if (name != null) name = name.strip();
      if (isVeg == null) isVeg = true;
      if (isAvailable == null) isAvailable = true;
      if (customizations == null) customizations = List.of();
    }
  }

  public record UpdateMenuItem(
      @Size(min = 1, message = MIN_1) @Size(max = 150, message = MAX_150) String name,
      @Size(max = 1000, message = MAX_1000) String description,
      @Positive(message = POSITIVE) Double price,
      @Size(min = 1, message = MIN_1) String category,
      Boolean isVeg,
      Boolean isAvailable,
      String imageUrl,
      List<@Valid CustomizationGroup> customizations) {

    public Map<String, Object> changes() {
      Map<String, Object> set = new LinkedHashMap<>();
      if (name != null) set.put("name", name.strip());
      if (description != null) set.put("description", description);
      if (price != null) set.put("price", price);
      if (category != null) set.put("category", category);
      if (isVeg != null) set.put("isVeg", isVeg);
      if (isAvailable != null) set.put("isAvailable", isAvailable);
      if (imageUrl != null) set.put("imageUrl", imageUrl);
      if (customizations != null) set.put("customizations", customizationDocs(customizations));
      return set;
    }
  }
}
