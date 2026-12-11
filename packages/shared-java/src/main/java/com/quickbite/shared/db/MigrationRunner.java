package com.quickbite.shared.db;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Versioned schema migrations for the Postgres-backed services.
 *
 * Postgres only runs infra/postgres/init.sql against an empty data volume, so a
 * schema change would otherwise never reach a database that already holds data.
 * Each service carries an ordered list of migrations and applies whichever ones
 * its database has not seen yet, every time it boots.
 *
 * This is a straight port of the Node runner - same {@code schema_migrations}
 * table, same ids, same advisory-lock key - so a database the Node services
 * migrated is recognised as up to date and nothing runs twice.
 *
 * Rules: never edit a migration that has shipped (add a new one); keep the SQL
 * literal; each migration runs in its own transaction together with the row
 * that records it, so a failure leaves nothing half-applied.
 */
public final class MigrationRunner {
  /**
   * Held while migrating so two replicas booting together cannot both apply the
   * same migration. Advisory locks are per database and each service has its
   * own, so one constant key is enough.
   */
  public static final long MIGRATION_LOCK_KEY = 72_021_458L;

  private static final Logger log = LoggerFactory.getLogger(MigrationRunner.class);
  private static final Pattern ID = Pattern.compile("^\\d{3,}_[a-z0-9_]+$");

  private MigrationRunner() {}

  /** Refuses a list that is out of order or repeats an id - both are authoring mistakes. */
  public static void validate(List<Migration> migrations) {
    Set<String> seen = new HashSet<>();
    for (int i = 0; i < migrations.size(); i++) {
      Migration migration = migrations.get(i);
      if (!ID.matcher(migration.id()).matches()) {
        throw new MigrationException("Migration id \"" + migration.id() + "\" must look like 001_short_description");
      }
      if (!seen.add(migration.id())) {
        throw new MigrationException("Migration id \"" + migration.id() + "\" is used twice");
      }
      if (i > 0 && migrations.get(i - 1).id().compareTo(migration.id()) >= 0) {
        throw new MigrationException(
            "Migration \"" + migration.id() + "\" is listed after \"" + migrations.get(i - 1).id() + "\"");
      }
    }
  }

  /** Applies every migration the database has not recorded yet, in order. Returns the ids applied. */
  public static List<String> run(DataSource dataSource, List<Migration> migrations) {
    validate(migrations);
    try (Connection connection = dataSource.getConnection()) {
      try (PreparedStatement lock = connection.prepareStatement("SELECT pg_advisory_lock(?)")) {
        lock.setLong(1, MIGRATION_LOCK_KEY);
        lock.execute();
      }
      try {
        return applyPending(connection, migrations);
      } finally {
        try (PreparedStatement unlock = connection.prepareStatement("SELECT pg_advisory_unlock(?)")) {
          unlock.setLong(1, MIGRATION_LOCK_KEY);
          unlock.execute();
        } catch (SQLException ignored) {
          // Closing the connection releases the lock anyway.
        }
      }
    } catch (SQLException e) {
      throw new MigrationException("Could not run migrations: " + e.getMessage());
    }
  }

  private static List<String> applyPending(Connection connection, List<Migration> migrations) throws SQLException {
    try (Statement statement = connection.createStatement()) {
      statement.execute("""
          CREATE TABLE IF NOT EXISTS schema_migrations (
            id         TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )""");
    }

    Set<String> applied = new HashSet<>();
    try (Statement statement = connection.createStatement();
         ResultSet rows = statement.executeQuery("SELECT id FROM schema_migrations")) {
      while (rows.next()) applied.add(rows.getString(1));
    }

    // A database ahead of the code usually means an older build was deployed
    // over a newer one. Worth saying loudly, not worth refusing to start.
    Set<String> known = new HashSet<>();
    migrations.forEach(m -> known.add(m.id()));
    List<String> unknown = applied.stream().filter(id -> !known.contains(id)).sorted().toList();
    if (!unknown.isEmpty()) {
      log.warn("Database has migrations this build does not know about: {}", String.join(", ", unknown));
    }

    List<String> ran = new ArrayList<>();
    boolean autoCommit = connection.getAutoCommit();
    connection.setAutoCommit(false);
    try {
      for (Migration migration : migrations) {
        if (applied.contains(migration.id())) continue;
        try (Statement statement = connection.createStatement();
             PreparedStatement record = connection.prepareStatement("INSERT INTO schema_migrations (id) VALUES (?)")) {
          statement.execute(migration.sql());
          record.setString(1, migration.id());
          record.executeUpdate();
          connection.commit();
        } catch (SQLException e) {
          connection.rollback();
          throw new MigrationException("Migration " + migration.id() + " failed: " + e.getMessage());
        }
        ran.add(migration.id());
      }
    } finally {
      connection.setAutoCommit(autoCommit);
    }
    return ran;
  }
}
