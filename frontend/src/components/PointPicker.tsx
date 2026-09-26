import { lazy, Suspense, useState } from 'react';
import { Crosshair, MapPin, Trash2 } from 'lucide-react';
import { LatLng, coordinatesFor } from '@quickbite/shared';
import { Button, Spinner } from './ui';

/**
 * Pins an address to a point on the map.
 *
 * Without this, the only coordinates in the system are city centres, and a
 * delivery map that puts every courier and every doorstep at the middle of the
 * city is worse than honest vagueness. There is no geocoding service here to
 * turn "12 MG Road" into a point, and none of the keyless ones may be used at
 * this volume, so the person who knows where the place actually is puts the pin
 * there. It stays optional: an address with no pin still works everywhere, it
 * just falls back to the city centre on the map.
 */

const PointMap = lazy(() => import('./PointMap').then((m) => ({ default: m.PointMap })));

export function PointPicker({
  value,
  onChange,
  city,
  label = 'Pin this location on the map',
  hint = 'Optional. Drop a pin so live delivery tracking can show the exact spot.',
}: {
  value: LatLng | null;
  onChange: (point: LatLng | null) => void;
  /** Centres the map before a pin exists. */
  city?: string;
  label?: string;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const centre: LatLng = value ?? (city ? coordinatesFor(city) : null) ?? { lat: 20.5937, lng: 78.9629 };

  function useMyLocation() {
    if (!('geolocation' in navigator)) {
      setGeoError('This browser cannot detect a location.');
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (fix) => {
        onChange({ lat: fix.coords.latitude, lng: fix.coords.longitude });
        setLocating(false);
        setOpen(true);
      },
      (err) => {
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. You can still drop a pin by hand.'
            : 'Could not get your location. You can still drop a pin by hand.'
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 }
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen((o) => !o)}>
          <MapPin className="h-4 w-4" />
          {open ? 'Hide map' : value ? 'Adjust pin' : label}
        </Button>
        <Button type="button" variant="ghost" size="sm" loading={locating} onClick={useMyLocation}>
          <Crosshair className="h-4 w-4" />
          Use my location
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            <Trash2 className="h-4 w-4" />
            Clear
          </Button>
        )}
      </div>

      {open && (
        <Suspense
          fallback={
            <div className="flex h-56 items-center justify-center rounded-2xl bg-ink-100">
              <Spinner className="text-ink-400" />
            </div>
          }
        >
          <PointMap centre={centre} value={value} onChange={onChange} />
        </Suspense>
      )}

      {geoError && <p className="text-xs text-amber-700">{geoError}</p>}
      {value ? (
        <p className="text-xs text-ink-500">
          Pinned at {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
        </p>
      ) : (
        <p className="text-xs text-ink-400">{hint}</p>
      )}
    </div>
  );
}
