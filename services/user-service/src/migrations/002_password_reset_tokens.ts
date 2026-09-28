import { Migration } from '@quickbite/shared';

/**
 * One row per emailed reset link. Only a SHA-256 of the token is stored, so a
 * leaked database backup does not hand out working reset links; the token
 * itself exists only in the email.
 */
export const passwordResetTokens: Migration = {
  id: '002_password_reset_tokens',
  sql: `
    CREATE TABLE password_reset_tokens (
      id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash CHAR(64) NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at    TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX idx_password_reset_tokens_user_id ON password_reset_tokens (user_id);
  `,
};
