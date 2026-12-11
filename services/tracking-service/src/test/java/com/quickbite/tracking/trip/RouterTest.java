package com.quickbite.tracking.trip;

import static org.assertj.core.api.Assertions.assertThat;

import com.quickbite.shared.geo.Geo;
import com.quickbite.shared.geo.LatLng;
import java.util.List;
import org.junit.jupiter.api.Test;

class RouterTest {
  static final LatLng A = new LatLng(18.5204, 73.8567);
  static final LatLng B = new LatLng(18.5600, 73.9000);

  @Test
  void roadIsNeverShorterThanTheStraightLine() {
    assertThat(Router.estimateRoadKm(A, B)).isGreaterThanOrEqualTo(Geo.distanceKm(A, B));
  }

  @Test
  @SuppressWarnings("unchecked")
  void routeRunsEndToEndAndSaysWhatItIs() {
    var route = Router.buildRoute(A, B);
    var points = (List<java.util.Map<String, Object>>) route.get("points");
    assertThat(points).hasSize(Router.ROUTE_POINTS + 1);
    assertThat(points.get(0)).containsEntry("lat", A.lat());
    assertThat((double) points.get(points.size() - 1).get("lng")).isCloseTo(B.lng(), org.assertj.core.api.Assertions.within(1e-9));
    assertThat(route).containsEntry("provider", "straight-line");
  }

  @Test
  void etaIsZeroOnArrivalAndAtLeastOneMinuteOtherwise() {
    assertThat(Router.estimateEtaMinutes(A, A)).isZero();
    assertThat(Router.estimateEtaMinutes(A, new LatLng(18.5214, 73.8567))).isZero(); // ~110 m
    assertThat(Router.estimateEtaMinutes(A, new LatLng(18.5230, 73.8567))).isEqualTo(1);
    assertThat(Router.estimateEtaMinutes(A, B)).isGreaterThan(1);
  }
}
