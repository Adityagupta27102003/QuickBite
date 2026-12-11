package com.quickbite.shared.geo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import org.junit.jupiter.api.Test;

/** The maths behind the city restriction and live tracking; both fail silently, so it is pinned here. */
class GeoTest {
  static final LatLng PUNE = new LatLng(18.5204, 73.8567);
  static final LatLng MUMBAI = new LatLng(19.076, 72.8777);

  @Test
  void knowsTheSeededCitiesAndAliases() {
    for (String c : new String[] {"pune", "mumbai", "bangalore", "delhi", "hyderabad"}) {
      assertThat(Geo.CITY_COORDINATES).containsKey(c);
    }
    assertThat(Geo.coordinatesFor("Bengaluru")).isEqualTo(Geo.coordinatesFor("Bangalore"));
    Geo.CITY_COORDINATES.forEach((name, p) -> assertThat(Geo.isValidLatLng(p.lat(), p.lng())).as(name).isTrue());
  }

  @Test
  void looksCitiesUpHoweverTheyAreWritten() {
    assertThat(Geo.cityKey("  PuNe ")).isEqualTo("pune");
    assertThat(Geo.coordinatesFor("  MUMBAI ")).contains(new LatLng(19.076, 72.8777));
    assertThat(Geo.coordinatesFor("Atlantis")).isEmpty();
    assertThat(Geo.coordinatesFor("")).isEmpty();
    assertThat(Geo.coordinatesFor("constructor")).isEmpty();
  }

  @Test
  void haversineMatchesKnownDistances() {
    double puneMumbai = Geo.distanceKm(PUNE, MUMBAI);
    assertThat(puneMumbai).isBetween(115.0, 125.0);
    assertThat(Geo.haversineKm(PUNE.lat(), PUNE.lng(), PUNE.lat(), PUNE.lng())).isZero();
    assertThat(Geo.haversineKm(0, 0, 1, 0)).isCloseTo(111.19, within(0.05));
    assertThat(Geo.haversineKm(0, 0, 0, 180)).isCloseTo(Math.PI * 6371, within(0.5));
    assertThat(Geo.haversineKm(18, 73, 19, 72)).isCloseTo(Geo.haversineKm(19, 72, 18, 73), within(1e-9));
  }

  /** Bit-for-bit equal to the Node service, so routes drawn by either backend are identical. */
  @Test
  void matchesJavaScriptToTheLastBit() {
    assertThat(Geo.distanceKm(PUNE, MUMBAI)).isEqualTo(120.15230196919705);
  }

  @Test
  void interpolatesAlongTheGreatCircle() {
    assertThat(Geo.interpolate(PUNE, MUMBAI, 0).lat()).isCloseTo(PUNE.lat(), within(1e-4));
    LatLng end = Geo.interpolate(PUNE, MUMBAI, 1);
    assertThat(end.lat()).isCloseTo(MUMBAI.lat(), within(1e-4));
    assertThat(end.lng()).isCloseTo(MUMBAI.lng(), within(1e-4));
    LatLng mid = Geo.interpolate(PUNE, MUMBAI, 0.5);
    assertThat(Geo.distanceKm(PUNE, mid)).isCloseTo(Geo.distanceKm(mid, MUMBAI), within(0.05));
    assertThat(Geo.distanceKm(PUNE, mid) + Geo.distanceKm(mid, MUMBAI))
        .isCloseTo(Geo.distanceKm(PUNE, MUMBAI), within(0.01));
    assertThat(Geo.interpolate(PUNE, PUNE, 0.5)).isEqualTo(PUNE);
  }

  @Test
  void bearingPointsTheRightWay() {
    assertThat(Geo.bearing(new LatLng(0, 0), new LatLng(1, 0))).isCloseTo(0, within(1e-6));
    assertThat(Geo.bearing(new LatLng(0, 0), new LatLng(0, 1))).isCloseTo(90, within(1e-6));
    assertThat(Geo.bearing(new LatLng(0, 0), new LatLng(-1, 0))).isCloseTo(180, within(1e-6));
    assertThat(Geo.bearing(new LatLng(0, 0), new LatLng(0, -1))).isCloseTo(270, within(1e-6));
  }

  @Test
  void validatesCoordinates() {
    assertThat(Geo.isValidLatLng(18.5, 73.8)).isTrue();
    assertThat(Geo.isValidLatLng(null, 73.8)).isFalse();
    assertThat(Geo.isValidLatLng(91.0, 0.0)).isFalse();
    assertThat(Geo.isValidLatLng(0.0, -181.0)).isFalse();
    assertThat(Geo.isValidLatLng(Double.NaN, 0.0)).isFalse();
    assertThat(Geo.isValidLatLng(Double.POSITIVE_INFINITY, 0.0)).isFalse();
  }
}
