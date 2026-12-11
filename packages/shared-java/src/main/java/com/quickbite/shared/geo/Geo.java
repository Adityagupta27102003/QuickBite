package com.quickbite.shared.geo;

import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Geographic primitives shared by everything that reasons about position: the
 * city table (restaurant-service's location picker, tracking's fallback when an
 * order has no exact coordinates) and the great-circle maths behind routes and
 * ETAs. One copy, so a city's coordinates can never drift between services.
 */
public final class Geo {
  private static final double EARTH_RADIUS_KM = 6371;

  /**
   * Coordinates for the cities QuickBite can serve. A restaurant in a city
   * missing from this list still works everywhere else - it just cannot be
   * matched by "use my location", and its map starts at the city centre.
   */
  public static final Map<String, LatLng> CITY_COORDINATES = Map.ofEntries(
      Map.entry("ahmedabad", new LatLng(23.0225, 72.5714)),
      Map.entry("bangalore", new LatLng(12.9716, 77.5946)),
      Map.entry("bengaluru", new LatLng(12.9716, 77.5946)),
      Map.entry("chandigarh", new LatLng(30.7333, 76.7794)),
      Map.entry("chennai", new LatLng(13.0827, 80.2707)),
      Map.entry("delhi", new LatLng(28.6139, 77.209)),
      Map.entry("goa", new LatLng(15.2993, 74.124)),
      Map.entry("gurgaon", new LatLng(28.4595, 77.0266)),
      Map.entry("hyderabad", new LatLng(17.385, 78.4867)),
      Map.entry("indore", new LatLng(22.7196, 75.8577)),
      Map.entry("jaipur", new LatLng(26.9124, 75.7873)),
      Map.entry("kochi", new LatLng(9.9312, 76.2673)),
      Map.entry("kolkata", new LatLng(22.5726, 88.3639)),
      Map.entry("lucknow", new LatLng(26.8467, 80.9462)),
      Map.entry("mumbai", new LatLng(19.076, 72.8777)),
      Map.entry("noida", new LatLng(28.5355, 77.391)),
      Map.entry("pune", new LatLng(18.5204, 73.8567)));

  private Geo() {}

  /** Case- and whitespace-insensitive key, matching how orders compare cities. */
  public static String cityKey(String city) {
    return city.trim().toLowerCase(Locale.ROOT);
  }

  public static Optional<LatLng> coordinatesFor(String city) {
    return Optional.ofNullable(CITY_COORDINATES.get(cityKey(city)));
  }

  // Written exactly as the TypeScript was - (deg * PI) / 180 rather than
  // Math.toRadians, and StrictMath (fdlibm, which V8 also ports) - so both
  // implementations produce the same bits for the same route.
  private static double toRad(double deg) {
    return (deg * Math.PI) / 180;
  }

  private static double toDeg(double rad) {
    return (rad * 180) / Math.PI;
  }

  /** Great-circle distance between two points. */
  public static double haversineKm(double aLat, double aLng, double bLat, double bLng) {
    double dLat = toRad(bLat - aLat);
    double dLng = toRad(bLng - aLng);
    double sLat = StrictMath.sin(dLat / 2);
    double sLng = StrictMath.sin(dLng / 2);
    double h = sLat * sLat + StrictMath.cos(toRad(aLat)) * StrictMath.cos(toRad(bLat)) * sLng * sLng;
    return 2 * EARTH_RADIUS_KM * StrictMath.asin(Math.min(1, StrictMath.sqrt(h)));
  }

  public static double distanceKm(LatLng a, LatLng b) {
    return haversineKm(a.lat(), a.lng(), b.lat(), b.lng());
  }

  /**
   * A point {@code fraction} of the way along the great circle from a to b.
   * Interpolating on the sphere rather than on raw degrees keeps a long leg from
   * bowing away from the route on the map.
   */
  public static LatLng interpolate(LatLng a, LatLng b, double fraction) {
    double t = Math.min(1, Math.max(0, fraction));
    double phi1 = toRad(a.lat());
    double lambda1 = toRad(a.lng());
    double phi2 = toRad(b.lat());
    double lambda2 = toRad(b.lng());

    double delta = distanceKm(a, b) / EARTH_RADIUS_KM;
    // Coincident points have no bearing to interpolate along.
    if (delta == 0) return new LatLng(a.lat(), a.lng());

    double sinDelta = StrictMath.sin(delta);
    double x0 = StrictMath.sin((1 - t) * delta) / sinDelta;
    double x1 = StrictMath.sin(t * delta) / sinDelta;

    double x = x0 * StrictMath.cos(phi1) * StrictMath.cos(lambda1) + x1 * StrictMath.cos(phi2) * StrictMath.cos(lambda2);
    double y = x0 * StrictMath.cos(phi1) * StrictMath.sin(lambda1) + x1 * StrictMath.cos(phi2) * StrictMath.sin(lambda2);
    double z = x0 * StrictMath.sin(phi1) + x1 * StrictMath.sin(phi2);

    return new LatLng(toDeg(StrictMath.atan2(z, StrictMath.sqrt(x * x + y * y))), toDeg(StrictMath.atan2(y, x)));
  }

  /** Initial compass bearing from a to b, in degrees clockwise from north. */
  public static double bearing(LatLng a, LatLng b) {
    double phi1 = toRad(a.lat());
    double phi2 = toRad(b.lat());
    double dLambda = toRad(b.lng() - a.lng());
    double y = StrictMath.sin(dLambda) * StrictMath.cos(phi2);
    double x = StrictMath.cos(phi1) * StrictMath.sin(phi2)
        - StrictMath.sin(phi1) * StrictMath.cos(phi2) * StrictMath.cos(dLambda);
    return (toDeg(StrictMath.atan2(y, x)) + 360) % 360;
  }

  /** Rejects the values a bad GPS fix or a hostile client can produce. */
  public static boolean isValidLatLng(Double lat, Double lng) {
    return lat != null && lng != null
        && Double.isFinite(lat) && Double.isFinite(lng)
        && lat >= -90 && lat <= 90
        && lng >= -180 && lng <= 180;
  }
}
