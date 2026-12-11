package com.quickbite.tracking.trip;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.geo.LatLng;
import com.quickbite.tracking.clients.RestaurantClient;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class TripTest {
  static final ObjectMapper JSON = new ObjectMapper();
  static final long NOW = Instant.parse("2026-06-15T12:00:00Z").toEpochMilli();

  @Test
  void destinationDegradesFromPinToCityCentreToNothing() throws Exception {
    var exact = Trip.resolveDestination(JSON.readTree("{\"street\":\"1 MG Rd\",\"city\":\"Pune\",\"lat\":18.5,\"lng\":73.8}"));
    assertThat(exact).containsEntry("lat", 18.5).containsEntry("approximate", false);
    var approx = Trip.resolveDestination(JSON.readTree("{\"street\":\"1 MG Rd\",\"city\":\"Pune\"}"));
    assertThat(approx).containsEntry("lat", 18.5204).containsEntry("approximate", true);
    assertThat(Trip.resolveDestination(JSON.readTree("{\"city\":\"Atlantis\"}"))).isNull();
    // A string where a number belongs is not a coordinate.
    var stringly = Trip.resolveDestination(JSON.readTree("{\"city\":\"Pune\",\"lat\":\"18.5\",\"lng\":73.8}"));
    assertThat(stringly).containsEntry("approximate", true);
  }

  @Test
  void originDegradesTheSameWay() {
    assertThat(Trip.resolveOrigin(new RestaurantClient.Location("Cafe", "Pune", 18.6, 73.9)))
        .containsEntry("label", "Cafe").containsEntry("approximate", false);
    assertThat(Trip.resolveOrigin(new RestaurantClient.Location("Cafe", "Mumbai", null, null)))
        .containsEntry("lat", 19.076).containsEntry("approximate", true);
    assertThat(Trip.resolveOrigin(new RestaurantClient.Location("Cafe", "", null, null))).isNull();
    assertThat(Trip.resolveOrigin(null)).isNull();
  }

  @Test
  void stalenessAndTrackability() {
    assertThat(Trip.isStale(Map.of("recordedAt", "2026-06-15T11:59:30.000Z"), NOW)).isFalse();
    assertThat(Trip.isStale(Map.of("recordedAt", "2026-06-15T11:50:00.000Z"), NOW)).isTrue();
    assertThat(Trip.isStale(Map.of("recordedAt", "garbage"), NOW)).isTrue();
    assertThat(Trip.isTrackable("picked_up")).isTrue();
    assertThat(Trip.isTrackable("ready")).isFalse();
  }

  @Test
  void rejectsImpossibleJumpsButTrustsSimulatedAndFirstFixes() {
    var previous = Map.<String, Object>of("lat", 18.5204, "lng", 73.8567, "recordedAt", "2026-06-15T11:59:00.000Z",
        "source", "gps");
    // ~120 km in one minute.
    assertThat(Trip.isPlausibleJump(previous, new LatLng(19.076, 72.8777), NOW)).isFalse();
    // ~0.5 km in one minute is 30 km/h.
    assertThat(Trip.isPlausibleJump(previous, new LatLng(18.5249, 73.8567), NOW)).isTrue();
    assertThat(Trip.isPlausibleJump(null, new LatLng(19.076, 72.8777), NOW)).isTrue();
    var simulated = new java.util.HashMap<>(previous);
    simulated.put("source", "simulated");
    assertThat(Trip.isPlausibleJump(simulated, new LatLng(19.076, 72.8777), NOW)).isTrue();
  }

  @Test
  void buildsADrawableTrackingView() throws Exception {
    var order = JSON.readTree("{\"id\":\"o1\",\"status\":\"picked_up\","
        + "\"delivery_address\":{\"street\":\"X\",\"city\":\"Pune\",\"lat\":18.53,\"lng\":73.86}}");
    var t = Trip.buildTracking(order, new RestaurantClient.Location("Cafe", "Pune", 18.5204, 73.8567), null,
        List.of(), true, NOW);
    assertThat(t).containsEntry("orderId", "o1").containsEntry("trackable", true).containsEntry("stale", false);
    assertThat(t.get("route")).isNotNull();
    assertThat((Long) t.get("etaMinutes")).isPositive();

    var noAddress = JSON.readTree("{\"id\":\"o2\",\"status\":\"ready\",\"delivery_address\":{}}");
    var u = Trip.buildTracking(noAddress, null, null, List.of(), false, NOW);
    assertThat(u.get("route")).isNull();
    assertThat(u.get("etaMinutes")).isNull();
  }
}
