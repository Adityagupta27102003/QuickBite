package com.quickbite.shared.db;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.sql.Array;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import org.postgresql.util.PGobject;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A thin layer over JdbcTemplate that keeps the SQL exactly as written.
 *
 * Plain SQL is deliberate: the correctness of this system rests on statements
 * like {@code UPDATE orders ... WHERE id = ? AND status = 'ready'}, where the
 * condition and the write are one atomic step. An ORM that loads an entity,
 * changes it and saves it back would quietly turn that into check-then-act.
 *
 * Rows come back as ordered maps with the same JSON shape node-postgres gave
 * the frontend: DECIMAL as a number, timestamps as ISO strings, json/jsonb
 * columns (including {@code json_agg}) as parsed JSON.
 */
public class Db {
  private static final DateTimeFormatter ISO_MILLIS =
      DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

  private final JdbcTemplate jdbc;
  private final TransactionTemplate transactions;
  private final ObjectMapper mapper;

  public Db(JdbcTemplate jdbc, TransactionTemplate transactions, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.transactions = transactions;
    this.mapper = mapper;
  }

  /** Runs a statement that returns rows: SELECT, or INSERT/UPDATE/DELETE ... RETURNING. */
  public List<Map<String, Object>> query(String sql, Object... params) {
    List<Map<String, Object>> rows = jdbc.queryForList(sql, bind(params));
    List<Map<String, Object>> converted = new ArrayList<>(rows.size());
    for (Map<String, Object> row : rows) {
      Map<String, Object> out = new LinkedHashMap<>();
      row.forEach((column, value) -> out.put(column, convert(value)));
      converted.add(out);
    }
    return converted;
  }

  public Optional<Map<String, Object>> one(String sql, Object... params) {
    List<Map<String, Object>> rows = query(sql, params);
    return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
  }

  /** Runs a statement with no result set and returns the affected row count. */
  public int update(String sql, Object... params) {
    return jdbc.update(sql, bind(params));
  }

  /**
   * Runs {@code work} in one database transaction: everything it does through
   * this Db commits together, or - if it throws - rolls back together.
   */
  public <T> T transaction(Supplier<T> work) {
    return transactions.execute(status -> work.get());
  }

  /**
   * Like {@link #transaction(Supplier)}, but hands the work its transaction so a
   * "nothing matched, answer 4xx" branch can call {@code setRollbackOnly()} and
   * return normally instead of throwing.
   */
  public <T> T transaction(TransactionCallback<T> work) {
    return transactions.execute(work);
  }

  /** Arrays become Postgres text[] (for {@code = ANY(?)}), enums their wire value, objects JSON. */
  private Object[] bind(Object[] params) {
    Object[] bound = new Object[params.length];
    for (int i = 0; i < params.length; i++) {
      Object p = params[i];
      if (p instanceof Collection<?> c) {
        bound[i] = c.stream().map(String::valueOf).toArray(String[]::new);
      } else if (p instanceof Enum<?> e) {
        bound[i] = e.toString();
      } else if (p instanceof JsonNode || p instanceof Map<?, ?>) {
        bound[i] = toJson(p);
      } else {
        bound[i] = p;
      }
    }
    return bound;
  }

  private String toJson(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JsonProcessingException e) {
      throw new IllegalArgumentException("Cannot serialise query parameter", e);
    }
  }

  private Object convert(Object value) {
    if (value == null) return null;
    if (value instanceof BigDecimal d) return d.doubleValue();
    if (value instanceof Timestamp t) return iso(t.toInstant());
    if (value instanceof OffsetDateTime o) return iso(o.toInstant());
    if (value instanceof Instant i) return iso(i);
    if (value instanceof UUID u) return u.toString();
    if (value instanceof Short s) return s.intValue();
    if (value instanceof PGobject pg) {
      if (pg.getValue() == null) return null;
      String type = pg.getType();
      if ("json".equals(type) || "jsonb".equals(type)) {
        try {
          return mapper.readTree(pg.getValue());
        } catch (JsonProcessingException e) {
          return pg.getValue();
        }
      }
      return pg.getValue();
    }
    if (value instanceof Array array) {
      try {
        Object[] items = (Object[]) array.getArray();
        List<Object> list = new ArrayList<>(items.length);
        for (Object item : items) list.add(convert(item));
        return list;
      } catch (SQLException e) {
        throw new IllegalStateException(e);
      }
    }
    return value;
  }

  /** ISO-8601 with milliseconds and a Z, exactly what JavaScript's Date#toISOString gives. */
  public static String iso(Instant instant) {
    return ISO_MILLIS.format(instant);
  }
}
