package com.quickbite.payment.gateway;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A stand-in for a real payment gateway (Razorpay, Stripe), used until real
 * API keys are configured.
 *
 * It behaves like a gateway's test mode: specific published test instruments
 * succeed or decline deterministically, so every branch of the payment flow
 * can be exercised on purpose. Anything that is not a listed test instrument
 * is rejected before any state changes - so a real card number typed in by
 * mistake is never "charged", stored, or logged. Only the last four digits and
 * brand of a test card are ever kept.
 */
public final class SimulatedGateway {
  public static final String PROVIDER = "simulated";

  private SimulatedGateway() {}

  public record TestInstrument(String method, String value, String label, String outcome) {}

  record Spec(String brand, boolean success, String reason, String declineCode) {}

  private static final Map<String, Spec> TEST_CARDS = Map.of(
      "4111111111111111", new Spec("Visa", true, null, null),
      "5555555555554444", new Spec("Mastercard", true, null, null),
      "4000000000000002", new Spec("Visa", false, "Your card was declined by the issuing bank.", "card_declined"),
      "4000000000009995", new Spec("Visa", false, "Your card has insufficient funds.", "insufficient_funds"));

  private static final Map<String, Spec> TEST_VPAS = Map.of(
      "success@quickbite", new Spec(null, true, null, null),
      "failure@quickbite", new Spec(null, false, "The UPI request was declined.", "upi_declined"));

  /** Published so the checkout page can show them; the backend stays the source of truth. */
  public static final List<TestInstrument> TEST_INSTRUMENTS = List.of(
      new TestInstrument("card", "4111 1111 1111 1111", "Visa - succeeds", "success"),
      new TestInstrument("card", "5555 5555 5555 4444", "Mastercard - succeeds", "success"),
      new TestInstrument("card", "4000 0000 0000 0002", "Declined by bank", "declined"),
      new TestInstrument("card", "4000 0000 0000 9995", "Insufficient funds", "declined"),
      new TestInstrument("upi", "success@quickbite", "UPI - succeeds", "success"),
      new TestInstrument("upi", "failure@quickbite", "UPI - declined", "declined"));

  /** Malformed input, or not a test instrument. Raised before the payment is locked. */
  public static class InvalidInstrumentException extends RuntimeException {
    public InvalidInstrumentException(String message) {
      super(message);
    }
  }

  /**
   * What survives validation: never the CVV or expiry. {@code key} holds the
   * digits only to look up the test outcome - and validation has already
   * rejected everything but the published test numbers.
   */
  public record Instrument(String method, String key, String brand, String last4, String vpaMasked) {}

  public record ChargeResult(boolean ok, String providerRef, String reason, String declineCode,
      String cardBrand, String cardLast4, String upiVpaMasked) {}

  // JS's \s matches Unicode spaces; (?U) gives Java's the same reach.
  private static final Pattern CARD_SEPARATORS = Pattern.compile("(?U)[\\s-]");
  private static final Pattern CARD_DIGITS = Pattern.compile("^[0-9]{12,19}$");
  private static final Pattern EXPIRY = Pattern.compile("^([0-9]{2})\\s*/\\s*([0-9]{2})$");
  private static final Pattern CVV = Pattern.compile("^[0-9]{3,4}$");
  private static final Pattern VPA = Pattern.compile("^[a-z0-9._-]{2,}@[a-z]{2,}$");
  private static final SecureRandom RANDOM = new SecureRandom();

  /** Standard mod-10 check every real card number satisfies. */
  public static boolean passesLuhn(String digits) {
    int sum = 0;
    boolean doubled = false;
    for (int i = digits.length() - 1; i >= 0; i--) {
      int d = digits.charAt(i) - '0';
      if (doubled) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
      doubled = !doubled;
    }
    return !digits.isEmpty() && sum % 10 == 0;
  }

  public static String maskVpa(String vpa) {
    String[] parts = vpa.split("@", -1);
    String handle = parts[0];
    String bank = parts.length > 1 ? parts[1] : "undefined";
    String visible = handle.substring(0, Math.min(2, handle.length()));
    return visible + "*".repeat(Math.max(3, handle.length() - 2)) + "@" + bank;
  }

  public static Instrument validateCard(String number, String expiry, String cvv, Instant now) {
    String digits = CARD_SEPARATORS.matcher(number).replaceAll("");
    if (!CARD_DIGITS.matcher(digits).matches() || !passesLuhn(digits)) {
      throw new InvalidInstrumentException("Card number is invalid.");
    }

    Matcher m = EXPIRY.matcher(expiry.strip());
    if (!m.matches()) throw new InvalidInstrumentException("Expiry must be in MM/YY format.");
    int month = Integer.parseInt(m.group(1));
    int year = 2000 + Integer.parseInt(m.group(2));
    if (month < 1 || month > 12) throw new InvalidInstrumentException("Expiry month must be between 01 and 12.");
    // A card is valid through the last day of its expiry month.
    Instant endOfExpiryMonth = LocalDate.of(year, month, 1).plusMonths(1).atStartOfDay(ZoneOffset.UTC).toInstant();
    if (!endOfExpiryMonth.isAfter(now)) throw new InvalidInstrumentException("This card has expired.");

    if (!CVV.matcher(cvv).matches()) throw new InvalidInstrumentException("CVV must be 3 or 4 digits.");

    Spec spec = TEST_CARDS.get(digits);
    if (spec == null) {
      // A syntactically real card that is not a test card: refuse it outright
      // rather than pretend to charge it.
      throw new InvalidInstrumentException(
          "Test mode only accepts the test cards listed on this page. No payment was attempted.");
    }
    return new Instrument("card", digits, spec.brand(), digits.substring(digits.length() - 4), null);
  }

  public static Instrument validateUpi(String rawVpa) {
    String vpa = rawVpa.strip().toLowerCase(Locale.ROOT);
    if (!VPA.matcher(vpa).matches()) {
      throw new InvalidInstrumentException("UPI ID is invalid. It should look like name@bank.");
    }
    if (!TEST_VPAS.containsKey(vpa)) {
      throw new InvalidInstrumentException(
          "Test mode only accepts the test UPI IDs listed on this page. No payment was attempted.");
    }
    return new Instrument("upi", vpa, null, null, maskVpa(vpa));
  }

  /** The outcome depends only on the instrument; the amount is for parity with a real gateway. */
  public static ChargeResult charge(Instrument instrument, double amount) {
    String providerRef = "pay_sim_" + randomHex(9);
    if ("card".equals(instrument.method())) {
      Spec spec = TEST_CARDS.get(instrument.key());
      return spec.success()
          ? new ChargeResult(true, providerRef, null, null, instrument.brand(), instrument.last4(), null)
          : new ChargeResult(false, null, spec.reason(), spec.declineCode(), instrument.brand(), instrument.last4(),
              null);
    }
    Spec spec = TEST_VPAS.get(instrument.key());
    return spec.success()
        ? new ChargeResult(true, providerRef, null, null, null, null, instrument.vpaMasked())
        : new ChargeResult(false, null, spec.reason(), spec.declineCode(), null, null, instrument.vpaMasked());
  }

  /** Refunds are instant in the simulator. A real gateway would return a pending refund id. */
  public static String refund(String providerRef, double amount) {
    return "rfnd_sim_" + randomHex(9);
  }

  private static String randomHex(int bytes) {
    byte[] b = new byte[bytes];
    RANDOM.nextBytes(b);
    return HexFormat.of().formatHex(b);
  }
}
