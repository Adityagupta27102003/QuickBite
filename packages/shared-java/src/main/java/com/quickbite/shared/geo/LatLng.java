package com.quickbite.shared.geo;

/** A point on the map. Serialises as {@code { "lat": .., "lng": .. }}. */
public record LatLng(double lat, double lng) {}
