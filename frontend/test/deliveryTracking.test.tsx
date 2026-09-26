import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { DeliveryTracking, DriverPosition, OrderStatus } from '@quickbite/shared';

/**
 * Leaflet needs a real layout engine to place tiles, which jsdom does not have,
 * so the map itself is stubbed. What these tests cover is the wrapper around it:
 * what it says about an uncertain position, and - the part with teeth - that a
 * position arriving over the socket patches the map without invalidating every
 * other query on the page.
 */
vi.mock('../src/components/DeliveryMap', () => ({
  DeliveryMap: ({ tracking }: { tracking: DeliveryTracking }) => (
    <div data-testid="map" data-driver={tracking.driver ? `${tracking.driver.lat},${tracking.driver.lng}` : 'none'} />
  ),
}));

const getTracking = vi.fn();
vi.mock('../src/api/tracking', () => ({
  getTracking: (...a: unknown[]) => getTracking(...a),
  reportPosition: vi.fn(),
  setSimulation: vi.fn(),
  getTrackingCapabilities: vi.fn(),
}));

const { DeliveryTrackingCard } = await import('../src/components/DeliveryTrackingCard');
const { useNotificationSocket } = await import('../src/hooks/useNotificationSocket');
const { trackingKey } = await import('../src/hooks/useDeliveryTracking');
const { useAuthStore } = await import('../src/store/authStore');

const RESTAURANT = { lat: 18.51, lng: 73.84, label: 'Smoke Kitchen', approximate: false };
const HOME = { lat: 18.53, lng: 73.86, label: '12 MG Road', approximate: false };

function driver(overrides: Partial<DriverPosition> = {}): DriverPosition {
  return {
    lat: 18.52,
    lng: 73.85,
    heading: 45,
    speedKph: 20,
    accuracyM: 8,
    source: 'gps',
    recordedAt: new Date().toISOString(),
    ...overrides,
  };
}

function tracking(overrides: Partial<DeliveryTracking> = {}): DeliveryTracking {
  return {
    orderId: 'order-1',
    status: OrderStatus.PICKED_UP,
    trackable: true,
    origin: RESTAURANT,
    destination: HOME,
    route: { points: [RESTAURANT, HOME], distanceKm: 3.1, provider: 'straight-line' },
    driver: driver(),
    trail: [],
    stale: false,
    etaMinutes: 9,
    distanceRemainingKm: 2.4,
    simulated: false,
    ...overrides,
  };
}

function wrapper(client: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DeliveryTrackingCard', () => {
  async function renderCard(data: DeliveryTracking, status = OrderStatus.PICKED_UP) {
    getTracking.mockResolvedValue(data);
    const client = newClient();
    render(<DeliveryTrackingCard orderId="order-1" status={status} />, { wrapper: wrapper(client) });
    await waitFor(() => expect(screen.getByTestId('map')).toBeInTheDocument());
  }

  it('shows the ETA and the distance while a delivery is live', async () => {
    await renderCard(tracking());

    expect(screen.getByText('Live tracking')).toBeInTheDocument();
    expect(screen.getByText('9 mins away')).toBeInTheDocument();
    expect(screen.getByText('2.4 km')).toBeInTheDocument();
  });

  it('calls it a route, not live tracking, before the order is picked up', async () => {
    await renderCard(
      tracking({ status: OrderStatus.PREPARING, trackable: false, driver: null, etaMinutes: null }),
      OrderStatus.PREPARING
    );

    expect(screen.getByText('Delivery route')).toBeInTheDocument();
    expect(screen.queryByText('Live tracking')).not.toBeInTheDocument();
  });

  it('replaces the ETA with a signal warning when the fix is stale', async () => {
    await renderCard(tracking({ stale: true }));

    expect(screen.getByText('Signal lost')).toBeInTheDocument();
    expect(screen.queryByText('9 mins away')).not.toBeInTheDocument();
  });

  it('says when a courier is simulated, so the map is never mistaken for real', async () => {
    await renderCard(tracking({ simulated: true }));

    expect(screen.getByText(/simulated courier/i)).toBeInTheDocument();
  });

  it('does not claim a simulation when there is none', async () => {
    await renderCard(tracking());

    expect(screen.queryByText(/simulated courier/i)).not.toBeInTheDocument();
  });

  it('admits when a point is only the city centre', async () => {
    await renderCard(tracking({ destination: { ...HOME, approximate: true } }));

    expect(screen.getByText(/approximate/i)).toBeInTheDocument();
  });

  it('admits that the dashed line is not a road route', async () => {
    await renderCard(tracking());

    expect(screen.getByText(/not a road route/i)).toBeInTheDocument();
  });

  it('renders nothing rather than an empty map when neither end has coordinates', async () => {
    getTracking.mockResolvedValue(tracking({ origin: null, destination: null, route: null }));
    const client = newClient();
    const { container } = render(<DeliveryTrackingCard orderId="order-1" status={OrderStatus.PICKED_UP} />, {
      wrapper: wrapper(client),
    });

    // Waiting on the container rather than on the absent map: the map is also
    // absent while the query is still loading, so that alone proves nothing.
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('stays out of the way when tracking fails - the order page is still the order', async () => {
    getTracking.mockRejectedValue(new Error('tracking down'));
    const client = newClient();
    const { container } = render(<DeliveryTrackingCard orderId="order-1" status={OrderStatus.PICKED_UP} />, {
      wrapper: wrapper(client),
    });

    // The query retries once before giving up, so this outlasts that.
    await waitFor(() => expect(container).toBeEmptyDOMElement(), { timeout: 4000 });
  });
});

describe('useNotificationSocket', () => {
  class FakeSocket {
    static last: FakeSocket | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    close = vi.fn();
    constructor(public url: string) {
      FakeSocket.last = this;
    }
  }

  const original = globalThis.WebSocket;

  beforeEach(() => {
    (globalThis as any).WebSocket = FakeSocket;
    FakeSocket.last = null;
    useAuthStore.setState({ accessToken: 'test-token' } as never);
  });

  afterEach(() => {
    (globalThis as any).WebSocket = original;
    useAuthStore.setState({ accessToken: null } as never);
  });

  function send(payload: unknown) {
    FakeSocket.last?.onmessage?.({ data: JSON.stringify(payload) });
  }

  const position = driver({ lat: 18.525, lng: 73.855 });
  const locationMessage = {
    type: 'delivery_location',
    orderId: 'order-1',
    position,
    etaMinutes: 4,
    timestamp: position.recordedAt,
  };

  it('patches a pushed position straight into the tracking cache', () => {
    const client = newClient();
    client.setQueryData(trackingKey('order-1'), tracking());
    renderHook(() => useNotificationSocket(), { wrapper: wrapper(client) });

    send(locationMessage);

    const patched = client.getQueryData<DeliveryTracking>(trackingKey('order-1'))!;
    expect(patched.driver).toEqual(position);
    expect(patched.etaMinutes).toBe(4);
    expect(patched.stale).toBe(false);
  });

  it('clears a stale flag when a fresh position arrives', () => {
    const client = newClient();
    client.setQueryData(trackingKey('order-1'), tracking({ stale: true }));
    renderHook(() => useNotificationSocket(), { wrapper: wrapper(client) });

    send(locationMessage);

    expect(client.getQueryData<DeliveryTracking>(trackingKey('order-1'))!.stale).toBe(false);
  });

  it('extends the trail behind the marker', () => {
    const client = newClient();
    client.setQueryData(trackingKey('order-1'), tracking({ trail: [{ lat: 18.51, lng: 73.84 }] }));
    renderHook(() => useNotificationSocket(), { wrapper: wrapper(client) });

    send(locationMessage);

    const trail = client.getQueryData<DeliveryTracking>(trackingKey('order-1'))!.trail;
    expect(trail).toHaveLength(2);
    expect(trail[1]).toEqual({ lat: 18.525, lng: 73.855 });
  });

  it('caps the trail, so a long delivery cannot grow the cache without bound', () => {
    const client = newClient();
    const long = Array.from({ length: 60 }, (_, i) => ({ lat: 18.5 + i / 10_000, lng: 73.8 }));
    client.setQueryData(trackingKey('order-1'), tracking({ trail: long }));
    renderHook(() => useNotificationSocket(), { wrapper: wrapper(client) });

    send(locationMessage);

    expect(client.getQueryData<DeliveryTracking>(trackingKey('order-1'))!.trail).toHaveLength(60);
  });

  /**
   * The reason positions are patched rather than invalidated. A driver reports
   * every few seconds; if each push invalidated the order and notification
   * queries, an open order page would refetch itself on a timer forever.
   */
  it('does not invalidate the other queries for a position push', () => {
    const client = newClient();
    client.setQueryData(trackingKey('order-1'), tracking());
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderHook(() => useNotificationSocket(), { wrapper: wrapper(client) });

    send(locationMessage);

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('does not notify the caller about a position - it is not news', () => {
    const client = newClient();
    client.setQueryData(trackingKey('order-1'), tracking());
    const onMessage = vi.fn();
    renderHook(() => useNotificationSocket(onMessage), { wrapper: wrapper(client) });

    send(locationMessage);

    expect(onMessage).not.toHaveBeenCalled();
  });

  it('ignores a position for an order that is not being watched', () => {
    const client = newClient();
    renderHook(() => useNotificationSocket(), { wrapper: wrapper(client) });

    send({ ...locationMessage, orderId: 'some-other-order' });

    expect(client.getQueryData(trackingKey('some-other-order'))).toBeUndefined();
  });

  it('still invalidates and notifies for a real notification', () => {
    const client = newClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const onMessage = vi.fn();
    renderHook(() => useNotificationSocket(onMessage), { wrapper: wrapper(client) });

    send({ id: 'n1', type: 'order_update', title: 'Order update', message: 'On the way' });

    expect(invalidate).toHaveBeenCalled();
    expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }));
  });

  it('shrugs off a malformed frame', () => {
    const client = newClient();
    renderHook(() => useNotificationSocket(), { wrapper: wrapper(client) });

    expect(() => FakeSocket.last?.onmessage?.({ data: 'not json' })).not.toThrow();
  });
});
