/**
 * Versioned schema migrations for the Postgres-backed services.
 *
 * Postgres only runs infra/postgres/init.sql against an empty data volume, so
 * before this existed a schema change never reached a database that already
 * had data in it - every new column had to be ALTERed in by hand. Instead,
 * each service now carries an ordered list of migrations and applies whichever
 * ones its database has not seen yet, every time it boots.
 *
 * Rules for writing one:
 * - Never edit a migration that has shipped. Databases that already ran it
 *   will not run it again; add a new one instead.
 * - Keep the SQL literal. Interpolating an enum or a constant means the
 *   migration silently changes meaning when that value changes later.
 * - Each migration runs in its own transaction, together with the row that
 *   records it, so a failure leaves nothing half-applied.
 *
 * This takes a structural pool type rather than importing `pg`, so the shared
 * package gains no runtime dependency.
 */

export interface Migration {
  /** Sortable and unique, e.g. "001_initial_schema". Recorded once applied. */
  id: string;
  sql: string;
}

interface MigrationClient {
  query(text: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  release(): void;
}

export interface MigrationPool {
  connect(): Promise<MigrationClient>;
}

/**
 * Held while migrating so two replicas booting together cannot both apply the
 * same migration. Advisory locks are per database, and each service has its
 * own, so one constant key is enough.
 */
export const MIGRATION_LOCK_KEY = 72_021_458;

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

/** Refuses a list that is out of order or repeats an id - both are authoring mistakes. */
export function validateMigrations(migrations: Migration[]): void {
  const seen = new Set<string>();
  migrations.forEach((migration, index) => {
    if (!/^\d{3,}_[a-z0-9_]+$/.test(migration.id)) {
      throw new MigrationError(`Migration id "${migration.id}" must look like 001_short_description`);
    }
    if (seen.has(migration.id)) {
      throw new MigrationError(`Migration id "${migration.id}" is used twice`);
    }
    seen.add(migration.id);
    const previous = migrations[index - 1];
    if (previous && previous.id >= migration.id) {
      throw new MigrationError(`Migration "${migration.id}" is listed after "${previous.id}"`);
    }
  });
}

/**
 * Applies every migration the database has not recorded yet, in order.
 * Returns the ids it applied, so boot logs can say what changed.
 */
export async function runMigrations(pool: MigrationPool, migrations: Migration[]): Promise<string[]> {
  validateMigrations(migrations);

  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          id         TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      const { rows } = await client.query('SELECT id FROM schema_migrations');
      const applied = new Set(rows.map((row) => String(row.id)));

      // A database ahead of the code usually means an older build was deployed
      // over a newer one. Worth saying loudly, not worth refusing to start.
      const known = new Set(migrations.map((m) => m.id));
      const unknown = [...applied].filter((id) => !known.has(id));
      if (unknown.length > 0) {
        console.warn(`Database has migrations this build does not know about: ${unknown.join(', ')}`);
      }

      const ran: string[] = [];
      for (const migration of migrations) {
        if (applied.has(migration.id)) continue;
        try {
          await client.query('BEGIN');
          await client.query(migration.sql);
          await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migration.id]);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => undefined);
          const reason = err instanceof Error ? err.message : String(err);
          throw new MigrationError(`Migration ${migration.id} failed: ${reason}`);
        }
        ran.push(migration.id);
      }
      return ran;
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}
