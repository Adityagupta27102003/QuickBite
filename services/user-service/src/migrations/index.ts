import { Migration } from '@quickbite/shared';
import { initialSchema } from './001_initial_schema';
import { passwordResetTokens } from './002_password_reset_tokens';

/**
 * Applied in this order at boot; see packages/shared/src/migrate.ts.
 * Append new migrations - never edit or reorder one that has shipped.
 */
export const migrations: Migration[] = [initialSchema, passwordResetTokens];
