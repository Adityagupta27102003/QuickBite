package com.quickbite.payment.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.quickbite.payment.Payments;
import com.quickbite.payment.gateway.SimulatedGateway;
import com.quickbite.payment.gateway.SimulatedGateway.ChargeResult;
import com.quickbite.payment.gateway.SimulatedGateway.Instrument;
import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.model.PaymentRecordStatus;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Messages;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/payments")
public class PaymentController {
  private static final Logger log = LoggerFactory.getLogger(PaymentController.class);
  static final String NOT_PROCESSED = "The payment could not be processed. You have not been charged.";

  /** Why a payment in a given state cannot be paid, phrased for the customer. */
  static final Map<String, String> NOT_PAYABLE = Map.of(
      "captured", "This order has already been paid.",
      "processing", "A payment for this order is already in progress.",
      "expired", "The payment window for this order has closed, so it was cancelled.",
      "refunded", "This order was cancelled and refunded.",
      "cancelled", "This order was cancelled.",
      "cod_pending", "This order is cash on delivery - there is nothing to pay online.");

  private final Db db;
  private final Payments payments;

  public PaymentController(Db db, Payments payments) {
    this.db = db;
    this.payments = payments;
  }

  @GetMapping("/test-instruments")
  public Map<String, Object> testInstruments() {
    return ApiResponse.success(SimulatedGateway.TEST_INSTRUMENTS);
  }

  @GetMapping("/order/{orderId}")
  public Map<String, Object> forOrder(@AuthenticationPrincipal JwtPayload user, @PathVariable String orderId) {
    // Created from the order.placed event, so right after checkout it can
    // briefly not exist yet. The client retries on this 404.
    Map<String, Object> payment = findOwnPayment(orderId, user.userId())
        .orElseThrow(() -> new ApiException(404, "Payment not found"));
    return ApiResponse.success(Payments.toPublic(payment));
  }

  @PostMapping("/order/{orderId}/pay")
  public Map<String, Object> pay(@AuthenticationPrincipal JwtPayload user, @PathVariable String orderId,
      @RequestBody(required = false) JsonNode body) {
    PayRequest input = PayRequest.parse(body);

    Map<String, Object> payment = findOwnPayment(orderId, user.userId())
        .orElseThrow(() -> new ApiException(404, "Payment not found"));
    String blocked = NOT_PAYABLE.get((String) payment.get("status"));
    if (blocked != null) throw new ApiException(409, blocked);

    if (!input.method().equals(payment.get("method"))) {
      throw new ApiException(400,
          "This order is set to be paid by " + ("card".equals(payment.get("method")) ? "card" : "UPI") + ".");
    }
    if (((Number) payment.get("attempts")).intValue() >= Payments.MAX_ATTEMPTS) {
      throw new ApiException(409, "Too many failed attempts. Please place the order again.");
    }

    // Validate before taking the lock: a typo or a non-test card is the
    // customer's input to fix, not a failed attempt against their limit.
    Instrument instrument;
    try {
      instrument = "card".equals(input.method())
          ? SimulatedGateway.validateCard(input.number(), input.expiry(), input.cvv(), Instant.now())
          : SimulatedGateway.validateUpi(input.vpa());
    } catch (SimulatedGateway.InvalidInstrumentException e) {
      throw new ApiException(400, e.getMessage());
    }

    // The lock. Only one request can move the row into processing, so a
    // double-click or a second tab cannot charge twice. Expiry and the attempt
    // cap are re-checked here, atomically, rather than trusted from the read.
    Object paymentId = payment.get("id");
    if (db.one("""
        UPDATE payments
           SET status = ?, attempts = attempts + 1, updated_at = NOW()
         WHERE id = ?
           AND status = ANY(?)
           AND expires_at > NOW()
           AND attempts < ?
         RETURNING *""",
        PaymentRecordStatus.PROCESSING, paymentId,
        List.of(PaymentRecordStatus.AWAITING_PAYMENT, PaymentRecordStatus.FAILED), Payments.MAX_ATTEMPTS).isEmpty()) {
      throw new ApiException(409, "This payment can no longer be completed. Refresh to see its status.");
    }

    double amount = ((Number) payment.get("amount")).doubleValue();
    ChargeResult result;
    try {
      result = SimulatedGateway.charge(instrument, amount);
    } catch (RuntimeException e) {
      // The gateway itself failed, as opposed to declining. Release the lock as
      // a retryable failure so the customer is not stuck in processing.
      log.error("Gateway error", e);
      Optional<Map<String, Object>> released = db.one("""
          UPDATE payments SET status = ?, failure_reason = ?, updated_at = NOW()
           WHERE id = ? AND status = ? RETURNING *""",
          PaymentRecordStatus.FAILED, NOT_PROCESSED, paymentId, PaymentRecordStatus.PROCESSING);
      throw new ApiException(502, NOT_PROCESSED, released.map(Payments::toPublic).orElse(null));
    }

    if (result.ok()) {
      Optional<Map<String, Object>> captured = db.one("""
          UPDATE payments
             SET status = ?, provider_ref = ?, card_brand = ?, card_last4 = ?,
                 upi_vpa_masked = ?, failure_reason = NULL, captured_at = NOW(), updated_at = NOW()
           WHERE id = ? AND status = ?
           RETURNING *""",
          PaymentRecordStatus.CAPTURED, result.providerRef(), result.cardBrand(), result.cardLast4(),
          result.upiVpaMasked(), paymentId, PaymentRecordStatus.PROCESSING);

      if (captured.isEmpty()) {
        // The money was taken, but the row left processing underneath us - the
        // order was cancelled mid-charge. Give the money straight back.
        String refundRef = SimulatedGateway.refund(result.providerRef(), amount);
        db.one("""
            UPDATE payments
               SET status = ?, provider_ref = ?, refund_ref = ?, card_brand = ?, card_last4 = ?,
                   upi_vpa_masked = ?, captured_at = NOW(), refunded_at = NOW(), updated_at = NOW()
             WHERE id = ?
             RETURNING *""",
            PaymentRecordStatus.REFUNDED, result.providerRef(), refundRef, result.cardBrand(), result.cardLast4(),
            result.upiVpaMasked(), paymentId).ifPresent(payments::announceRefunded);
        throw new ApiException(409, "This order was cancelled while you were paying, so the payment has been refunded.");
      }

      payments.announceCaptured(captured.get(), true);
      return ApiResponse.success(Payments.toPublic(captured.get()), "Payment successful");
    }

    Optional<Map<String, Object>> failed = db.one("""
        UPDATE payments
           SET status = ?, failure_reason = ?, card_brand = ?, card_last4 = ?,
               upi_vpa_masked = ?, updated_at = NOW()
         WHERE id = ? AND status = ?
         RETURNING *""",
        PaymentRecordStatus.FAILED, result.reason(), result.cardBrand(), result.cardLast4(), result.upiVpaMasked(),
        paymentId, PaymentRecordStatus.PROCESSING);
    failed.ifPresent(payments::announceFailed);

    // 402 Payment Required: the request was valid, the payment was declined.
    throw new ApiException(402, result.reason(), failed.map(Payments::toPublic).orElse(null));
  }

  /**
   * The caller's payment for an order. Someone else's reads as not found
   * rather than forbidden, so order ids cannot be probed for existence.
   */
  private Optional<Map<String, Object>> findOwnPayment(String orderId, String userId) {
    if (!orderId.matches(Messages.UUID_REGEX)) return Optional.empty();
    return db.one("SELECT * FROM payments WHERE order_id = ?", orderId)
        .filter(row -> userId.equals(row.get("user_id")));
  }
}
