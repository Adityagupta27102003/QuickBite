import { lazy, Suspense } from 'react';
import { Bike, Clock, FlaskConical, MapPin, Navigation, Route, WifiOff } from 'lucide-react';
import { DeliveryTracking, OrderStatus } from '@quickbite/shared';
import { useDeliveryTracking } from '../hooks/useDeliveryTracking';
import { describeProgress, formatAge, formatDistance, formatEta, hasApproximatePoint } from '../utils/tracking';
import { Card, Spinner } from './ui';

/**
 * Leaflet and its stylesheet are a couple of hundred kilobytes that only matter
 * on one page of the app, so the map is a separate chunk fetched when an order
 * is actually being tracked.
 */
const DeliveryMap = lazy(() =>
  import('./DeliveryMap').then((module) => ({ default: module.DeliveryMap }))
);

function MapFallback() {
  return (
    <div className="flex h-72 w-full items-center justify-center rounded-2xl bg-ink-100">
      <Spinner className="text-ink-400" />
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="h-4 w-4 shrink-0 text-brand-600" />
      <span className="text-sm text-ink-600">
        <span className="font-semibold text-ink-900">{value}</span> {label}
      </span>
    </div>
  );
}

function Legend({ tracking }: { tracking: DeliveryTracking }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-500">
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-full bg-ink-800" />
        {tracking.origin?.label ?? 'Restaurant'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
        {tracking.destination?.label ?? 'Your address'}
      </span>
      {tracking.driver && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-brand-600" />
          Delivery partner
        </span>
      )}
    </div>
  );
}

/**
 * Live tracking on the order page.
 *
 * Shown from the moment the restaurant accepts, not just once a driver has the
 * food: before pickup it is the route the order will travel, which is useful
 * context and means the map does not appear out of nowhere mid-delivery. What
 * changes at pickup is that a courier marker joins it.
 *
 * Everything uncertain is labelled rather than smoothed over - a stale fix, an
 * address pinned only to its city, a simulated courier. A map is unusually good
 * at implying precision it does not have.
 */
export function DeliveryTrackingCard({ orderId, status }: { orderId: string; status: OrderStatus }) {
  const { data: tracking, isLoading, isError } = useDeliveryTracking(orderId, status);

  if (isLoading) {
    return (
      <Card className="p-6">
        <MapFallback />
      </Card>
    );
  }

  // Tracking is an extra, not the order. If it is unavailable the rest of the
  // page is still the order the customer came to see.
  if (isError || !tracking) return null;
  if (!tracking.origin && !tracking.destination) return null;

  const eta = formatEta(tracking.etaMinutes);
  const distance = formatDistance(tracking.distanceRemainingKm);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 px-6 py-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink-400">
            <Navigation className="h-4 w-4" />
            {tracking.trackable ? 'Live tracking' : 'Delivery route'}
          </h2>
          <p className="mt-1 text-sm text-ink-600">{describeProgress(tracking)}</p>
        </div>

        {tracking.trackable && eta && !tracking.stale && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-sm font-bold text-brand-700">
            <Bike className="h-4 w-4" />
            {eta}
          </span>
        )}
        {tracking.stale && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
            <WifiOff className="h-3.5 w-3.5" />
            Signal lost
          </span>
        )}
      </div>

      <div className="space-y-4 p-6">
        <Suspense fallback={<MapFallback />}>
          <DeliveryMap tracking={tracking} />
        </Suspense>

        <Legend tracking={tracking} />

        <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-ink-100 pt-4">
          {distance && <Stat icon={Route} label="to go" value={distance} />}
          {tracking.driver && (
            <Stat icon={Clock} label="updated" value={formatAge(tracking.driver.recordedAt)} />
          )}
        </div>

        {/* Honesty notes. Each is only shown when it actually applies. */}
        <div className="space-y-1.5">
          {tracking.simulated && (
            <p className="flex items-start gap-1.5 text-xs text-ink-500">
              <FlaskConical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
              This delivery is being driven by a simulated courier for demonstration.
            </p>
          )}
          {hasApproximatePoint(tracking) && (
            <p className="flex items-start gap-1.5 text-xs text-ink-500">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
              Some points are approximate - an address without exact coordinates is shown at its
              city centre.
            </p>
          )}
          {tracking.route?.provider === 'straight-line' && (
            <p className="flex items-start gap-1.5 text-xs text-ink-500">
              <Route className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
              The dashed line is a direct-distance estimate, not a road route, so the real journey
              will be a little longer.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}
