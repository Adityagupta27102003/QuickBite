import {
  KAFKA_TOPICS,
  PaymentEvent,
  PaymentMethod,
  PaymentRecordStatus,
} from '@quickbite/shared';
import { publishEvent } from './config/kafka';

/** How long a card/UPI order can wait for payment before it is cancelled. */
export const PAYMENT_WINDOW_MINUTES = Number(process.env.PAYMENT_WINDOW_MINUTES) || 15;

/** Failed attempts allowed before the payment stops accepting retries. */
export const MAX_ATTEMPTS = 5;

/**
 * A charge left in `processing` this long means the process died mid-payment.
 * The simulated charge is synchronous and in-process, so nothing was captured.
 */
export const PROCESSING_TIMEOUT_SECONDS = 120;

export interface PaymentRow {
  id: string;
  order_id: string;
  user_id: string;
  restaurant_id: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentRecordStatus;
  provider: string;
  provider_ref: string | null;
  refund_ref: string | null;
  card_brand: string | null;
  card_last4: string | null;
  upi_vpa_masked: string | null;
  failure_reason: string | null;
  attempts: number;
  expires_at: string | null;
  captured_at: string | null;
  refunded_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * The shape returned to the customer. Internal references (provider and refund
 * ids, restaurant id) stay server-side.
 */
export function toPublicPayment(row: PaymentRow) {
  return {
    id: row.id,
    orderId: row.order_id,
    amount: Number(row.amount),
    currency: row.currency,
    method: row.method,
    status: row.status,
    cardBrand: row.card_brand,
    cardLast4: row.card_last4,
    upiVpaMasked: row.upi_vpa_masked,
    failureReason: row.failure_reason,
    attempts: row.attempts,
    attemptsRemaining: Math.max(0, MAX_ATTEMPTS - row.attempts),
    expiresAt: row.expires_at,
    capturedAt: row.captured_at,
    refundedAt: row.refunded_at,
    createdAt: row.created_at,
    testMode: row.provider === 'simulated',
  };
}

/** "Visa •••• 1111", "UPI su***@quickbite", or "cash". */
export function describeInstrument(row: Pick<PaymentRow, 'method' | 'card_brand' | 'card_last4' | 'upi_vpa_masked'>) {
  if (row.method === PaymentMethod.CARD && row.card_last4) {
    return `${row.card_brand ?? 'Card'} •••• ${row.card_last4}`;
  }
  if (row.method === PaymentMethod.UPI && row.upi_vpa_masked) return `UPI ${row.upi_vpa_masked}`;
  if (row.method === PaymentMethod.COD) return 'cash';
  return row.method.toUpperCase();
}

export function formatAmount(amount: number | string): string {
  return `₹${Number(amount).toFixed(2).replace(/\.00$/, '')}`;
}

function eventFor(row: PaymentRow, reason?: string): PaymentEvent {
  return {
    paymentId: row.id,
    orderId: row.order_id,
    userId: row.user_id,
    restaurantId: row.restaurant_id,
    amount: Number(row.amount),
    method: row.method,
    ...(reason ? { reason } : {}),
    timestamp: new Date().toISOString(),
  };
}

function notify(row: PaymentRow, title: string, message: string) {
  return publishEvent(KAFKA_TOPICS.NOTIFICATION_SEND, {
    userId: row.user_id,
    type: 'payment',
    title,
    message,
    metadata: { orderId: row.order_id, paymentId: row.id, status: row.status },
    timestamp: new Date().toISOString(),
  });
}

/**
 * Publishing never blocks or fails the operation that triggered it: the
 * database row is already the source of truth, and a dropped event is a far
 * smaller problem than reporting a successful payment as failed.
 */
function fireAndForget(promise: Promise<unknown>) {
  promise.catch((err) => console.error('Kafka publish error:', err));
}

export function announceCaptured(row: PaymentRow, { notifyCustomer = true } = {}) {
  fireAndForget(publishEvent(KAFKA_TOPICS.PAYMENT_SUCCEEDED, eventFor(row)));
  if (notifyCustomer) {
    fireAndForget(
      notify(row, 'Payment received', `${formatAmount(row.amount)} paid with ${describeInstrument(row)}.`)
    );
  }
}

export function announceFailed(row: PaymentRow) {
  const reason = row.failure_reason ?? 'The payment was declined.';
  fireAndForget(publishEvent(KAFKA_TOPICS.PAYMENT_FAILED, eventFor(row, reason)));
  const remaining = MAX_ATTEMPTS - row.attempts;
  fireAndForget(
    notify(
      row,
      'Payment failed',
      remaining > 0 ? `${reason} You can try again.` : `${reason} No attempts remain for this order.`
    )
  );
}

export function announceRefunded(row: PaymentRow) {
  fireAndForget(publishEvent(KAFKA_TOPICS.PAYMENT_REFUNDED, eventFor(row)));
  fireAndForget(
    notify(
      row,
      'Refund issued',
      `${formatAmount(row.amount)} is on its way back to your ${describeInstrument(row)}.`
    )
  );
}

export function announceExpired(row: PaymentRow) {
  fireAndForget(publishEvent(KAFKA_TOPICS.PAYMENT_EXPIRED, eventFor(row)));
  fireAndForget(
    notify(
      row,
      'Order cancelled',
      `Payment wasn't completed within ${PAYMENT_WINDOW_MINUTES} minutes, so the order was cancelled. You have not been charged.`
    )
  );
}
