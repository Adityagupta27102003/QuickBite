import { describe, it, expect, vi } from 'vitest';
import { runMigrations, validateMigrations, MigrationError, MIGRATION_LOCK_KEY } from '../src/migrate';
import type { Migration } from '../src/migrate';

/**
 * A fake pool whose single client records every statement and treats
 * schema_migrations as an in-memory set, so a test can say which migrations
 * the "database" already has and see exactly what gets run.
 */
function fakePool(alreadyApplied: string[] = [], failOn?: string) {
  const applied = new Set(alreadyApplied);
  const statements: string[] = [];
  const client = {
    query: vi.fn(async (text: string, params?: unknown[]) => {
      const sql = text.trim();
      statements.push(sql);
      if (failOn && sql === failOn) throw new Error('syntax error at or near "OOPS"');
      if (sql.startsWith('SELECT id FROM schema_migrations')) {
        return { rows: [...applied].map((id) => ({ id })) };
      }
      if (sql.startsWith('INSERT INTO schema_migrations')) applied.add(String(params![0]));
      return { rows: [] };
    }),
    release: vi.fn(),
  };
  return { pool: { connect: vi.fn(async () => client) }, client, statements, applied };
}

const M1: Migration = { id: '001_initial', sql: 'CREATE TABLE a ()' };
const M2: Migration = { id: '002_add_b', sql: 'CREATE TABLE b ()' };
const M3: Migration = { id: '003_add_c', sql: 'CREATE TABLE c ()' };

describe('runMigrations', () => {
  it('applies every migration to a fresh database, in order', async () => {
    const { pool, statements, applied } = fakePool();

    const ran = await runMigrations(pool, [M1, M2, M3]);

    expect(ran).toEqual(['001_initial', '002_add_b', '003_add_c']);
    expect(statements.filter((s) => s.startsWith('CREATE TABLE ') && !s.includes('schema_migrations')))
      .toEqual(['CREATE TABLE a ()', 'CREATE TABLE b ()', 'CREATE TABLE c ()']);
    expect([...applied]).toEqual(['001_initial', '002_add_b', '003_add_c']);
  });

  // The whole point: a database that already has data only gets what is new.
  it('only applies migrations the database has not recorded', async () => {
    const { pool, statements } = fakePool(['001_initial', '002_add_b']);

    const ran = await runMigrations(pool, [M1, M2, M3]);

    expect(ran).toEqual(['003_add_c']);
    expect(statements).not.toContain('CREATE TABLE a ()');
    expect(statements).toContain('CREATE TABLE c ()');
  });

  it('does nothing when the database is up to date', async () => {
    const { pool } = fakePool(['001_initial']);
    expect(await runMigrations(pool, [M1])).toEqual([]);
  });

  it('runs each migration inside its own transaction with its record', async () => {
    const { pool, statements } = fakePool();

    await runMigrations(pool, [M1]);

    const begin = statements.indexOf('BEGIN');
    expect(statements.slice(begin, begin + 4)).toEqual([
      'BEGIN',
      'CREATE TABLE a ()',
      'INSERT INTO schema_migrations (id) VALUES ($1)',
      'COMMIT',
    ]);
  });

  it('rolls back a failed migration, stops, and names it', async () => {
    const { pool, statements, applied } = fakePool([], 'CREATE TABLE b ()');

    await expect(runMigrations(pool, [M1, M2, M3])).rejects.toThrow(
      /Migration 002_add_b failed: syntax error/
    );

    expect(statements).toContain('ROLLBACK');
    expect(statements).not.toContain('CREATE TABLE c ()');
    // The one before it is kept; the failed one is not recorded.
    expect([...applied]).toEqual(['001_initial']);
  });

  it('holds an advisory lock for the duration and always releases the client', async () => {
    const { pool, client, statements } = fakePool([], 'CREATE TABLE a ()');

    await expect(runMigrations(pool, [M1])).rejects.toBeInstanceOf(MigrationError);

    expect(client.query).toHaveBeenCalledWith('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    expect(statements.at(-1)).toBe('SELECT pg_advisory_unlock($1)');
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('warns, but still starts, when the database is ahead of this build', async () => {
    const { pool } = fakePool(['001_initial', '009_from_the_future']);

    await expect(runMigrations(pool, [M1])).resolves.toEqual([]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('009_from_the_future'));
  });
});

describe('validateMigrations', () => {
  it('accepts an ordered list of well-formed ids', () => {
    expect(() => validateMigrations([M1, M2, M3])).not.toThrow();
  });

  it('rejects an id without a numeric prefix', () => {
    expect(() => validateMigrations([{ id: 'initial', sql: '' }])).toThrow(/001_short_description/);
  });

  it('rejects a repeated id', () => {
    expect(() => validateMigrations([M1, M1])).toThrow(/used twice/);
  });

  // Out of order would apply a later change before the one it depends on.
  it('rejects a list that is out of order', () => {
    expect(() => validateMigrations([M2, M1])).toThrow(/listed after/);
  });
});
