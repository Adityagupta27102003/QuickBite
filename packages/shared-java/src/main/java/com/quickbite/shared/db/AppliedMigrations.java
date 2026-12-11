package com.quickbite.shared.db;

import java.util.List;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Proof that migrations ran. Declared as a bean that the {@link Db} bean depends
 * on, so the schema is current before any repository - or the web server - can
 * touch the database.
 */
public record AppliedMigrations(List<String> ids) {
  private static final Logger log = LoggerFactory.getLogger(AppliedMigrations.class);

  public static AppliedMigrations run(DataSource dataSource, List<Migration> migrations) {
    List<String> applied = MigrationRunner.run(dataSource, migrations);
    log.info("✅ Schema up to date{}", applied.isEmpty() ? "" : " (applied " + String.join(", ", applied) + ")");
    return new AppliedMigrations(applied);
  }
}
