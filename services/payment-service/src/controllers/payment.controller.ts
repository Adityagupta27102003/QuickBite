import { Response } from 'express';
import { z } from 'zod';
import { PaymentMethod, PaymentRecordStatus, successResponse, errorResponse } from '@quickbite/shared';
import { query } from '../config/db';
import { AuthRequest } from '../middleware/auth.middleware';
import {
  InvalidInstrumentError,
  TEST_INSTRUMENTS,
  charge,
  refund,
  validateInstrument,
} from '../gateway/simulatedGateway';
import {
  MAX_ATTEMPTS,
  PaymentRow,
  announceCaptured,
  announceFailed,
  announceRefunded,
  toPublicPayment,
} from '../payments';

const PayRequestSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal(PaymentMethod.CARD),
    card: z.object({
      number: z.string().min(1).max(32),
      expiry: z.string().min(1).max(10),
      cvv: z.string().min(1).max(8),
      name: z.string().max(100).optional(),
    }),
  }),
  z.object({
    method: z.literal(PaymentMethod.UPI),
    upi: z.object({ vpa: z.string().min(1).max(100) }),
  }),
]);

const UUID = z.string().uuid();

/** Why a payment in a given state cannot be paid, phrased for the customer. */
const NOT_PAYABLE: Partial<Record<PaymentRecordStatus, string>> = {
  [PaymentRecordStatus.CAPTURED]: 'This order has already been paid.',
  [PaymentRecordStatus.PROCESSING]: 'A payment for this order is already in progress.',
  [PaymentRecordStatus.EXPIRED]: 'The payment window for this order has closed, so it was cancelled.',
  [PaymentRecordStatus.REFUNDED]: 'This order was cancelled and refunded.',
  [PaymentRecordStatus.CANCELLED]: 'This order was cancelled.',
  [PaymentRecordStatus.COD_PENDING]: 'This order is cash on delivery - there is nothing to pay online.',
};

/**
 * Loads the caller's payment for an order. Someone else's payment reads as not
 * found rather than forbidden, so order ids cannot be probed for existence.
 */
async function findOwnPayment(orderId: string, userId: string): Promise<PaymentRow | null> {
  if (!UUID.safeParse(orderId).success) return null;
  const rows = await query<PaymentRow>('SELECT * FROM payments WHERE order_id = $1', [orderId]);
  const payment = rows[0];
  return payment && payment.user_id === userId ? payment : null;
}

export async function getPaymentForOrder(req: AuthRequest, res: Response) {
  try {
    const payment = await findOwnPayment(req.params.orderId, req.user!.userId);
    // The record is created from the order.placed event, so right after checkout
    // it can briefly not exist yet. The client retries on this 404.
    if (!payment) return res.status(404).json(errorResponse('Payment not found'));
    return res.json(successResponse(toPublicPayment(payment)));
  } catch (err) {
    console.error('getPaymentForOrder error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export function getTestInstruments(_req: AuthRequest, res: Response) {
  return res.json(successResponse(TEST_INSTRUMENTS));
}

export async function payForOrder(req: AuthRequest, res: Response) {
  try {
    const parsed = PayRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    const input = parsed.data;

    const payment = await findOwnPayment(req.params.orderId, req.user!.userId);
    if (!payment) return res.status(404).json(errorResponse('Payment not found'));

    const blocked = NOT_PAYABLE[payment.status];
    if (blocked) return res.status(409).json(errorResponse(blocked));

    if (payment.method !== input.method) {
      return res
        .status(400)
        .json(errorResponse(`This order is set to be paid by ${payment.method === PaymentMethod.CARD ? 'card' : 'UPI'}.`));
    }
    if (payment.attempts >= MAX_ATTEMPTS) {
      return res.status(409).json(errorResponse('Too many failed attempts. Please place the order again.'));
    }

    // Validate before taking the lock: a typo or a non-test card is the
    // customer's input to fix, not a failed attempt against their limit.
    let instrument;
    try {
      instrument = validateInstrument(input);
    } catch (err) {
      if (err instanceof InvalidInstrumentError) {
        return res.status(400).json(errorResponse(err.message));
      }
      throw err;
    }

    // The lock. Only one request can move the row into `processing`, so a
    // double-click or a second tab cannot charge twice. Expiry and the attempt
    // cap are re-checked here, atomically, rather than trusted from the read above.
    const locked = await query<PaymentRow>(
      `UPDATE payments
          SET status = $1, attempts = attempts + 1, updated_at = NOW()
        WHERE id = $2
          AND status = ANY($3)
          AND expires_at > NOW()
          AND attempts < $4
        RETURNING *`,
      [
        PaymentRecordStatus.PROCESSING,
        payment.id,
        [PaymentRecordStatus.AWAITING_PAYMENT, PaymentRecordStatus.FAILED],
        MAX_ATTEMPTS,
      ]
    );
    if (locked.length === 0) {
      return res.status(409).json(errorResponse('This payment can no longer be completed. Refresh to see its status.'));
    }

    let result;
    try {
      result = await charge(instrument, Number(payment.amount));
    } catch (err) {
      // The gateway itself failed, as opposed to declining. Release the lock as
      // a retryable failure so the customer is not stuck in `processing`.
      console.error('Gateway error:', err);
      const released = await query<PaymentRow>(
        `UPDATE payments SET status = $1, failure_reason = $2, updated_at = NOW()
          WHERE id = $3 AND status = $4 RETURNING *`,
        [
          PaymentRecordStatus.FAILED,
          'The payment could not be processed. You have not been charged.',
          payment.id,
          PaymentRecordStatus.PROCESSING,
        ]
      );
      return res
        .status(502)
        .json({ ...errorResponse('The payment could not be processed. You have not been charged.'), data: released[0] ? toPublicPayment(released[0]) : undefined });
    }

    if (result.ok) {
      const captured = await query<PaymentRow>(
        `UPDATE payments
            SET status = $1, provider_ref = $2, card_brand = $3, card_last4 = $4,
                upi_vpa_masked = $5, failure_reason = NULL, captured_at = NOW(), updated_at = NOW()
          WHERE id = $6 AND status = $7
          RETURNING *`,
        [
          PaymentRecordStatus.CAPTURED,
          result.providerRef,
          result.cardBrand ?? null,
          result.cardLast4 ?? null,
          result.upiVpaMasked ?? null,
          payment.id,
          PaymentRecordStatus.PROCESSING,
        ]
      );

      if (captured.length === 0) {
        // The money was taken, but the row left `processing` underneath us -
        // the order was cancelled mid-charge. Give the money straight back.
        const { refundRef } = await refund(result.providerRef, Number(payment.amount));
        const refunded = await query<PaymentRow>(
          `UPDATE payments
              SET status = $1, provider_ref = $2, refund_ref = $3, card_brand = $4, card_last4 = $5,
                  upi_vpa_masked = $6, captured_at = NOW(), refunded_at = NOW(), updated_at = NOW()
            WHERE id = $7
            RETURNING *`,
          [
            PaymentRecordStatus.REFUNDED,
            result.providerRef,
            refundRef,
            result.cardBrand ?? null,
            result.cardLast4 ?? null,
            result.upiVpaMasked ?? null,
            payment.id,
          ]
        );
        if (refunded[0]) announceRefunded(refunded[0]);
        return res
          .status(409)
          .json(errorResponse('This order was cancelled while you were paying, so the payment has been refunded.'));
      }

      announceCaptured(captured[0]);
      return res.json(successResponse(toPublicPayment(captured[0]), 'Payment successful'));
    }

    const failed = await query<PaymentRow>(
      `UPDATE payments
          SET status = $1, failure_reason = $2, card_brand = $3, card_last4 = $4,
              upi_vpa_masked = $5, updated_at = NOW()
        WHERE id = $6 AND status = $7
        RETURNING *`,
      [
        PaymentRecordStatus.FAILED,
        result.reason,
        result.cardBrand ?? null,
        result.cardLast4 ?? null,
        result.upiVpaMasked ?? null,
        payment.id,
        PaymentRecordStatus.PROCESSING,
      ]
    );
    if (failed[0]) announceFailed(failed[0]);

    // 402 Payment Required: the request was valid, the payment was declined.
    return res.status(402).json({
      ...errorResponse(result.reason),
      data: failed[0] ? toPublicPayment(failed[0]) : undefined,
    });
  } catch (err) {
    console.error('payForOrder error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
