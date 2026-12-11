package com.quickbite.user.migrations;

import com.quickbite.shared.db.Migration;
import java.util.List;

/**
 * Applied in this order at boot. Append new migrations - never edit or reorder
 * one that has shipped. The ids match the ones the Node service recorded, so an
 * existing database is recognised as already migrated.
 */
public final class Migrations {
  private Migrations() {}

  /**
   * The schema as it stood when migrations were introduced. Every statement is
   * IF NOT EXISTS because databases created earlier by init.sql already have all
   * of it - for them this only records the baseline.
   */
  static final Migration INITIAL_SCHEMA = new Migration("001_initial_schema", """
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
      """);

  /**
   * One row per emailed reset link. Only a SHA-256 of the token is stored, so a
   * leaked database backup does not hand out working reset links.
   */
  static final Migration PASSWORD_RESET_TOKENS = new Migration("002_password_reset_tokens", """
      CREATE TABLE password_reset_tokens (
        id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash CHAR(64) NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at    TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX idx_password_reset_tokens_user_id ON password_reset_tokens (user_id);
      """);

  public static final List<Migration> ALL = List.of(INITIAL_SCHEMA, PASSWORD_RESET_TOKENS);
}
