package com.quickbite.tracking.store;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.geo.LatLng;
import com.quickbite.shared.util.Js;
import com.quickbite.tracking.config.TrackingSettings;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Where a delivery's positions live.
 *
 * Redis, not Postgres, and with a TTL: a driver's location is only meaningful
 * while the food is in transit, and nobody should be able to reconstruct where
 * a courier went last Tuesday. The TTL is also the cleanup.
 *
 * A position is kept as the JSON map it is stored as
 * ({@code lat, lng, heading, speedKph, accuracyM, source, recordedAt}).
 */
@Component
public class PositionStore {
  /** Index of running simulations, so the ticker does not scan the keyspace. */
  static final String SIM_INDEX = "tracking:sim:active";
  private static final TypeReference<LinkedHashMap<String, Object>> MAP = new TypeReference<>() {};

  /** A simulated courier's trip, as stored under {@code tracking:sim:<orderId>}. */
  public record Simulation(String orderId, String userId, String driverId, LatLng from, LatLng to,
      String startedAt, double durationMs) {}

  private final StringRedisTemplate redis;
  private final ObjectMapper mapper;

  public PositionStore(StringRedisTemplate redis, ObjectMapper mapper) {
    this.redis = redis;
    this.mapper = mapper;
  }

  static String positionKey(String orderId) {
    return "tracking:position:" + orderId;
  }

  static String trailKey(String orderId) {
    return "tracking:trail:" + orderId;
  }

  static String simKey(String orderId) {
    return "tracking:sim:" + orderId;
  }

  private static Duration ttl() {
    return Duration.ofSeconds(TrackingSettings.ttlSeconds());
  }

  public void savePosition(String orderId, Map<String, Object> position) {
    redis.opsForValue().set(positionKey(orderId), json(position), ttl());
    // The trail is newest-first so the cap trims the oldest; readers reverse it.
    String point = Js.numberToString(num(position.get("lat"))) + "," + Js.numberToString(num(position.get("lng")));
    redis.opsForList().leftPush(trailKey(orderId), point);
    redis.opsForList().trim(trailKey(orderId), 0, TrackingSettings.TRAIL_MAX_POINTS - 1);
    redis.expire(trailKey(orderId), ttl());
  }

  public Map<String, Object> getPosition(String orderId) {
    String raw = redis.opsForValue().get(positionKey(orderId));
    if (raw == null) return null;
    try {
      return mapper.readValue(raw, MAP);
    } catch (Exception e) {
      return null;
    }
  }

  /** Oldest fix first, which is the order a polyline wants. */
  public List<LatLng> getTrail(String orderId) {
    List<String> raw = redis.opsForList().range(trailKey(orderId), 0, TrackingSettings.TRAIL_MAX_POINTS - 1);
    List<LatLng> points = new ArrayList<>();
    if (raw == null) return points;
    for (String entry : raw) {
      String[] parts = entry.split(",", -1);
      try {
        double lat = Double.parseDouble(parts[0]);
        double lng = Double.parseDouble(parts.length > 1 ? parts[1] : "x");
        if (Double.isFinite(lat) && Double.isFinite(lng)) points.add(new LatLng(lat, lng));
      } catch (NumberFormatException ignored) {
        // Not a point; skipped, as Number() -> NaN was.
      }
    }
    Collections.reverse(points);
    return points;
  }

  /** Drops everything about a delivery - used when it is delivered or cancelled. */
  public void clearTracking(String orderId) {
    redis.delete(List.of(positionKey(orderId), trailKey(orderId), simKey(orderId)));
    redis.opsForSet().remove(SIM_INDEX, orderId);
  }

  // ─── Simulated courier ────────────────────────────────────────────

  public void startSimulation(Simulation state) {
    redis.opsForValue().set(simKey(state.orderId()), json(simulationJson(state)), ttl());
    redis.opsForSet().add(SIM_INDEX, state.orderId());
  }

  public void stopSimulation(String orderId) {
    redis.delete(simKey(orderId));
    redis.opsForSet().remove(SIM_INDEX, orderId);
  }

  /**
   * A real device taking over from the simulated courier: the simulation stops,
   * and its trail goes with it so the map does not draw a line from the made-up
   * route to wherever the driver actually is.
   */
  public void handOverFromSimulation(String orderId) {
    stopSimulation(orderId);
    redis.delete(trailKey(orderId));
  }

  public Simulation getSimulation(String orderId) {
    String raw = redis.opsForValue().get(simKey(orderId));
    if (raw == null) return null;
    try {
      Map<String, Object> m = mapper.readValue(raw, MAP);
      return new Simulation((String) m.get("orderId"), (String) m.get("userId"), (String) m.get("driverId"),
          latLng(m.get("from")), latLng(m.get("to")), (String) m.get("startedAt"), num(m.get("durationMs")));
    } catch (Exception e) {
      return null;
    }
  }

  /** The simulations still running. Index entries whose state expired are pruned here. */
  public List<Simulation> listSimulations() {
    Set<String> orderIds = redis.opsForSet().members(SIM_INDEX);
    List<Simulation> states = new ArrayList<>();
    if (orderIds == null || orderIds.isEmpty()) return states;
    List<Object> expired = new ArrayList<>();
    for (String orderId : orderIds) {
      Simulation state = getSimulation(orderId);
      if (state != null) states.add(state);
      else expired.add(orderId);
    }
    if (!expired.isEmpty()) redis.opsForSet().remove(SIM_INDEX, expired.toArray());
    return states;
  }

  private static Map<String, Object> simulationJson(Simulation s) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("orderId", s.orderId());
    m.put("userId", s.userId());
    m.put("driverId", s.driverId());
    m.put("from", point(s.from()));
    m.put("to", point(s.to()));
    m.put("startedAt", s.startedAt());
    m.put("durationMs", s.durationMs());
    return m;
  }

  public static Map<String, Object> point(LatLng p) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("lat", p.lat());
    m.put("lng", p.lng());
    return m;
  }

  @SuppressWarnings("unchecked")
  private static LatLng latLng(Object value) {
    Map<String, Object> m = (Map<String, Object>) value;
    return new LatLng(num(m.get("lat")), num(m.get("lng")));
  }

  public static double num(Object value) {
    return value instanceof Number n ? n.doubleValue() : Double.NaN;
  }

  private String json(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
