import { KAFKA_TOPICS, OrderStatus, PaymentEvent, PaymentStatus } from '@quickbite/shared';
import { query } from '../config/db';
import { publishEvent } from '../config/kafka';

/**
 * Mirrors payment-service outcomes onto the order. payment-service owns the
 * payment itself; the order only carries the summary the kitchen, the driver
 * and the customer's order page need.
 *
 * Every update is conditional on the state it expects to move from, so a
 * redelivered or out-of-order event matches nothing instead of, say, turning a
 * refunded order back into a paid one.
 */

function parse(raw: string): PaymentEvent | null {
  try {
    const event = JSON.parse(raw) as PaymentEvent;
    return event?.orderId ? event : null;
  } catch {
    console.error('Discarding unparseable payment event');
    return null;
  }
}

async function setPaymentStatus(orderId: string, to: PaymentStatus, from: PaymentStatus[]): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `UPDATE orders SET payment_status = $1, updated_at = NOW()
      WHERE id = $2 AND payment_status = ANY($3)
      RETURNING id`,
    [to, orderId, from]
  );
  return rows.length > 0;
}

/** payment.succeeded -> paid. A retry after a failure also lands here. */
export async function handlePaymentSucceeded(raw: string): Promise<boolean> {
  const event = parse(raw);
  if (!event) return false;
  return setPaymentStatus(event.orderId, PaymentStatus.PAID, [PaymentStatus.PENDING, PaymentStatus.FAILED]);
}

/** payment.failed -> failed. Still retryable; a later success moves it to paid. */
export async function handlePaymentFailed(raw: string): Promise<boolean> {
  const event = parse(raw);
  if (!event) return false;
  return setPaymentStatus(event.orderId, PaymentStatus.FAILED, [PaymentStatus.PENDING]);
}

/** payment.refunded -> refunded. Only money that was actually paid can come back. */
export async function handlePaymentRefunded(raw: string): Promise<boolean> {
  const event = parse(raw);
  if (!event) return false;
  return setPaymentStatus(event.orderId, PaymentStatus.REFUNDED, [PaymentStatus.PAID]);
}

/**
 * payment.expired -> the customer never paid, so cancel the order.
 *
 * Guarded on the order still being pending: if the restaurant somehow moved it
 * on, cancelling underneath them would be worse than a late payment. The
 * customer's notification comes from payment-service, which knows why.
 */
export async function handlePaymentExpired(raw: string): Promise<boolean> {
  const event = parse(raw);
  if (!event) return false;

  const cancelled = await query<{ id: string; user_id: string; restaurant_id: string }>(
    `UPDATE orders
        SET status = $1, payment_status = $2, updated_at = NOW()
      WHERE id = $3 AND status = $4 AND payment_status = ANY($5)
      RETURNING id, user_id, restaurant_id`,
    [
      OrderStatus.CANCELLED,
      PaymentStatus.FAILED,
      event.orderId,
      OrderStatus.PENDING,
      [PaymentStatus.PENDING, PaymentStatus.FAILED],
    ]
  );
  if (cancelled.length === 0) return false;

  const order = cancelled[0];
  publishEvent(KAFKA_TOPICS.ORDER_CANCELLED, {
    orderId: order.id,
    userId: order.user_id,
    restaurantId: order.restaurant_id,
    status: OrderStatus.CANCELLED,
    timestamp: new Date().toISOString(),
  }).catch((err) => console.error('Kafka publish error:', err));

  return true;
}

export const PAYMENT_TOPIC_HANDLERS: Record<string, (raw: string) => Promise<boolean>> = {
  [KAFKA_TOPICS.PAYMENT_SUCCEEDED]: handlePaymentSucceeded,
  [KAFKA_TOPICS.PAYMENT_FAILED]: handlePaymentFailed,
  [KAFKA_TOPICS.PAYMENT_REFUNDED]: handlePaymentRefunded,
  [KAFKA_TOPICS.PAYMENT_EXPIRED]: handlePaymentExpired,
};
