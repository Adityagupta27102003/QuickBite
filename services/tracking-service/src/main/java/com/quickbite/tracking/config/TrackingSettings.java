package com.quickbite.tracking.config;

import com.quickbite.shared.env.Env;

/**
 * Tuning for the delivery estimate and for how long a position stays
 * believable. All environment-overridable, because the right numbers depend on
 * the city, and none of it is a secret.
 */
public final class TrackingSettings {
  private TrackingSettings() {}

  /**
   * A fix older than this is shown as "last seen", not as where the driver is.
   * It is also the Redis TTL, so a finished or abandoned delivery stops being
   * reported without anything having to clean up after it.
   */
  public static final double POSITION_TTL_SECONDS = Env.positiveNumber("TRACKING_POSITION_TTL_SECONDS", 15 * 60);

  /** Fixes older than this are still returned, but flagged stale. */
  public static final double STALE_AFTER_SECONDS = Env.positiveNumber("TRACKING_STALE_AFTER_SECONDS", 90);

  /** How many recent fixes to keep for the trail drawn behind the marker. */
  public static final int TRAIL_MAX_POINTS = (int) Math.floor(Env.positiveNumber("TRACKING_TRAIL_MAX_POINTS", 60));

  /** Assumed average speed through city traffic, for the ETA. */
  public static final double AVG_SPEED_KPH = Env.positiveNumber("TRACKING_AVG_SPEED_KPH", 20);

  /** Roads are longer than the straight line; the distance is multiplied by this. */
  public static final double ROAD_FACTOR = Env.positiveNumber("TRACKING_ROAD_FACTOR", 1.35);

  /** Inside this radius the driver is "arriving", not "N minutes away". */
  public static final double ARRIVAL_RADIUS_KM = Env.positiveNumber("TRACKING_ARRIVAL_RADIUS_KM", 0.15);

  /** How often the simulated courier advances, when one is running. */
  public static final double SIM_TICK_SECONDS = Env.positiveNumber("TRACKING_SIM_TICK_SECONDS", 5);

  /** How long a simulated courier takes to cover the whole route. */
  public static final double SIM_TRIP_MINUTES = Env.positiveNumber("TRACKING_SIM_TRIP_MINUTES", 8);

  /**
   * The simulated courier is a demo and test aid. A fabricated position is
   * worse than none in production, so it is on by default everywhere except
   * there, and TRACKING_SIMULATION_ENABLED overrides either way.
   */
  public static final boolean SIMULATION_ENABLED = simulationEnabled();

  private static boolean simulationEnabled() {
    String raw = Env.get("TRACKING_SIMULATION_ENABLED").orElse(null);
    if ("true".equals(raw)) return true;
    if ("false".equals(raw)) return false;
    return !Env.isProduction();
  }

  /** The TTL as Redis takes it (ioredis passed the number through; whole seconds in practice). */
  public static long ttlSeconds() {
    return (long) POSITION_TTL_SECONDS;
  }
}
