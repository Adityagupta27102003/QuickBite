package com.quickbite.tracking.trip;

import com.quickbite.shared.geo.Geo;
import com.quickbite.shared.geo.LatLng;
import com.quickbite.shared.util.Js;
import com.quickbite.tracking.config.TrackingSettings;
import com.quickbite.tracking.store.PositionStore;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The routing provider.
 *
 * There are no map-provider keys in this project, so routes are great-circle
 * paths and the ETA is distance over an assumed city speed. The route is
 * labelled {@code straight-line} all the way to the map legend, so nobody reads
 * a ruler as a road. To plug in real road routing, replace {@link #buildRoute}
 * with a call to OSRM, Mapbox or Google Directions - nothing else in the
 * service talks to a router.
 */
public final class Router {
  public static final String PROVIDER = "straight-line";
  /** Enough points that the path follows the earth's curve on a city-scale map. */
  static final int ROUTE_POINTS = 24;

  private Router() {}

  /** Road distance estimated from the straight line, never shorter than it. */
  public static double estimateRoadKm(LatLng from, LatLng to) {
    return Geo.distanceKm(from, to) * TrackingSettings.ROAD_FACTOR;
  }

  public static Map<String, Object> buildRoute(LatLng from, LatLng to) {
    List<Map<String, Object>> points = new ArrayList<>();
    for (int i = 0; i <= ROUTE_POINTS; i++) {
      points.add(PositionStore.point(Geo.interpolate(from, to, (double) i / ROUTE_POINTS)));
    }
    Map<String, Object> route = new LinkedHashMap<>();
    route.put("points", points);
    route.put("distanceKm", Js.toFixed(estimateRoadKm(from, to), 3));
    route.put("provider", PROVIDER);
    return route;
  }

  /**
   * Minutes until arrival: 0 inside the arrival radius ("arriving now" beats
   * "1 min" forever outside the door), otherwise at least 1, because a
   * sub-minute ETA shown as 0 reads as "should already be here".
   */
  public static long estimateEtaMinutes(LatLng from, LatLng to) {
    if (Geo.distanceKm(from, to) <= TrackingSettings.ARRIVAL_RADIUS_KM) return 0;
    double minutes = (estimateRoadKm(from, to) / TrackingSettings.AVG_SPEED_KPH) * 60;
    return Math.max(1, Math.round(minutes));
  }
}
