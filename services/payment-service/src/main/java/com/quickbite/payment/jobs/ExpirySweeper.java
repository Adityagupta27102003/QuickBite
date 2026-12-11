package com.quickbite.payment.jobs;

import com.quickbite.payment.Payments;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.model.PaymentRecordStatus;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Periodic cleanup of payments that will never complete on their own. Both
 * sweeps are one conditional UPDATE ... RETURNING, so several instances are
 * safe: Postgres gives each row to exactly one of them, and only it announces.
 */
@Component
public class ExpirySweeper {
  private static final Logger log = LoggerFactory.getLogger(ExpirySweeper.class);

  private final Db db;
  private final Payments payments;

  public ExpirySweeper(Db db, Payments payments) {
    this.db = db;
    this.payments = payments;
  }

  @Scheduled(initialDelay = 30_000, fixedDelay = 30_000)
  public void run() {
    try {
      int stuck = sweepStuckProcessing();
      int expired = sweepExpiredPayments();
      if (stuck > 0 || expired > 0) {
        log.info("payment sweep: {} expired, {} released from processing", expired, stuck);
      }
    } catch (Exception e) {
      log.error("payment sweep failed: {}", e.toString());
    }
  }

  /** Unpaid card/UPI orders past their window -> expired; order-service then cancels the order. */
  public int sweepExpiredPayments() {
    List<Map<String, Object>> expired = db.query("""
        UPDATE payments
           SET status = ?, updated_at = NOW()
         WHERE status = ANY(?) AND expires_at < NOW()
         RETURNING *""",
        PaymentRecordStatus.EXPIRED, List.of(PaymentRecordStatus.AWAITING_PAYMENT, PaymentRecordStatus.FAILED));
    expired.forEach(payments::announceExpired);
    return expired.size();
  }

  /**
   * A payment stuck in processing means the process died between locking the
   * row and recording the outcome. Release it as a retryable failure -
   * otherwise the customer could never pay and the order could never expire.
   */
  public int sweepStuckProcessing() {
    return db.query("""
        UPDATE payments
           SET status = ?, failure_reason = ?, updated_at = NOW()
         WHERE status = ? AND updated_at < NOW() - make_interval(secs => ?)
         RETURNING id""",
        PaymentRecordStatus.FAILED, "The payment timed out. You have not been charged.",
        PaymentRecordStatus.PROCESSING, Payments.PROCESSING_TIMEOUT_SECONDS).size();
  }
}
