package com.quickbite.tracking.clients;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.http.ServiceHttp;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/** Where the food starts. Cached: every poll needs it and the answer changes about never. */
@Component
public class RestaurantClient {
  private static final Logger log = LoggerFactory.getLogger(RestaurantClient.class);
  /** A restaurant does not move; an hour of staleness costs nothing. */
  private static final Duration CACHE_TTL = Duration.ofHours(1);

  /** {@code name, city, lat|null, lng|null}. */
  public record Location(String name, String city, Double lat, Double lng) {}

  private final String baseUrl = Env.get("RESTAURANT_SERVICE_URL", "http://localhost:3002");
  private final ServiceHttp http;
  private final StringRedisTemplate redis;
  private final ObjectMapper mapper;

  public RestaurantClient(ServiceHttp http, StringRedisTemplate redis, ObjectMapper mapper) {
    this.http = http;
    this.redis = redis;
    this.mapper = mapper;
  }

  public Location location(String restaurantId) {
    String cacheKey = "tracking:restaurant:" + restaurantId;
    try {
      String cached = redis.opsForValue().get(cacheKey);
      if (cached != null) return fromJson(mapper.readTree(cached));
    } catch (Exception e) {
      // fall through and re-fetch
    }

    ServiceHttp.Reply reply;
    try {
      reply = http.get(baseUrl + "/api/v1/restaurants/" + ServiceHttp.segment(restaurantId));
    } catch (RuntimeException e) {
      log.error("restaurant-service unreachable: {}", e.getMessage());
      return null;
    }
    if (!reply.ok()) return null;

    JsonNode data = reply.data();
    JsonNode address = data.path("address");
    Location location = new Location(data.path("name").asText(null), address.path("city").asText(null),
        number(address.get("lat")), number(address.get("lng")));
    try {
      Map<String, Object> json = new LinkedHashMap<>();
      json.put("name", location.name());
      json.put("city", location.city());
      json.put("lat", location.lat());
      json.put("lng", location.lng());
      redis.opsForValue().set(cacheKey, mapper.writeValueAsString(json), CACHE_TTL);
    } catch (Exception ignored) {
      // A cache write failing only costs the next poll a fetch.
    }
    return location;
  }

  private static Location fromJson(JsonNode n) {
    return new Location(n.path("name").asText(null), n.path("city").asText(null), number(n.get("lat")),
        number(n.get("lng")));
  }

  private static Double number(JsonNode n) {
    return n != null && n.isNumber() ? n.asDouble() : null;
  }
}
