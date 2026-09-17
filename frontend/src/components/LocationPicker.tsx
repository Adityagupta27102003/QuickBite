import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Crosshair, Loader2, MapPin, X, Check, AlertTriangle } from 'lucide-react';
import { useLocationStore, CitySource } from '../store/locationStore';
import { useCartStore } from '../store/cartStore';
import { useCities } from '../hooks/useCities';
import { getAddresses } from '../api/addresses';
import { matchCity, sameCity, DELIVERY_RADIUS_KM } from '../utils/geo';
import { City } from '../types';
import { Button, Spinner } from './ui';

/**
 * Switching city makes whatever is in the cart undeliverable - the cart only
 * ever holds one restaurant, from the city the customer was browsing - so a
 * switch empties it. Choosing a city for the first time does not.
 */
export function useSwitchCity() {
  const current = useLocationStore((s) => s.city);
  const setCity = useLocationStore((s) => s.setCity);
  const cartHasItems = useCartStore((s) => s.items.length > 0);
  const clearCart = useCartStore((s) => s.clear);

  const wouldClearCart = (city: string) => cartHasItems && !!current && !sameCity(city, current);

  const switchTo = (city: string, source: CitySource) => {
    if (wouldClearCart(city)) clearCart();
    setCity(city, source);
  };

  return { current, wouldClearCart, switchTo };
}

type GeoState =
  | { kind: 'idle' }
  | { kind: 'locating' }
  | { kind: 'denied' }
  | { kind: 'unavailable' }
  | { kind: 'unsupported' }
  | { kind: 'outside'; nearest: City; distanceKm: number };

/** The body of the picker, shared by the header dialog and the browse page's first-visit prompt. */
export function CityChooser({ onChosen }: { onChosen?: () => void }) {
  const { data: cities, isLoading } = useCities();
  const { current, wouldClearCart, switchTo } = useSwitchCity();
  const restaurantName = useCartStore((s) => s.restaurantName);
  const [geo, setGeo] = useState<GeoState>({ kind: 'idle' });
  const [pending, setPending] = useState<{ city: string; source: CitySource } | null>(null);

  function choose(city: string, source: CitySource) {
    if (wouldClearCart(city)) {
      setPending({ city, source });
      return;
    }
    switchTo(city, source);
    onChosen?.();
  }

  function detect() {
    if (!('geolocation' in navigator)) {
      setGeo({ kind: 'unsupported' });
      return;
    }
    setGeo({ kind: 'locating' });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // Matched in the browser; the coordinates themselves go nowhere.
        const match = matchCity(cities ?? [], position.coords.latitude, position.coords.longitude);
        if (match.kind === 'inside') {
          setGeo({ kind: 'idle' });
          choose(match.city.name, 'gps');
        } else if (match.kind === 'outside') {
          setGeo({ kind: 'outside', nearest: match.nearest, distanceKm: match.distanceKm });
        } else {
          setGeo({ kind: 'unavailable' });
        }
      },
      (error) => setGeo({ kind: error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60 * 1000 }
    );
  }

  if (pending) {
    return (
      <div className="space-y-4" role="alert">
        <div className="flex gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
          <p>
            Your cart has items from <strong>{restaurantName}</strong> in {current}, which can't deliver to{' '}
            {pending.city}. Switching will empty your cart.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={() => {
              switchTo(pending.city, pending.source);
              setPending(null);
              onChosen?.();
            }}
          >
            Switch to {pending.city}
          </Button>
          <Button variant="outline" onClick={() => setPending(null)}>
            Stay in {current}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <Button
          variant="outline"
          className="w-full justify-start"
          onClick={detect}
          disabled={geo.kind === 'locating' || isLoading}
        >
          {geo.kind === 'locating' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Crosshair className="h-4 w-4 text-brand-600" />
          )}
          {geo.kind === 'locating' ? 'Finding you…' : 'Use my current location'}
        </Button>

        {geo.kind === 'denied' && (
          <p className="mt-2 text-sm text-ink-500">
            Location access is blocked. Allow it in your browser, or pick your city below.
          </p>
        )}
        {geo.kind === 'unavailable' && (
          <p className="mt-2 text-sm text-ink-500">We couldn't get your location. Pick your city below.</p>
        )}
        {geo.kind === 'unsupported' && (
          <p className="mt-2 text-sm text-ink-500">This browser can't share your location. Pick your city below.</p>
        )}
        {geo.kind === 'outside' && (
          <p className="mt-2 text-sm text-ink-600" role="status">
            We don't deliver to your area yet. The nearest city we serve is{' '}
            <strong>{geo.nearest.name}</strong>, {Math.round(geo.distanceKm)} km away - we deliver within about{' '}
            {DELIVERY_RADIUS_KM} km of a city centre.
          </p>
        )}
      </div>

      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-400">Cities we deliver in</p>
        {isLoading ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {cities?.map((city) => {
              const selected = sameCity(city.name, current);
              return (
                <li key={city.key}>
                  <button
                    onClick={() => choose(city.name, 'manual')}
                    aria-pressed={selected}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                      selected ? 'border-brand-400 bg-brand-50' : 'border-ink-200 bg-white hover:border-ink-300'
                    }`}
                  >
                    <MapPin className={`h-4 w-4 shrink-0 ${selected ? 'text-brand-600' : 'text-ink-400'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-ink-900">{city.name}</span>
                      <span className="block text-xs text-ink-500">
                        {city.restaurantCount} restaurant{city.restaurantCount === 1 ? '' : 's'}
                      </span>
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-brand-600" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Header control showing the current city, opening the chooser in a dialog. */
export function LocationPicker() {
  const city = useLocationStore((s) => s.city);
  const setCity = useLocationStore((s) => s.setCity);
  const { data: cities } = useCities();
  const [open, setOpen] = useState(false);

  // Before anyone has chosen, start from the customer's saved default address
  // when it is in a city we serve. An explicit choice is never overridden.
  const { data: addresses } = useQuery({ queryKey: ['addresses'], queryFn: getAddresses, enabled: !city });
  useEffect(() => {
    if (city || !cities || !addresses?.length) return;
    const preferred = addresses.find((a) => a.is_default) ?? addresses[0];
    const served = cities.find((c) => sameCity(c.name, preferred.city));
    if (served) setCity(served.name, 'address');
  }, [city, cities, addresses, setCity]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex min-w-0 items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-100"
        aria-haspopup="dialog"
        title="Change delivery city"
      >
        <MapPin className="h-4 w-4 shrink-0 text-brand-600" />
        <span className="max-w-[7rem] truncate">{city ?? 'Set location'}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-400" />
      </button>

      {/* Portalled to <body>: the header uses backdrop-filter, which makes it the
          containing block for fixed-position descendants - rendered in place,
          the "full-screen" overlay would be trapped inside the header's box. */}
      {open &&
        createPortal(
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-ink-900/40 px-4 pt-20 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-dialog-title"
            className="w-full max-w-md animate-fade-up rounded-2xl bg-white p-6 shadow-card-hover"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="location-dialog-title" className="text-lg font-extrabold text-ink-900">
                  Where should we deliver?
                </h2>
                <p className="mt-0.5 text-sm text-ink-500">You'll see restaurants in that city only.</p>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <CityChooser onChosen={() => setOpen(false)} />
          </div>
        </div>,
          document.body
        )}
    </>
  );
}
