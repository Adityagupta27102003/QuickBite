package com.quickbite.tracking.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.geo.LatLng;
import com.quickbite.shared.kafka.EventPublisher;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Bodies;
import com.quickbite.tracking.clients.OrderClient;
import com.quickbite.tracking.clients.RestaurantClient;
import com.quickbite.tracking.config.TrackingSettings;
import com.quickbite.tracking.store.PositionStore;
import com.quickbite.tracking.trip.Router;
import com.quickbite.tracking.trip.Trip;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/tracking")
public class TrackingController {
  private final OrderClient orders;
  private final RestaurantClient restaurants;
  private final PositionStore store;
  private final EventPublisher events;
  private final Bodies bodies;

  public TrackingController(OrderClient orders, RestaurantClient restaurants, PositionStore store,
      EventPublisher events, Bodies bodies) {
    this.orders = orders;
    this.restaurants = restaurants;
    this.store = store;
    this.events = events;
    this.bodies = bodies;
  }

  /** The caller's own token, forwarded to order-service to authorize the read. */
  private static String bearerFrom(HttpServletRequest request) {
    String header = request.getHeader("Authorization");
    String value = header == null ? "" : header;
    return value.length() > 7 ? value.substring(7) : "";
  }

  /** Lets the driver UI know whether to offer the simulator at all. */
  @GetMapping("/capabilities")
  public Map<String, Object> capabilities() {
    return ApiResponse.success(Map.of("simulationEnabled", TrackingSettings.SIMULATION_ENABLED));
  }

  /**
   * The customer's view of the delivery. Authorized by order-service, so the
   * people who can see the order are exactly the people who can see the driver,
   * and only for as long as the order lasts.
   */
  @GetMapping("/orders/{orderId}")
  public Map<String, Object> tracking(@PathVariable String orderId, HttpServletRequest request) {
    JsonNode order = orders.orderAs(orderId, bearerFrom(request));
    RestaurantClient.Location restaurant = restaurants.location(order.path("restaurant_id").asText());

    // Not reading the position at all for a finished order means a key that
    // somehow outlived its delivery can never surface as "your driver is here".
    boolean trackable = Trip.isTrackable(order.path("status").asText(null));
    Map<String, Object> position = trackable ? store.getPosition(orderId) : null;
    List<LatLng> trail = trackable ? store.getTrail(orderId) : List.of();
    boolean simulated = trackable && store.getSimulation(orderId) != null;

    return ApiResponse.success(
        Trip.buildTracking(order, restaurant, position, trail, simulated, System.currentTimeMillis()));
  }

  /**
   * A driver reporting where they are - only the assigned driver, and only
   * while the order is in their hands. The first stops one driver writing over
   * another's delivery; the second stops a driver who has delivered from going
   * on broadcasting their location to a customer with no reason left to see it.
   */
  @PostMapping("/orders/{orderId}/position")
  public Map<String, Object> reportPosition(@AuthenticationPrincipal JwtPayload user, @PathVariable String orderId,
      @Valid @RequestBody Requests.Position body, HttpServletRequest request) {
    JsonNode order = orders.orderAs(orderId, bearerFrom(request));
    String driverId = order.path("driver_id").isTextual() ? order.path("driver_id").asText() : null;
    if (driverId == null || !driverId.equals(user.userId())) {
      throw new ApiException(403, "You are not the driver for this order");
    }
    String status = order.path("status").asText(null);
    if (!Trip.isTrackable(status)) {
      throw new ApiException(409, "An order that is " + status + " is not out for delivery");
    }

    long recordedAt = System.currentTimeMillis();
    Map<String, Object> previous = store.getPosition(orderId);
    if (!Trip.isPlausibleJump(previous, new LatLng(body.lat(), body.lng()), recordedAt)) {
      throw new ApiException(422, "Position rejected: implausible jump from the last fix");
    }

    // Real GPS wins over the simulator; otherwise the two would take turns
    // moving the customer's marker between two unrelated places.
    if ((previous != null && "simulated".equals(previous.get("source"))) || store.getSimulation(orderId) != null) {
      store.handOverFromSimulation(orderId);
    }

    Map<String, Object> position = new LinkedHashMap<>();
    position.put("lat", body.lat());
    position.put("lng", body.lng());
    position.put("heading", body.heading());
    position.put("speedKph", body.speedKph());
    position.put("accuracyM", body.accuracyM());
    position.put("source", "gps");
    position.put("recordedAt", Db.iso(Instant.ofEpochMilli(recordedAt)));
    store.savePosition(orderId, position);

    Map<String, Object> destination = Trip.resolveDestination(order.path("delivery_address"));
    Long etaMinutes = destination == null
        ? null
        : Router.estimateEtaMinutes(new LatLng(body.lat(), body.lng()), Trip.latLng(destination));

    // Fire-and-forget: the position is stored, and the customer's next poll
    // finds it even with the broker down.
    Map<String, Object> event = new LinkedHashMap<>();
    event.put("orderId", orderId);
    event.put("userId", order.path("user_id").asText(null));
    event.put("driverId", driverId);
    event.put("position", position);
    event.put("etaMinutes", etaMinutes);
    event.put("timestamp", position.get("recordedAt"));
    events.publish(KafkaTopics.DELIVERY_LOCATION, event);

    Map<String, Object> data = new LinkedHashMap<>();
    data.put("position", position);
    data.put("etaMinutes", etaMinutes);
    return ApiResponse.success(data, "Position recorded");
  }

  /**
   * Starts or stops the simulated courier - only for the driver who holds the
   * delivery, exactly like a real ping: a simulation the customer can see is
   * still a claim about where their food is.
   */
  @PostMapping("/orders/{orderId}/simulate")
  public Map<String, Object> simulate(@AuthenticationPrincipal JwtPayload user, @PathVariable String orderId,
      @RequestBody(required = false) JsonNode json, HttpServletRequest request) {
    if (!TrackingSettings.SIMULATION_ENABLED) throw new ApiException(404, "Simulated tracking is disabled");
    Requests.Simulate body = bodies.parse(json, Requests.Simulate.class);

    JsonNode order = orders.orderAs(orderId, bearerFrom(request));
    String driverId = order.path("driver_id").isTextual() ? order.path("driver_id").asText() : null;
    if (driverId == null || !driverId.equals(user.userId())) {
      throw new ApiException(403, "You are not the driver for this order");
    }

    if (!body.enabled()) {
      store.stopSimulation(orderId);
      return ApiResponse.success(Map.of("simulated", false), "Simulated courier stopped");
    }

    String status = order.path("status").asText(null);
    if (!Trip.isTrackable(status)) {
      throw new ApiException(409, "An order that is " + status + " is not out for delivery");
    }

    // A made-up position must never replace a live real one on the customer's map.
    Map<String, Object> current = store.getPosition(orderId);
    if (current != null && "gps".equals(current.get("source")) && !Trip.isStale(current, System.currentTimeMillis())) {
      throw new ApiException(409, "Your real location is being shared - stop sharing to simulate the ride");
    }

    Map<String, Object> from = Trip.resolveOrigin(restaurants.location(order.path("restaurant_id").asText()));
    Map<String, Object> to = Trip.resolveDestination(order.path("delivery_address"));
    if (from == null || to == null) throw new ApiException(409, "This order has no coordinates to drive between");

    store.startSimulation(new PositionStore.Simulation(orderId, order.path("user_id").asText(null), driverId,
        Trip.latLng(from), Trip.latLng(to), Db.iso(Instant.now()), TrackingSettings.SIM_TRIP_MINUTES * 60_000));

    Map<String, Object> data = new LinkedHashMap<>();
    data.put("simulated", true);
    data.put("tripMinutes", TrackingSettings.SIM_TRIP_MINUTES);
    return ApiResponse.success(data, "Simulated courier started");
  }
}
