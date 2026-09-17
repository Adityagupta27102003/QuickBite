import pool from './db';
import { PaymentRecordStatus } from '@quickbite/shared';

/**
 * payment-service owns its table and creates it at boot. The DDL is idempotent,
 * so it is safe on every start and needs no separate step when the database
 * volume already exists - which is also why it lives here rather than in
 * infra/postgres/init.sql, which Postgres only runs against an empty volume.
 */

const STATUSES = Object.values(PaymentRecordStatus)
  .map((s) => `'${s}'`)
  .join(', ');

export async function ensureSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS payments (
      id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      -- One payment per order; also what makes order.placed redelivery harmless.
      order_id        UUID NOT NULL UNIQUE,
      user_id         UUID NOT NULL,
      restaurant_id   VARCHAR(100) NOT NULL,
      amount          NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
      currency        CHAR(3) NOT NULL DEFAULT 'INR',
      method          VARCHAR(10) NOT NULL CHECK (method IN ('cod', 'card', 'upi')),
      status          VARCHAR(20) NOT NULL CHECK (status IN (${STATUSES})),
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
  `);
}
