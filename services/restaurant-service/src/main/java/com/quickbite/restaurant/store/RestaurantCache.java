package com.quickbite.restaurant.store;

import java.time.Duration;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Cache keys live here because both the HTTP controllers and the Kafka
 * consumer (which updates ratings) invalidate the same entries.
 */
@Component
public class RestaurantCache {
  public static final Duration LIST_TTL = Duration.ofSeconds(60);
  public static final Duration DETAIL_TTL = Duration.ofSeconds(300);
  public static final Duration MENU_TTL = Duration.ofSeconds(120);
  static final String LIST_VERSION_KEY = "restaurants:list:version";

  private final StringRedisTemplate redis;

  public RestaurantCache(StringRedisTemplate redis) {
    this.redis = redis;
  }

  public static String detailKey(String id) {
    return "restaurant:" + id;
  }

  public static String menuKey(String restaurantId) {
    return "menu:" + restaurantId;
  }

  /**
   * List results are cached per query, keyed off this counter so one write
   * invalidates every cached query without a Redis SCAN. '0' when unset: the
   * first INCR yields 1, so even the first write changes the version.
   */
  public String listVersion() {
    String v = redis.opsForValue().get(LIST_VERSION_KEY);
    return v == null ? "0" : v;
  }

  public void bumpListVersion() {
    redis.opsForValue().increment(LIST_VERSION_KEY);
  }

  /** Drops a restaurant's cached detail and invalidates every cached list. */
  public void invalidateRestaurant(String id) {
    redis.delete(detailKey(id));
    bumpListVersion();
  }

  public void dropMenu(String restaurantId) {
    redis.delete(menuKey(restaurantId));
  }

  public String get(String key) {
    return redis.opsForValue().get(key);
  }

  public void put(String key, String json, Duration ttl) {
    redis.opsForValue().set(key, json, ttl);
  }
}
