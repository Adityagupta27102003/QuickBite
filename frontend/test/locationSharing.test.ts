import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

/**
 * The driver's side of tracking. Two behaviours here are worth pinning down
 * because both fail quietly: the upload throttle (the browser can fire a fix
 * several times a second, and posting each one would be the app's most expensive
 * request by far) and stopping for good once the order is no longer the driver's
 * to report on, rather than retrying a doomed request every few seconds while
 * holding the GPS radio open.
 */

const reportPosition = vi.fn();
vi.mock('../src/api/tracking', () => ({
  reportPosition: (...a: unknown[]) => reportPosition(...a),
  getTracking: vi.fn(),
  setSimulation: vi.fn(),
  getTrackingCapabilities: vi.fn(),
}));

const { useLocationSharing } = await import('../src/hooks/useLocationSharing');
const { ApiError } = await import('../src/api/client');

type SuccessCallback = (fix: GlobalGeolocationPosition) => void;
type ErrorCallback = (err: { code: number; PERMISSION_DENIED: number; message: string }) => void;
interface GlobalGeolocationPosition {
  coords: {
    latitude: number;
    longitude: number;
    heading: number | null;
    speed: number | null;
    accuracy: number;
  };
}

let onSuccess: SuccessCallback | null = null;
let onError: ErrorCallback | null = null;
const clearWatch = vi.fn();

function fix(lat = 18.52, lng = 73.85): GlobalGeolocationPosition {
  return { coords: { latitude: lat, longitude: lng, heading: 45, speed: 5, accuracy: 9 } };
}

beforeEach(() => {
  vi.clearAllMocks();
  onSuccess = null;
  onError = null;
  reportPosition.mockResolvedValue({ position: {}, etaMinutes: 5 });

  Object.defineProperty(globalThis.navigator, 'geolocation', {
    configurable: true,
    value: {
      watchPosition: vi.fn((success: SuccessCallback, error: ErrorCallback) => {
        onSuccess = success;
        onError = error;
        return 1;
      }),
      clearWatch,
      getCurrentPosition: vi.fn(),
    },
  });
});

// The stub is redefined by beforeEach for every test, so it is deliberately not
// torn down here: testing-library's own cleanup unmounts the hook after this
// file's hooks run, and that unmount releases the GPS watch.

describe('useLocationSharing', () => {
  it('starts off, and never shares without being asked', () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));

    expect(result.current.state).toEqual({ kind: 'off' });
    expect(result.current.sharing).toBe(false);
    expect(navigator.geolocation.watchPosition).not.toHaveBeenCalled();
  });

  it('waits for a fix once started', () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));

    act(() => result.current.start());

    expect(result.current.state).toEqual({ kind: 'starting' });
    expect(result.current.sharing).toBe(true);
  });

  it('uploads the first fix immediately, converting m/s to km/h', async () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());

    await act(async () => {
      onSuccess!(fix());
    });

    expect(reportPosition).toHaveBeenCalledWith('order-1', {
      lat: 18.52,
      lng: 73.85,
      heading: 45,
      speedKph: 18,
      accuracyM: 9,
    });
    await waitFor(() => expect(result.current.state.kind).toBe('sharing'));
  });

  it('throttles the fixes that follow, instead of posting every one', async () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());

    await act(async () => {
      onSuccess!(fix());
    });
    await act(async () => {
      onSuccess!(fix(18.521, 73.851));
      onSuccess!(fix(18.522, 73.852));
    });

    expect(reportPosition).toHaveBeenCalledTimes(1);
  });

  it('releases the GPS watch when stopped', () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());
    act(() => result.current.stop());

    expect(clearWatch).toHaveBeenCalledWith(1);
    expect(result.current.state).toEqual({ kind: 'off' });
  });

  it('releases the GPS watch when the page goes away', () => {
    const { result, unmount } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());
    unmount();

    expect(clearWatch).toHaveBeenCalledWith(1);
  });

  it('reports a denied permission as such, and stops watching', async () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());

    await act(async () => {
      onError!({ code: 1, PERMISSION_DENIED: 1, message: 'denied' });
    });

    expect(result.current.state).toEqual({ kind: 'denied' });
    expect(clearWatch).toHaveBeenCalled();
  });

  it('distinguishes an unavailable position from a denied one', async () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());

    await act(async () => {
      onError!({ code: 2, PERMISSION_DENIED: 1, message: 'position unavailable' });
    });

    expect(result.current.state).toEqual({ kind: 'error', message: 'position unavailable' });
  });

  it('keeps sharing after a transient upload failure - the next fix may work', async () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());

    reportPosition.mockRejectedValueOnce(new ApiError('server exploded', 500));
    await act(async () => {
      onSuccess!(fix());
    });

    expect(result.current.state.kind).toBe('error');
    // Still watching: the watch is what would have to be released to give up.
    expect(clearWatch).not.toHaveBeenCalled();
  });

  /**
   * The point of the 'ended' state. A driver who marked an order delivered with
   * sharing left on would otherwise post a doomed request every few seconds for
   * as long as the page stayed open, holding the GPS radio the whole time.
   */
  it.each([
    ['403 - no longer this driver\'s order', 403],
    ['409 - no longer out for delivery', 409],
  ])('stops for good on %s', async (_label, status) => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());

    reportPosition.mockRejectedValueOnce(new ApiError('nope', status));
    await act(async () => {
      onSuccess!(fix());
    });

    expect(result.current.state).toEqual({ kind: 'ended' });
    expect(result.current.sharing).toBe(false);
    expect(clearWatch).toHaveBeenCalledWith(1);
  });

  it('toggles between sharing and off', () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));

    act(() => result.current.toggle());
    expect(result.current.sharing).toBe(true);

    act(() => result.current.toggle());
    expect(result.current.sharing).toBe(false);
  });

  it('says so when the browser cannot report a location at all', () => {
    // @ts-expect-error - simulating a browser without the API
    delete globalThis.navigator.geolocation;
    const { result } = renderHook(() => useLocationSharing('order-1'));

    act(() => result.current.start());

    expect(result.current.state).toEqual({ kind: 'unsupported' });
  });

  it('passes a null heading and speed through when the device has none', async () => {
    const { result } = renderHook(() => useLocationSharing('order-1'));
    act(() => result.current.start());

    await act(async () => {
      onSuccess!({ coords: { latitude: 18.52, longitude: 73.85, heading: null, speed: null, accuracy: 9 } });
    });

    expect(reportPosition).toHaveBeenCalledWith(
      'order-1',
      expect.objectContaining({ heading: null, speedKph: null })
    );
  });
});
