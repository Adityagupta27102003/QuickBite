import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { LatLng } from '@quickbite/shared';
import { TILE_ATTRIBUTION, TILE_URL } from '../utils/tracking';
import 'leaflet/dist/leaflet.css';

/** The clickable half of PointPicker, split out so Leaflet loads only on demand. */

const pinIcon = L.divIcon({
  className: '',
  html: `<span class="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-lg" style="background:#059669">
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6-7-11a7 7 0 1 1 14 0c0 5-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/></svg>
  </span>`,
  iconSize: [32, 32],
  // Bottom-centre: a location pin points at the spot beneath its tip.
  iconAnchor: [16, 30],
});

function ClickToPlace({ onChange }: { onChange: (point: LatLng) => void }) {
  useMapEvents({
    click: (event) => onChange({ lat: event.latlng.lat, lng: event.latlng.lng }),
  });
  return null;
}

/**
 * Recentres when the pin is set from outside the map - by "use my location" -
 * but not on every render, so it never fights a user who has panned away.
 */
function Recentre({ point }: { point: LatLng | null }) {
  const map = useMap();
  const key = point ? `${point.lat.toFixed(5)},${point.lng.toFixed(5)}` : '';

  useEffect(() => {
    if (point) map.setView([point.lat, point.lng], Math.max(map.getZoom(), 16));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);

  return null;
}

export function PointMap({
  centre,
  value,
  onChange,
}: {
  centre: LatLng;
  value: LatLng | null;
  onChange: (point: LatLng) => void;
}) {
  return (
    <div className="space-y-1">
      <MapContainer
        center={[centre.lat, centre.lng]}
        zoom={value ? 16 : 12}
        className="h-56 w-full z-0 overflow-hidden rounded-2xl"
        keyboard={false}
      >
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={19} />
        <ClickToPlace onChange={onChange} />
        <Recentre point={value} />
        {value && (
          <Marker
            position={[value.lat, value.lng]}
            icon={pinIcon}
            draggable
            eventHandlers={{
              dragend: (event) => {
                const { lat, lng } = event.target.getLatLng();
                onChange({ lat, lng });
              },
            }}
          />
        )}
      </MapContainer>
      <p className="text-xs text-ink-400">Tap the map to place the pin, or drag it to adjust.</p>
    </div>
  );
}
