package com.quickbite.payment.migrations;

import com.quickbite.shared.db.Migration;
import java.util.List;

/**
 * Applied in this order at boot. Append new migrations - never edit or reorder
 * one that has shipped. The ids match the ones the Node service recorded.
 */
public final class Migrations {
  private Migrations() {}

  /**
   * The payments table. Idempotent, so databases that already have it only
   * record the baseline. The status list is written out rather than derived:
   * a migration has to mean the same thing forever.
   */
  static final Migration INITIAL_SCHEMA = new Migration("001_initial_schema", """
      CREATE TABLE IF NOT EXISTS payments (
        id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        -- One payment per order; also what makes order.placed redelivery harmless.
        order_id        UUID NOT NULL UNIQUE,
        user_id         UUID NOT NULL,
        restaurant_id   VARCHAR(100) NOT NULL,
        amount          NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
        currency        CHAR(3) NOT NULL DEFAULT 'INR',
        method          VARCHAR(10) NOT NULL CHECK (method IN ('cod', 'card', 'upi')),
        status          VARCHAR(20) NOT NULL CHECK (status IN (
                          'awaiting_payment', 'processing', 'captured', 'failed',
                          'expired', 'refunded', 'cod_pending', 'cancelled')),
        provider        VARCHAR(20) NOT NULL DEFAULT 'simulated',
        provider_ref    VARCHAR(64),
        refund_ref      VARCHAR(64),
        -- Only the brand and last four digits of a card are ever stored.
        card_brand      VARCHAR(20),
        card_last4      CHAR(4),
        upi_vpa_masked  VARCHAR(64),
        failure_reason  TEXT,
        attempts        SMALLINT NOT NULL DEFAULT 0,
        expires_at      TIMESTAMPTZ,
        captured_at     TIMESTAMPTZ,
        refunded_at     TIMESTAMPTZ,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments (user_id);

      -- The expiry sweep only ever looks at unpaid rows, so index just those.
      CREATE INDEX IF NOT EXISTS idx_payments_unpaid_expiry
        ON payments (expires_at) WHERE status IN ('awaiting_payment', 'failed');

      CREATE INDEX IF NOT EXISTS idx_payments_processing
        ON payments (updated_at) WHERE status = 'processing';
      """);

  public static final List<Migration> ALL = List.of(INITIAL_SCHEMA);
}
