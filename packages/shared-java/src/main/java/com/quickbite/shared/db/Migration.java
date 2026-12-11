package com.quickbite.shared.db;

/**
 * One versioned schema change.
 *
 * @param id  sortable and unique, e.g. "001_initial_schema"; recorded once applied
 * @param sql literal SQL - never interpolate a constant, or the migration silently
 *            changes meaning when that constant changes later
 */
public record Migration(String id, String sql) {}
