package com.quickbite.tracking.trip;

import com.fasterxml.jackson.databind.JsonNode;
import com.quickbite.shared.geo.Geo;
import com.quickbite.shared.geo.LatLng;
import com.quickbite.shared.model.OrderStatus;
import com.quickbite.shared.util.Js;
import com.quickbite.tracking.clients.RestaurantClient;
import com.quickbite.tracking.config.TrackingSettings;
import com.quickbite.tracking.store.PositionStore;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Turning an order into something drawable.
 *
 * Coordinates are optional everywhere: an address saved before the pin picker
 * existed has none, a seeded restaurant may have none, a city we do not know
 * the centre of has none. Each end of the route degrades - exact point, then
 * city centre marked {@code approximate}, then nothing - and the UI says which
 * it got. A confidently wrong pin is worse than an admitted vague one.
 */
public final class Trip {
  /** Faster than any vehicle can move between two fixes. */
  static final double MAX_PLAUSIBLE_KPH = 200;

  private Trip() {}

  /** The instant a stored timestamp names, or null if it is not one. */
  static Instant parseTime(Object value) {
    if (!(value instanceof String s)) return null;
    try {
      return Instant.parse(s);
    } catch (Exception e) {
      return null;
    }
  }

  /** Too old to present as "where they are now". A corrupt timestamp counts as stale. */
  public static boolean isStale(Map<String, Object> position, long nowMs) {
    Instant recordedAt = parseTime(position.get("recordedAt"));
    if (recordedAt == null) return true;
    return nowMs - recordedAt.toEpochMilli() > TrackingSettings.STALE_AFTER_SECONDS * 1000;
  }

  private static Double number(JsonNode n) {
    return n != null && n.isNumber() ? n.asDouble() : null;
  }

  private static Map<String, Object> waypoint(LatLng p, String label, boolean approximate) {
    Map<String, Object> w = new LinkedHashMap<>();
    w.put("lat", p.lat());
    w.put("lng", p.lng());
    w.put("label", label);
    w.put("approximate", approximate);
    return w;
  }

  public static Map<String, Object> resolveDestination(JsonNode address) {
    Double lat = number(address.get("lat"));
    Double lng = number(address.get("lng"));
    String street = address.path("street").isTextual() ? address.path("street").asText() : null;
    if (Geo.isValidLatLng(lat, lng)) return waypoint(new LatLng(lat, lng), street, false);
    JsonNode city = address.get("city");
    if (city != null && city.isTextual() && !city.asText().isEmpty()) {
      var centre = Geo.coordinatesFor(city.asText());
      if (centre.isPresent()) return waypoint(centre.get(), street, true);
    }
    return null;
  }

  public static Map<String, Object> resolveOrigin(RestaurantClient.Location restaurant) {
    if (restaurant == null) return null;
    if (Geo.isValidLatLng(restaurant.lat(), restaurant.lng())) {
      return waypoint(new LatLng(restaurant.lat(), restaurant.lng()), restaurant.name(), false);
    }
    if (restaurant.city() != null && !restaurant.city().isEmpty()) {
      var centre = Geo.coordinatesFor(restaurant.city());
      if (centre.isPresent()) return waypoint(centre.get(), restaurant.name(), true);
    }
    return null;
  }

  public static LatLng latLng(Map<String, Object> point) {
    return new LatLng(PositionStore.num(point.get("lat")), PositionStore.num(point.get("lng")));
  }

  /** A driver may report position only while they are actually carrying the order. */
  public static boolean isTrackable(String status) {
    return OrderStatus.PICKED_UP.toString().equals(status);
  }

  public static Map<String, Object> buildTracking(JsonNode order, RestaurantClient.Location restaurant,
      Map<String, Object> position, List<LatLng> trail, boolean simulated, long nowMs) {
    Map<String, Object> origin = resolveOrigin(restaurant);
    Map<String, Object> destination = resolveDestination(order.path("delivery_address"));
    String status = order.path("status").asText(null);
    boolean trackable = isTrackable(status);
    boolean stale = position != null && isStale(position, nowMs);

    // The route is drawn from wherever the order currently is. A stale fix is
    // still the best guess at where the driver set off from.
    LatLng from = position != null ? latLng(position) : origin != null ? latLng(origin) : null;
    LatLng to = destination != null ? latLng(destination) : null;

    Map<String, Object> t = new LinkedHashMap<>();
    t.put("orderId", order.path("id").asText(null));
    t.put("status", status);
    t.put("trackable", trackable);
    t.put("origin", origin);
    t.put("destination", destination);
    t.put("route", from != null && to != null ? Router.buildRoute(from, to) : null);
    t.put("driver", position);
    t.put("trail", trail.stream().map(PositionStore::point).toList());
    t.put("stale", stale);
    t.put("etaMinutes", from != null && to != null && trackable ? Router.estimateEtaMinutes(from, to) : null);
    t.put("distanceRemainingKm", from != null && to != null ? Js.toFixed(Router.estimateRoadKm(from, to), 2) : null);
    t.put("simulated", simulated);
    return t;
  }

  /**
   * Rejects a fix no vehicle could reach in the time since the last one; a
   * single bad GPS reading otherwise throws the marker across the city.
   */
  public static boolean isPlausibleJump(Map<String, Object> previous, LatLng next, long nextAtMs) {
    // A simulated fix says nothing about where the real device can be.
    if (previous == null || "simulated".equals(previous.get("source"))) return true;
    Instant previousAt = parseTime(previous.get("recordedAt"));
    if (previousAt == null) return true;
    double elapsedHours = (nextAtMs - previousAt.toEpochMilli()) / 3_600_000.0;
    // Two fixes in the same instant cannot be checked for speed.
    if (elapsedHours <= 0) return true;
    return Geo.distanceKm(latLng(previous), next) / elapsedHours <= MAX_PLAUSIBLE_KPH;
  }
}
