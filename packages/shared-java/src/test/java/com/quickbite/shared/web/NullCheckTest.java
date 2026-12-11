package com.quickbite.shared.web;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.constraints.Pattern;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Missing is "Required" (left to validation); explicit null is reported the way zod did. */
class NullCheckTest {
  static final ObjectMapper JSON = new ObjectMapper();

  record Item(String id, Integer quantity) {}

  record Body(
      Double lat,
      @NullAllowed Double heading,
      @Pattern(regexp = "cod|card", message = "Invalid enum value. Expected 'cod' | 'card', received '${validatedValue}'")
      String method,
      List<Item> items) {}

  static void check(String json) throws Exception {
    NullCheck.check(JSON.readTree(json), Body.class);
  }

  @Test
  void missingFieldsAreNotItsBusiness() {
    assertThatCode(() -> check("{}")).doesNotThrowAnyException();
  }

  @Test
  void explicitNullNamesTheExpectedType() {
    assertThatThrownBy(() -> check("{\"lat\":null}")).hasMessage("Expected number, received null");
    assertThatThrownBy(() -> check("{\"items\":null}")).hasMessage("Expected array, received null");
  }

  @Test
  void enumsListTheirOptions() {
    assertThatThrownBy(() -> check("{\"method\":null}")).hasMessage("Expected 'cod' | 'card', received null");
  }

  @Test
  void nullableFieldsAcceptNull() {
    assertThatCode(() -> check("{\"lat\":1,\"heading\":null}")).doesNotThrowAnyException();
  }

  @Test
  void descendsIntoArraysOfObjects() {
    assertThatThrownBy(() -> check("{\"items\":[null]}")).hasMessage("Expected object, received null");
    assertThatThrownBy(() -> check("{\"items\":[{\"id\":\"a\",\"quantity\":null}]}"))
        .hasMessage("Expected number, received null");
  }
}
