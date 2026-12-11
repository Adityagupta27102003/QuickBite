package com.quickbite.shared.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/** Query-string paging with the same coercion and messages zod gave the Node services. */
class PaginationTest {
  @Test
  void defaultsAndOffsets() {
    Pagination p = Pagination.parse(null, null);
    assertThat(p).isEqualTo(new Pagination(1, 20));
    assertThat(Pagination.parse("3", "10").offset()).isEqualTo(20);
    assertThat(Pagination.parse(" 2 ", "1e1")).isEqualTo(new Pagination(2, 10));
  }

  @Test
  void rejectsWhatZodRejects() {
    assertThatThrownBy(() -> Pagination.parse("abc", null)).hasMessage("Expected number, received nan");
    assertThatThrownBy(() -> Pagination.parse("1d", null)).hasMessage("Expected number, received nan");
    assertThatThrownBy(() -> Pagination.parse("1.5", null)).hasMessage("Expected integer, received float");
    assertThatThrownBy(() -> Pagination.parse("0", null))
        .hasMessage("Number must be greater than or equal to 1");
    assertThatThrownBy(() -> Pagination.parse("", null))
        .hasMessage("Number must be greater than or equal to 1");
    assertThatThrownBy(() -> Pagination.parse(null, "51")).hasMessage("Number must be less than or equal to 50");
  }
}
