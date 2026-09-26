import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { reportPosition } from '../api/tracking';

/**
 * The driver's side of live tracking.
 *
 * Sharing is explicit and per-delivery: it starts when the driver turns it on
 * and stops when they turn it off, when the component unmounts, or when the
 * order leaves their hands (the server refuses a position for an order that is
 * not out for delivery, so it cannot outlive the delivery even if this hook is
 * still running).
 */

export type SharingState =
  | { kind: 'off' }
  | { kind: 'starting' }
  | { kind: 'sharing'; sentAt: number | null }
  | { kind: 'denied' }
  | { kind: 'unsupported' }
  /** The order is no longer this driver's to report on. */
  | { kind: 'ended' }
  | { kind: 'error'; message: string };

/**
 * Minimum gap between uploads. The browser can fire watchPosition several times
 * a second; a courier's position is not interesting at that rate, and posting it
 * would be the app's most expensive request by an order of magnitude.
 */
const MIN_UPLOAD_INTERVAL_MS = 8_000;

export function useLocationSharing(orderId: string) {
  const [state, setState] = useState<SharingState>({ kind: 'off' });
  const watchRef = useRef<number | null>(null);
  const lastSentRef = useRef(0);
  const inFlightRef = useRef(false);

  const releaseWatch = useCallback(() => {
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    releaseWatch();
    setState({ kind: 'off' });
  }, [releaseWatch]);

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setState({ kind: 'unsupported' });
      return;
    }
    if (watchRef.current !== null) return;

    setState({ kind: 'starting' });
    watchRef.current = navigator.geolocation.watchPosition(
      async (fix) => {
        const now = Date.now();
        // Throttled here rather than by asking for fewer fixes: the first fix
        // should go up immediately so the customer sees the courier at once.
        if (inFlightRef.current || (lastSentRef.current && now - lastSentRef.current < MIN_UPLOAD_INTERVAL_MS)) {
          return;
        }
        inFlightRef.current = true;
        try {
          await reportPosition(orderId, {
            lat: fix.coords.latitude,
            lng: fix.coords.longitude,
            heading: Number.isFinite(fix.coords.heading) ? fix.coords.heading : null,
            speedKph:
              fix.coords.speed != null && Number.isFinite(fix.coords.speed)
                ? Number((fix.coords.speed * 3.6).toFixed(1))
                : null,
            accuracyM: Number.isFinite(fix.coords.accuracy) ? Math.round(fix.coords.accuracy) : null,
          });
          lastSentRef.current = now;
          setState({ kind: 'sharing', sentAt: now });
        } catch (err) {
          // A 403 or 409 means the order is no longer this driver's to report on
          // - they delivered it, or it was cancelled. Retrying every few seconds
          // would fail forever and keep the GPS radio busy, so sharing stops.
          if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
            releaseWatch();
            setState({ kind: 'ended' });
            return;
          }
          // Any other failure may well succeed on the next fix, so keep going -
          // but the driver should know it is not getting through.
          setState({ kind: 'error', message: err instanceof Error ? err.message : 'Could not send location' });
        } finally {
          inFlightRef.current = false;
        }
      },
      (err) => {
        setState(err.code === err.PERMISSION_DENIED ? { kind: 'denied' } : { kind: 'error', message: err.message });
        releaseWatch();
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 }
    );
  }, [orderId, releaseWatch]);

  // Leaving the page must release the GPS watch, or the browser keeps the
  // device's radio busy for a delivery nobody is looking at. Only the watch is
  // released here - setting state during unmount would be pointless.
  useEffect(() => releaseWatch, [releaseWatch]);

  const sharing = state.kind === 'sharing' || state.kind === 'starting';

  return { state, sharing, start, stop, toggle: () => (sharing ? stop() : start()) };
}
