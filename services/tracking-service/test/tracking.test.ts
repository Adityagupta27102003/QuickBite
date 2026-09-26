import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderStatus } from '@quickbite/shared';
import { CUSTOMER, DRIVER, OTHER_DRIVER, RESTAURANT, makeOrder, mockRequest, mockResponse } from './helpers';

/**
 * The controller is the whole authorization surface of this service, so these
 * tests are mostly about who is refused. The two cross-service clients and the
 * Redis store are mocked; what is under test is the decision, not the plumbing.
 */

const getOrderAs = vi.fn();
const getRestaurantLocation = vi.fn();
const publishEvent = vi.fn();
const savePosition = vi.fn();
const getPosition = vi.fn();
const getTrail = vi.fn();
const getSimulation = vi.fn();
const startSimulation = vi.fn();
const stopSimulation = vi.fn();
const handOverFromSimulation = vi.fn();

vi.mock('../src/clients/orderClient', () => ({ getOrderAs: (...a: unknown[]) => getOrderAs(...a) }));
vi.mock('../src/clients/restaurantClient', () => ({
  getRestaurantLocation: (...a: unknown[]) => getRestaurantLocation(...a),
}));
vi.mock('../src/config/kafka', () => ({
  publishEvent: (...a: unknown[]) => publishEvent(...a),
  KAFKA_TOPICS: { DELIVERY_LOCATION: 'delivery.location' },
}));
vi.mock('../src/utils/positionStore', () => ({
  savePosition: (...a: unknown[]) => savePosition(...a),
  getPosition: (...a: unknown[]) => getPosition(...a),
  getTrail: (...a: unknown[]) => getTrail(...a),
  getSimulation: (...a: unknown[]) => getSimulation(...a),
  startSimulation: (...a: unknown[]) => startSimulation(...a),
  stopSimulation: (...a: unknown[]) => stopSimulation(...a),
  handOverFromSimulation: (...a: unknown[]) => handOverFromSimulation(...a),
}));

const { getCapabilities, getTracking, reportPosition, setSimulation } = await import(
  '../src/controllers/tracking.controller'
);

const VALID_FIX = { lat: 18.521, lng: 73.857 };

beforeEach(() => {
  vi.clearAllMocks();
  getOrderAs.mockResolvedValue({ ok: true, order: makeOrder() });
  getRestaurantLocation.mockResolvedValue(RESTAURANT);
  getPosition.mockResolvedValue(null);
  getTrail.mockResolvedValue([]);
  getSimulation.mockResolvedValue(null);
  publishEvent.mockResolvedValue(undefined);
  savePosition.mockResolvedValue(undefined);
});

describe('getTracking', () => {
  it('returns the delivery for someone order-service lets read the order', async () => {
    const res = mockResponse();
    await getTracking(mockRequest({ params: { orderId: 'order-1' }, user: CUSTOMER }), res.res);

    expect(res.status()).toBe(200);
    expect(res.body().data.orderId).toBe('order-1');
    expect(res.body().data.destination).toMatchObject({ approximate: false });
  });

  it('forwards the caller own token rather than reading the order as itself', async () => {
    const res = mockResponse();
    await getTracking(
      mockRequest({ params: { orderId: 'order-1' }, user: CUSTOMER, token: 'customer-token' }),
      res.res
    );

    expect(getOrderAs).toHaveBeenCalledWith('order-1', 'customer-token');
  });

  it('refuses whoever order-service refuses, with the same status', async () => {
    getOrderAs.mockResolvedValue({ ok: false, status: 403, message: 'You do not have access to this order' });
    const res = mockResponse();
    await getTracking(mockRequest({ params: { orderId: 'order-1' }, user: CUSTOMER }), res.res);

    expect(res.status()).toBe(403);
    expect(res.body().error).toBe('You do not have access to this order');
  });

  it('passes a 404 through for an order that does not exist', async () => {
    getOrderAs.mockResolvedValue({ ok: false, status: 404, message: 'Order not found' });
    const res = mockResponse();
    await getTracking(mockRequest({ params: { orderId: 'nope' }, user: CUSTOMER }), res.res);

    expect(res.status()).toBe(404);
  });

  it('does not read a position for an order that is not out for delivery', async () => {
    getOrderAs.mockResolvedValue({ ok: true, order: makeOrder({ status: OrderStatus.DELIVERED }) });
    const res = mockResponse();
    await getTracking(mockRequest({ params: { orderId: 'order-1' }, user: CUSTOMER }), res.res);

    expect(getPosition).not.toHaveBeenCalled();
    expect(res.body().data.driver).toBeNull();
    expect(res.body().data.trackable).toBe(false);
  });

  it('still draws the route for an order in the kitchen, as a preview', async () => {
    getOrderAs.mockResolvedValue({ ok: true, order: makeOrder({ status: OrderStatus.PREPARING }) });
    const res = mockResponse();
    await getTracking(mockRequest({ params: { orderId: 'order-1' }, user: CUSTOMER }), res.res);

    expect(res.body().data.route).not.toBeNull();
    expect(res.body().data.etaMinutes).toBeNull();
  });

  it('still answers when restaurant-service is unreachable', async () => {
    getRestaurantLocation.mockResolvedValue(null);
    const res = mockResponse();
    await getTracking(mockRequest({ params: { orderId: 'order-1' }, user: CUSTOMER }), res.res);

    expect(res.status()).toBe(200);
    expect(res.body().data.origin).toBeNull();
    expect(res.body().data.destination).not.toBeNull();
  });

  it('reports a 500 rather than a partial answer when the store fails', async () => {
    getPosition.mockRejectedValue(new Error('redis down'));
    const res = mockResponse();
    await getTracking(mockRequest({ params: { orderId: 'order-1' }, user: CUSTOMER }), res.res);

    expect(res.status()).toBe(500);
  });
});

describe('reportPosition', () => {
  const driverRequest = (body: unknown = VALID_FIX, user = DRIVER) =>
    mockRequest({ params: { orderId: 'order-1' }, body, user });

  it('records a fix from the assigned driver', async () => {
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(res.status()).toBe(200);
    expect(savePosition).toHaveBeenCalledWith(
      'order-1',
      expect.objectContaining({ lat: 18.521, lng: 73.857, source: 'gps' })
    );
  });

  it('refuses a driver who is not the one carrying the order', async () => {
    const res = mockResponse();
    await reportPosition(driverRequest(VALID_FIX, OTHER_DRIVER), res.res);

    expect(res.status()).toBe(403);
    expect(savePosition).not.toHaveBeenCalled();
  });

  it('refuses an order with no driver assigned at all', async () => {
    getOrderAs.mockResolvedValue({
      ok: true,
      order: makeOrder({ driver_id: null, status: OrderStatus.READY }),
    });
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(res.status()).toBe(403);
    expect(savePosition).not.toHaveBeenCalled();
  });

  it.each([OrderStatus.READY, OrderStatus.DELIVERED, OrderStatus.CANCELLED])(
    'refuses a position for an order that is %s',
    async (status) => {
      getOrderAs.mockResolvedValue({ ok: true, order: makeOrder({ status }) });
      const res = mockResponse();
      await reportPosition(driverRequest(), res.res);

      expect(res.status()).toBe(409);
      expect(savePosition).not.toHaveBeenCalled();
    }
  );

  it('publishes the position so it reaches the customer socket', async () => {
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(publishEvent).toHaveBeenCalledWith(
      'delivery.location',
      expect.objectContaining({ orderId: 'order-1', userId: CUSTOMER.userId, driverId: DRIVER.userId })
    );
  });

  it('still accepts the ping when publishing fails - the position is already stored', async () => {
    publishEvent.mockRejectedValue(new Error('broker down'));
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(res.status()).toBe(200);
    expect(savePosition).toHaveBeenCalled();
  });

  it.each([
    ['a latitude past the pole', { lat: 91, lng: 0 }],
    ['a longitude past the date line', { lat: 0, lng: 181 }],
    ['a missing longitude', { lat: 18.5 }],
    ['coordinates sent as strings', { lat: '18.5', lng: '73.8' }],
    ['an impossible heading', { lat: 18.5, lng: 73.8, heading: 400 }],
    ['a negative accuracy', { lat: 18.5, lng: 73.8, accuracyM: -1 }],
  ])('rejects %s', async (_label, body) => {
    const res = mockResponse();
    await reportPosition(driverRequest(body), res.res);

    expect(res.status()).toBe(400);
    expect(savePosition).not.toHaveBeenCalled();
  });

  it('accepts the optional fields when the device reports them', async () => {
    const res = mockResponse();
    await reportPosition(driverRequest({ ...VALID_FIX, heading: 180, speedKph: 24, accuracyM: 5 }), res.res);

    expect(savePosition).toHaveBeenCalledWith(
      'order-1',
      expect.objectContaining({ heading: 180, speedKph: 24, accuracyM: 5 })
    );
  });

  it('stores nulls, not undefined, when the device omits them', async () => {
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(savePosition).toHaveBeenCalledWith(
      'order-1',
      expect.objectContaining({ heading: null, speedKph: null, accuracyM: null })
    );
  });

  it('rejects a fix that jumped further than any vehicle could', async () => {
    getPosition.mockResolvedValue({
      lat: 18.52,
      lng: 73.85,
      heading: null,
      speedKph: null,
      accuracyM: null,
      source: 'gps',
      recordedAt: new Date(Date.now() - 5_000).toISOString(),
    });
    const res = mockResponse();
    // Mumbai, five seconds after being in Pune.
    await reportPosition(driverRequest({ lat: 19.076, lng: 72.8777 }), res.res);

    expect(res.status()).toBe(422);
    expect(savePosition).not.toHaveBeenCalled();
  });

  it('lets a real fix take over from a simulated courier, however far apart they are', async () => {
    getPosition.mockResolvedValue({
      lat: 18.52,
      lng: 73.85,
      heading: null,
      speedKph: null,
      accuracyM: null,
      source: 'simulated',
      recordedAt: new Date(Date.now() - 5_000).toISOString(),
    });
    getSimulation.mockResolvedValue({ orderId: 'order-1' });
    const res = mockResponse();
    // The driver's real device is in Mumbai while the simulation drove in Pune.
    await reportPosition(driverRequest({ lat: 19.076, lng: 72.8777 }), res.res);

    expect(res.status()).toBe(200);
    expect(handOverFromSimulation).toHaveBeenCalledWith('order-1');
    expect(savePosition).toHaveBeenCalledWith('order-1', expect.objectContaining({ source: 'gps' }));
  });

  it('leaves the trail alone when no simulation was involved', async () => {
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(handOverFromSimulation).not.toHaveBeenCalled();
  });

  it('returns an ETA alongside the stored position', async () => {
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(typeof res.body().data.etaMinutes).toBe('number');
  });

  it('reports no ETA when the destination has no coordinates', async () => {
    getOrderAs.mockResolvedValue({
      ok: true,
      order: makeOrder({ delivery_address: { street: 'x', city: 'Atlantis', pincode: '1' } }),
    });
    const res = mockResponse();
    await reportPosition(driverRequest(), res.res);

    expect(res.status()).toBe(200);
    expect(res.body().data.etaMinutes).toBeNull();
  });
});

describe('setSimulation', () => {
  const driverRequest = (enabled: boolean, user = DRIVER) =>
    mockRequest({ params: { orderId: 'order-1' }, body: { enabled }, user });

  it('starts a courier between the two resolved points', async () => {
    const res = mockResponse();
    await setSimulation(driverRequest(true), res.res);

    expect(res.status()).toBe(200);
    expect(startSimulation).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        driverId: DRIVER.userId,
        from: { lat: RESTAURANT.lat, lng: RESTAURANT.lng },
      })
    );
  });

  it('stops one on request', async () => {
    const res = mockResponse();
    await setSimulation(driverRequest(false), res.res);

    expect(stopSimulation).toHaveBeenCalledWith('order-1');
    expect(res.body().data.simulated).toBe(false);
  });

  it('refuses a driver who is not carrying the order', async () => {
    const res = mockResponse();
    await setSimulation(driverRequest(true, OTHER_DRIVER), res.res);

    expect(res.status()).toBe(403);
    expect(startSimulation).not.toHaveBeenCalled();
  });

  it('refuses to start one for an order that is not out for delivery', async () => {
    getOrderAs.mockResolvedValue({ ok: true, order: makeOrder({ status: OrderStatus.READY }) });
    const res = mockResponse();
    await setSimulation(driverRequest(true), res.res);

    expect(res.status()).toBe(409);
    expect(startSimulation).not.toHaveBeenCalled();
  });

  it('lets a driver stop one even after the order has moved on', async () => {
    getOrderAs.mockResolvedValue({ ok: true, order: makeOrder({ status: OrderStatus.DELIVERED }) });
    const res = mockResponse();
    await setSimulation(driverRequest(false), res.res);

    expect(res.status()).toBe(200);
    expect(stopSimulation).toHaveBeenCalledWith('order-1');
  });

  it('refuses when there is nowhere to drive between', async () => {
    getRestaurantLocation.mockResolvedValue(null);
    const res = mockResponse();
    await setSimulation(driverRequest(true), res.res);

    expect(res.status()).toBe(409);
    expect(startSimulation).not.toHaveBeenCalled();
  });

  const gpsFix = (secondsAgo: number) => ({
    lat: 18.52,
    lng: 73.85,
    heading: null,
    speedKph: null,
    accuracyM: null,
    source: 'gps',
    recordedAt: new Date(Date.now() - secondsAgo * 1000).toISOString(),
  });

  it('refuses to start while the driver is sharing a live real location', async () => {
    getPosition.mockResolvedValue(gpsFix(5));
    const res = mockResponse();
    await setSimulation(driverRequest(true), res.res);

    expect(res.status()).toBe(409);
    expect(startSimulation).not.toHaveBeenCalled();
  });

  it('starts once the real location has gone stale', async () => {
    getPosition.mockResolvedValue(gpsFix(60 * 60));
    const res = mockResponse();
    await setSimulation(driverRequest(true), res.res);

    expect(res.status()).toBe(200);
    expect(startSimulation).toHaveBeenCalled();
  });

  it('rejects a body that does not say what to do', async () => {
    const res = mockResponse();
    await setSimulation(mockRequest({ params: { orderId: 'order-1' }, body: {}, user: DRIVER }), res.res);

    expect(res.status()).toBe(400);
  });
});

describe('getCapabilities', () => {
  it('tells the driver UI whether to offer the simulator at all', () => {
    const res = mockResponse();
    getCapabilities(mockRequest({ user: DRIVER }), res.res);

    expect(res.status()).toBe(200);
    expect(typeof res.body().data.simulationEnabled).toBe('boolean');
  });
});
