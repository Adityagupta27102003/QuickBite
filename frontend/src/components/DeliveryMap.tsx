import { useEffect, useMemo } from 'react';
import { MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { DeliveryTracking, LatLng } from '@quickbite/shared';
import { TILE_ATTRIBUTION, TILE_URL, pointsToFit, remainingLine } from '../utils/tracking';
import 'leaflet/dist/leaflet.css';

/**
 * The delivery map.
 *
 * Markers are `divIcon`s built from inline SVG rather than Leaflet's default
 * image icons: the defaults are PNGs referenced by a path Leaflet computes from
 * its own stylesheet, which a bundler rewrites and which then 404s in the build.
 * Inline markup has no such dependency, themes with the rest of the app, and
 * lets the courier marker rotate to its heading.
 */

const brand = '#ea580c';

function pin(background: string, glyph: string, extraClass = ''): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<span class="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-lg ${extraClass}" style="background:${background}">${glyph}</span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

const STORE_GLYPH =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9Z"/><path d="M3 9l1.5-5h15L21 9"/></svg>';

const HOME_GLYPH =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>';

const COURIER_GLYPH =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h3l1.5 4M9 17.5h5l1-5.5H7.5"/></svg>';

/** Rotated to the reported heading so the courier visibly faces where it is going. */
function courierIcon(heading: number | null): L.DivIcon {
  const rotation = heading == null ? '' : `transform:rotate(${heading}deg);`;
  return L.divIcon({
    className: '',
    html: `<span class="relative flex h-10 w-10 items-center justify-center">
      <span class="absolute inset-0 animate-ping rounded-full" style="background:${brand}33"></span>
      <span class="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white text-white shadow-xl" style="background:${brand};${rotation}">${COURIER_GLYPH}</span>
    </span>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

const storeIcon = pin('#1f2937', STORE_GLYPH);
const homeIcon = pin('#059669', HOME_GLYPH);

/**
 * Keeps the whole delivery in view.
 *
 * `points` is passed as a string key rather than an array so the effect does not
 * re-run on every render with a fresh array of identical coordinates - which,
 * with a poll every few seconds, would fight the user for control of the map.
 */
function FitBounds({ points }: { points: LatLng[] }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');

  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], 15);
      return;
    }
    map.fitBounds(
      points.map((p) => [p.lat, p.lng] as [number, number]),
      { padding: [48, 48], maxZoom: 16 }
    );
    // The bounds are derived from `key`; depending on the array itself would
    // re-fit on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);

  return null;
}

export function DeliveryMap({
  tracking,
  className = 'h-72 w-full',
}: {
  tracking: DeliveryTracking;
  className?: string;
}) {
  const points = useMemo(() => pointsToFit(tracking), [tracking]);
  const centre = points[0] ?? { lat: 20.5937, lng: 78.9629 };

  const routeLine = remainingLine(tracking).map((p) => [p.lat, p.lng] as [number, number]);
  const trailLine = tracking.trail.map((p) => [p.lat, p.lng] as [number, number]);

  return (
    <MapContainer
      center={[centre.lat, centre.lng]}
      zoom={13}
      scrollWheelZoom={false}
      className={`${className} z-0 overflow-hidden rounded-2xl`}
      // Keyboard panning is on by default and steals arrow keys from the page
      // once the map has focus.
      keyboard={false}
    >
      <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={19} />

      {/* Remaining distance: dashed, because it is an estimate and not a road route. */}
      {routeLine.length > 1 && (
        <Polyline positions={routeLine} pathOptions={{ color: brand, weight: 4, opacity: 0.75, dashArray: '1 8' }} />
      )}

      {/* Where the courier has actually been: solid, because it happened. */}
      {trailLine.length > 1 && (
        <Polyline positions={trailLine} pathOptions={{ color: brand, weight: 3, opacity: 0.35 }} />
      )}

      {tracking.origin && (
        <Marker position={[tracking.origin.lat, tracking.origin.lng]} icon={storeIcon} title={tracking.origin.label} />
      )}
      {tracking.destination && (
        <Marker
          position={[tracking.destination.lat, tracking.destination.lng]}
          icon={homeIcon}
          title={tracking.destination.label}
        />
      )}
      {tracking.driver && (
        <Marker
          position={[tracking.driver.lat, tracking.driver.lng]}
          icon={courierIcon(tracking.driver.heading)}
          title="Delivery partner"
          opacity={tracking.stale ? 0.55 : 1}
        />
      )}

      <FitBounds points={points} />
    </MapContainer>
  );
}
