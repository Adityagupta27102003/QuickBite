package com.quickbite.shared.util;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** JavaScript number formatting, so prices and distances serialize exactly as the Node services did. */
class JsTest {
  @Test
  void printsNumbersTheWayJavaScriptDoes() {
    assertThat(Js.numberToString(5)).isEqualTo("5");
    assertThat(Js.numberToString(5.5)).isEqualTo("5.5");
    assertThat(Js.numberToString(0.1 + 0.2)).isEqualTo("0.30000000000000004");
    assertThat(Js.numberToString(-0.0)).isEqualTo("0");
  }

  @Test
  void roundsLikeToFixed() {
    // 1.005 is stored as 1.00499999..., so JavaScript gives 1.00, not 1.01.
    assertThat(Js.toFixedString(1.005, 2)).isEqualTo("1.00");
    assertThat(Js.toFixedString(2.5, 0)).isEqualTo("3");
    assertThat(Js.toFixedString(1.45, 1)).isEqualTo("1.4");
    assertThat(Js.toFixed(12.3456, 2)).isEqualTo(12.35);
  }
}
