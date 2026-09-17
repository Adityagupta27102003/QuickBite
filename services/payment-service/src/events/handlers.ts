import {
  OrderPlacedEvent,
  OrderStatusChangedEvent,
  PaymentMethod,
  PaymentRecordStatus,
} from '@quickbite/shared';
import { query } from '../config/db';
import { refund } from '../gateway/simulatedGateway';
import {
  PAYMENT_WINDOW_MINUTES,
  PaymentRow,
  announceCaptured,
  announceRefunded,
} from '../payments';

/**
 * Kafka consumers for the order lifecycle. Every handler is idempotent: Kafka
 * delivers at least once, so each state change is a conditional UPDATE (or an
 * INSERT that ignores a conflict) that simply matches nothing the second time.
 */

function parse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    console.error('Discarding unparseable event');
    return null;
  }
}

const METHODS = new Set<string>(Object.values(PaymentMethod));

/** order.placed -> open a payment record for the order. */
export async function handleOrderPlaced(raw: string): Promise<'created' | 'duplicate' | 'ignored'> {
  const event = parse<OrderPlacedEvent>(raw);
  if (!event?.orderId || !event.userId || !event.restaurantId || typeof event.totalAmount !== 'number') {
    return 'ignored';
  }
  if (event.totalAmount < 0) return 'ignored';

  // Events from before payments existed carry no method; they were all cash.
  const method = METHODS.has(event.paymentMethod) ? event.paymentMethod : PaymentMethod.COD;
  const isCash = method === PaymentMethod.COD;

  const rows = await query<{ id: string }>(
    `INSERT INTO payments (order_id, user_id, restaurant_id, amount, method, status, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6,
             CASE WHEN $7::boolean THEN NULL ELSE NOW() + make_interval(mins => $8) END)
     ON CONFLICT (order_id) DO NOTHING
     RETURNING id`,
    [
      event.orderId,
      event.userId,
      event.restaurantId,
      event.totalAmount,
      method,
      isCash ? PaymentRecordStatus.COD_PENDING : PaymentRecordStatus.AWAITING_PAYMENT,
      isCash,
      PAYMENT_WINDOW_MINUTES,
    ]
  );

  return rows.length > 0 ? 'created' : 'duplicate';
}

/** order.delivered -> cash on delivery has now been collected. */
export async function handleOrderDelivered(raw: string): Promise<'captured' | 'noop' | 'ignored'> {
  const event = parse<OrderStatusChangedEvent>(raw);
  if (!event?.orderId) return 'ignored';

  const rows = await query<PaymentRow>(
    `UPDATE payments
        SET status = $1, captured_at = NOW(), updated_at = NOW()
      WHERE order_id = $2 AND status = $3
      RETURNING *`,
    [PaymentRecordStatus.CAPTURED, event.orderId, PaymentRecordStatus.COD_PENDING]
  );
  if (rows.length === 0) return 'noop';

  // The customer already got a "delivered" notification; a second one saying
  // their cash was received would just be noise.
  announceCaptured(rows[0], { notifyCustomer: false });
  return 'captured';
}

/**
 * order.cancelled -> refund money that was taken, or close out a payment that
 * never moved any.
 */
export async function handleOrderCancelled(
  raw: string
): Promise<'refunded' | 'cancelled' | 'noop' | 'ignored'> {
  const event = parse<OrderStatusChangedEvent>(raw);
  if (!event?.orderId) return 'ignored';

  // Only an online payment that was actually captured has money to return.
  // A cash order is never captured before delivery, and a delivered order
  // cannot be cancelled, so cash never reaches this branch.
  const captured = await query<PaymentRow>(
    `SELECT * FROM payments WHERE order_id = $1 AND status = $2 AND method <> $3`,
    [event.orderId, PaymentRecordStatus.CAPTURED, PaymentMethod.COD]
  );

  if (captured.length > 0) {
    const payment = captured[0];
    const { refundRef } = await refund(payment.provider_ref, Number(payment.amount));
    // Conditional on still being captured, so a redelivered event cannot
    // refund twice.
    const refunded = await query<PaymentRow>(
      `UPDATE payments
          SET status = $1, refund_ref = $2, refunded_at = NOW(), updated_at = NOW()
        WHERE id = $3 AND status = $4
        RETURNING *`,
      [PaymentRecordStatus.REFUNDED, refundRef, payment.id, PaymentRecordStatus.CAPTURED]
    );
    if (refunded.length === 0) return 'noop';
    announceRefunded(refunded[0]);
    return 'refunded';
  }

  // Includes PROCESSING: if a charge is mid-flight when the order is
  // cancelled, the pay handler sees the row is no longer processing when it
  // tries to record the capture, and refunds instead.
  const closed = await query<{ id: string }>(
    `UPDATE payments
        SET status = $1, updated_at = NOW()
      WHERE order_id = $2 AND status = ANY($3)
      RETURNING id`,
    [
      PaymentRecordStatus.CANCELLED,
      event.orderId,
      [
        PaymentRecordStatus.AWAITING_PAYMENT,
        PaymentRecordStatus.FAILED,
        PaymentRecordStatus.PROCESSING,
        PaymentRecordStatus.COD_PENDING,
      ],
    ]
  );
  return closed.length > 0 ? 'cancelled' : 'noop';
}
