package com.quickbite.notification.store;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.db.Db;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Notifications in Redis: each one under its own key with a 30-day TTL, a
 * per-user list of ids (newest first, capped at 100) and an unread counter.
 */
@Component
public class NotificationStore {
  static final int MAX_PER_USER = 100;
  static final Duration TTL = Duration.ofDays(30);
  private static final TypeReference<LinkedHashMap<String, Object>> MAP = new TypeReference<>() {};

  public record Page(List<Map<String, Object>> data, long total) {}

  private final StringRedisTemplate redis;
  private final ObjectMapper mapper;

  public NotificationStore(StringRedisTemplate redis, ObjectMapper mapper) {
    this.redis = redis;
    this.mapper = mapper;
  }

  static String notifKey(String id) {
    return "notification:" + id;
  }

  static String userListKey(String userId) {
    return "notifications:" + userId;
  }

  static String unreadKey(String userId) {
    return "notifications:unread:" + userId;
  }

  /** Stores the event as a notification: its own fields, plus id, read and createdAt. */
  public Map<String, Object> save(Map<String, Object> input) {
    Map<String, Object> notification = new LinkedHashMap<>(input);
    notification.put("id", UUID.randomUUID().toString());
    notification.put("read", false);
    notification.put("createdAt", Db.iso(Instant.now()));
    String userId = String.valueOf(input.get("userId"));

    String id = (String) notification.get("id");
    redis.opsForValue().set(notifKey(id), json(notification), TTL);
    redis.opsForList().leftPush(userListKey(userId), id);
    redis.opsForList().trim(userListKey(userId), 0, MAX_PER_USER - 1);
    redis.opsForValue().increment(unreadKey(userId));
    return notification;
  }

  public Page list(String userId, int page, int limit) {
    long start = (long) (page - 1) * limit;
    long end = start + limit - 1;
    List<String> ids = redis.opsForList().range(userListKey(userId), start, end);
    Long total = redis.opsForList().size(userListKey(userId));
    long count = total == null ? 0 : total;
    if (ids == null || ids.isEmpty()) return new Page(List.of(), count);

    List<String> raw = redis.opsForValue().multiGet(ids.stream().map(NotificationStore::notifKey).toList());
    List<Map<String, Object>> data = new ArrayList<>();
    if (raw != null) {
      for (String r : raw) {
        if (r != null) data.add(parse(r));
      }
    }
    return new Page(data, count);
  }

  /** Marks one of the user's notifications read; null if it is not theirs or not there. */
  public Map<String, Object> markAsRead(String userId, String id) {
    String raw = redis.opsForValue().get(notifKey(id));
    if (raw == null) return null;
    Map<String, Object> notification = parse(raw);
    if (!Objects.equals(notification.get("userId"), userId)) return null;
    if (Boolean.TRUE.equals(notification.get("read"))) return notification;

    notification.put("read", true);
    redis.opsForValue().set(notifKey(id), json(notification), TTL);
    redis.opsForValue().decrement(unreadKey(userId));
    return notification;
  }

  public long unreadCount(String userId) {
    String count = redis.opsForValue().get(unreadKey(userId));
    if (count == null || count.isEmpty()) return 0;
    try {
      return Long.parseLong(count.strip());
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  private Map<String, Object> parse(String raw) {
    try {
      return mapper.readValue(raw, MAP);
    } catch (Exception e) {
      throw new IllegalStateException("Corrupt notification", e);
    }
  }

  private String json(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
