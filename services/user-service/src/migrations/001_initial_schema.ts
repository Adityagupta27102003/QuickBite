import { Migration } from '@quickbite/shared';

/**
 * The schema as it stood when migrations were introduced. Every statement is
 * IF NOT EXISTS because databases created earlier by init.sql already have all
 * of it - for them this only records the baseline.
 */
export const initialSchema: Migration = {
  id: '001_initial_schema',
  sql: `
    CREATE TABLE IF NOT EXISTS users (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name          VARCHAR(100) NOT NULL,
      email         VARCHAR(150) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      phone         VARCHAR(20),
      role          VARCHAR(20) NOT NULL DEFAULT 'customer', -- customer | restaurant_owner | driver
      created_at    TIMESTAMPTZ DEFAULT NOW(),
      updated_at    TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS addresses (
      id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
      label      VARCHAR(50),         -- home, work, other
      street     TEXT NOT NULL,
      city       VARCHAR(100) NOT NULL,
      state      VARCHAR(100),
      pincode    VARCHAR(20) NOT NULL,
      lat        DECIMAL(10, 8),
      lng        DECIMAL(11, 8),
      is_default BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `,
};
