package com.quickbite.shared.db;

/** A migration list that is malformed, or a migration that failed to apply. */
public class MigrationException extends RuntimeException {
  public MigrationException(String message) {
    super(message);
  }
}
