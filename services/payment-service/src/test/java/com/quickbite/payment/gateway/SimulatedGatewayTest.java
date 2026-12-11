package com.quickbite.payment.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.quickbite.payment.gateway.SimulatedGateway.InvalidInstrumentException;
import java.time.Instant;
import org.junit.jupiter.api.Test;

/** Money moves here: only published test instruments are ever "charged". */
class SimulatedGatewayTest {
  static final Instant NOW = Instant.parse("2026-06-15T12:00:00Z");

  @Test
  void luhn() {
    assertThat(SimulatedGateway.passesLuhn("4111111111111111")).isTrue();
    assertThat(SimulatedGateway.passesLuhn("4111111111111112")).isFalse();
    assertThat(SimulatedGateway.passesLuhn("")).isFalse();
  }

  @Test
  void masksVpas() {
    assertThat(SimulatedGateway.maskVpa("success@quickbite")).isEqualTo("su*****@quickbite");
    assertThat(SimulatedGateway.maskVpa("ab@bank")).isEqualTo("ab***@bank");
  }

  @Test
  void acceptsATestCardWithSpacesAndKeepsOnlyLastFour() {
    var card = SimulatedGateway.validateCard("4111 1111 1111 1111", "12/30", "123", NOW);
    assertThat(card.brand()).isEqualTo("Visa");
    assertThat(card.last4()).isEqualTo("1111");
    var result = SimulatedGateway.charge(card, 250);
    assertThat(result.ok()).isTrue();
    assertThat(result.providerRef()).matches("pay_sim_[0-9a-f]{18}");
  }

  @Test
  void declinesTheDeclineCards() {
    var result = SimulatedGateway.charge(SimulatedGateway.validateCard("4000000000009995", "12/30", "123", NOW), 1);
    assertThat(result.ok()).isFalse();
    assertThat(result.declineCode()).isEqualTo("insufficient_funds");
    assertThat(result.providerRef()).isNull();
  }

  @Test
  void refusesARealLookingCardBeforeAnythingHappens() {
    // Passes Luhn but is not a test card.
    assertThatThrownBy(() -> SimulatedGateway.validateCard("4242424242424242", "12/30", "123", NOW))
        .isInstanceOf(InvalidInstrumentException.class).hasMessageContaining("Test mode only accepts");
  }

  @Test
  void validatesExpiryAndCvv() {
    assertThatThrownBy(() -> SimulatedGateway.validateCard("4111111111111111", "1230", "123", NOW))
        .hasMessage("Expiry must be in MM/YY format.");
    assertThatThrownBy(() -> SimulatedGateway.validateCard("4111111111111111", "13/30", "123", NOW))
        .hasMessage("Expiry month must be between 01 and 12.");
    assertThatThrownBy(() -> SimulatedGateway.validateCard("4111111111111111", "05/26", "123", NOW))
        .hasMessage("This card has expired.");
    // Valid through the last day of its expiry month.
    assertThat(SimulatedGateway.validateCard("4111111111111111", "06/26", "123", NOW)).isNotNull();
    assertThatThrownBy(() -> SimulatedGateway.validateCard("4111111111111111", "12/30", "12", NOW))
        .hasMessage("CVV must be 3 or 4 digits.");
    assertThatThrownBy(() -> SimulatedGateway.validateCard("1234", "12/30", "123", NOW))
        .hasMessage("Card number is invalid.");
  }

  @Test
  void upi() {
    var ok = SimulatedGateway.charge(SimulatedGateway.validateUpi("  Success@QuickBite "), 10);
    assertThat(ok.ok()).isTrue();
    assertThat(ok.upiVpaMasked()).isEqualTo("su*****@quickbite");
    var declined = SimulatedGateway.charge(SimulatedGateway.validateUpi("failure@quickbite"), 10);
    assertThat(declined.declineCode()).isEqualTo("upi_declined");
    assertThatThrownBy(() -> SimulatedGateway.validateUpi("nope")).hasMessageContaining("UPI ID is invalid");
    assertThatThrownBy(() -> SimulatedGateway.validateUpi("someone@okbank"))
        .hasMessageContaining("Test mode only accepts");
  }

  @Test
  void refundsGetAReference() {
    assertThat(SimulatedGateway.refund("pay_sim_x", 10)).startsWith("rfnd_sim_");
  }
}
