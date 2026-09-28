import { Migration } from '@quickbite/shared';
import { initialSchema } from './001_initial_schema';

/**
 * Applied in this order at boot; see packages/shared/src/migrate.ts.
 * Append new migrations - never edit or reorder one that has shipped.
 */
export const migrations: Migration[] = [initialSchema];
