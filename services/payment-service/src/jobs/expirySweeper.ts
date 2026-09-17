import { PaymentRecordStatus } from '@quickbite/shared';
import { query } from '../config/db';
import { PROCESSING_TIMEOUT_SECONDS, PaymentRow, announceExpired } from '../payments';

/**
 * Periodic cleanup of payments that will never complete on their own.
 *
 * Both sweeps are a single conditional UPDATE ... RETURNING, so running more
 * than one payment-service instance is safe: Postgres gives each row to exactly
 * one of the concurrent UPDATEs, and only that instance announces it.
 */

const SWEEP_INTERVAL_MS = 30_000;

/** Unpaid card/UPI orders past their window -> expired, and the order cancelled. */
export async function sweepExpiredPayments(): Promise<number> {
  const expired = await query<PaymentRow>(
    `UPDATE payments
        SET status = $1, updated_at = NOW()
      WHERE status = ANY($2) AND expires_at < NOW()
      RETURNING *`,
    [PaymentRecordStatus.EXPIRED, [PaymentRecordStatus.AWAITING_PAYMENT, PaymentRecordStatus.FAILED]]
  );
  // order-service consumes payment.expired and cancels the order.
  expired.forEach((row) => announceExpired(row));
  return expired.length;
}

/**
 * A payment stuck in `processing` means the process died between locking the
 * row and recording the outcome. Release it as a retryable failure - otherwise
 * the customer could never pay and the order could never expire.
 */
export async function sweepStuckProcessing(): Promise<number> {
  const released = await query<{ id: string }>(
    `UPDATE payments
        SET status = $1, failure_reason = $2, updated_at = NOW()
      WHERE status = $3 AND updated_at < NOW() - make_interval(secs => $4)
      RETURNING id`,
    [
      PaymentRecordStatus.FAILED,
      'The payment timed out. You have not been charged.',
      PaymentRecordStatus.PROCESSING,
      PROCESSING_TIMEOUT_SECONDS,
    ]
  );
  return released.length;
}

export function startExpirySweeper(): NodeJS.Timeout {
  const run = async () => {
    try {
      const stuck = await sweepStuckProcessing();
      const expired = await sweepExpiredPayments();
      if (stuck || expired) console.log(`payment sweep: ${expired} expired, ${stuck} released from processing`);
    } catch (err) {
      console.error('payment sweep failed:', err);
    }
  };
  const timer = setInterval(run, SWEEP_INTERVAL_MS);
  // Never keep the process alive just for the sweep.
  timer.unref();
  return timer;
}
