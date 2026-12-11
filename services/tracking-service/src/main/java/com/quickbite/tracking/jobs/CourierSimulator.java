package com.quickbite.tracking.jobs;

import com.quickbite.shared.db.Db;
import com.quickbite.shared.geo.Geo;
import com.quickbite.shared.geo.LatLng;
import com.quickbite.shared.kafka.EventPublisher;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.shared.util.Js;
import com.quickbite.tracking.config.TrackingSettings;
import com.quickbite.tracking.store.PositionStore;
import com.quickbite.tracking.store.PositionStore.Simulation;
import com.quickbite.tracking.trip.Router;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * A courier that drives itself, so one developer can watch live tracking work
 * and the smoke test can assert that a position reaches the customer.
 *
 * It writes through the same store and publishes the same event a GPS ping
 * does, with {@code source} set to {@code simulated} so every layer above -
 * down to the badge on the map - can say this is not a real courier.
 */
@Component
public class CourierSimulator {
  private static final Logger log = LoggerFactory.getLogger(CourierSimulator.class);

  private final PositionStore store;
  private final EventPublisher events;
  private ScheduledExecutorService ticker;

  public CourierSimulator(PositionStore store, EventPublisher events) {
    this.store = store;
    this.events = events;
  }

  @PostConstruct
  void start() {
    if (!TrackingSettings.SIMULATION_ENABLED) {
      log.info("ℹ️  Simulated couriers disabled");
      return;
    }
    long periodMs = (long) (TrackingSettings.SIM_TICK_SECONDS * 1000);
    ticker = Executors.newSingleThreadScheduledExecutor(r -> {
      Thread t = new Thread(r, "courier-simulator");
      t.setDaemon(true);
      return t;
    });
    ticker.scheduleWithFixedDelay(() -> {
      try {
        tick(System.currentTimeMillis());
      } catch (Exception e) {
        log.error("Courier simulator tick failed: {}", e.toString());
      }
    }, periodMs, periodMs, TimeUnit.MILLISECONDS);
    log.info("✅ Simulated couriers advance every {}s", Js.numberToString(TrackingSettings.SIM_TICK_SECONDS));
  }

  @PreDestroy
  void stop() {
    if (ticker != null) ticker.shutdownNow();
  }

  /**
   * Where the courier is after {@code elapsedMs}, as a pure function of the
   * clock - so a restart or a missed tick cannot make it drift or stall.
   */
  public static LatLng positionAt(Simulation state, double elapsedMs) {
    double fraction = state.durationMs() <= 0 ? 1 : elapsedMs / state.durationMs();
    return Geo.interpolate(state.from(), state.to(), fraction);
  }

  public static boolean hasArrived(Simulation state, double elapsedMs) {
    return elapsedMs >= state.durationMs();
  }

  static long startedAtMs(Simulation state) {
    try {
      return Instant.parse(state.startedAt()).toEpochMilli();
    } catch (Exception e) {
      return Long.MIN_VALUE;
    }
  }

  public static Map<String, Object> simulatedPosition(Simulation state, long now) {
    double elapsedMs = Math.max(0, now - startedAtMs(state));
    LatLng point = positionAt(state, elapsedMs);

    // Speed comes from the route and the trip duration rather than the last
    // two points, so it does not jitter with the tick interval.
    double tripKm = Router.estimateRoadKm(state.from(), state.to());
    double tripHours = state.durationMs() / 3_600_000;
    double speedKph = tripHours > 0 ? Js.toFixed(tripKm / tripHours, 1) : 0;

    Map<String, Object> p = new LinkedHashMap<>();
    p.put("lat", Js.toFixed(point.lat(), 6));
    p.put("lng", Js.toFixed(point.lng(), 6));
    p.put("heading", Math.round(Geo.bearing(point, state.to())));
    p.put("speedKph", speedKph);
    p.put("accuracyM", 10);
    p.put("source", "simulated");
    p.put("recordedAt", Db.iso(Instant.ofEpochMilli(now)));
    return p;
  }

  /** Advances every running simulation by one tick. */
  public int tick(long now) {
    int moved = 0;
    for (Simulation state : store.listSimulations()) {
      try {
        Map<String, Object> position = simulatedPosition(state, now);
        store.savePosition(state.orderId(), position);

        Map<String, Object> event = new LinkedHashMap<>();
        event.put("orderId", state.orderId());
        event.put("userId", state.userId());
        event.put("driverId", state.driverId());
        event.put("position", position);
        event.put("etaMinutes", Router.estimateEtaMinutes(
            new LatLng((Double) position.get("lat"), (Double) position.get("lng")), state.to()));
        event.put("timestamp", position.get("recordedAt"));
        events.publish(KafkaTopics.DELIVERY_LOCATION, event);
        moved++;

        // The courier stops at the door. It does not mark the order delivered -
        // only the real driver does that, through order-service's state machine.
        if (hasArrived(state, now - startedAtMs(state))) store.stopSimulation(state.orderId());
      } catch (Exception e) {
        log.error("Simulated courier for order {} failed: {}", state.orderId(), e.toString());
      }
    }
    return moved;
  }
}
