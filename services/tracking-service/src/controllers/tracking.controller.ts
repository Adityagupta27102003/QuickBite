import { Response } from 'express';
import { z } from 'zod';
import {
  DriverPosition,
  KAFKA_TOPICS,
  LatLng,
  errorResponse,
  successResponse,
} from '@quickbite/shared';
import { AuthRequest } from '../middleware/auth.middleware';
import { getOrderAs } from '../clients/orderClient';
import { getRestaurantLocation } from '../clients/restaurantClient';
import { publishEvent } from '../config/kafka';
import { SIMULATION_ENABLED, SIM_TRIP_MINUTES } from '../config/tracking';
import { estimateEtaMinutes } from '../routing/straightLineRouter';
import {
  getPosition,
  getSimulation,
  getTrail,
  handOverFromSimulation,
  savePosition,
  startSimulation,
  stopSimulation,
} from '../utils/positionStore';
import {
  buildTracking,
  isPlausibleJump,
  isStale,
  isTrackable,
  resolveDestination,
  resolveOrigin,
} from '../utils/trip';

// ─── Validation Schemas ───────────────────────────────────────────

const PositionSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Compass heading from the device, when it reports one. */
  heading: z.number().min(0).max(360).nullable().optional(),
  speedKph: z.number().min(0).max(400).nullable().optional(),
  accuracyM: z.number().min(0).nullable().optional(),
});

const SimulateSchema = z.object({
  enabled: z.boolean(),
});

const BEARER_PREFIX = 'Bearer ';

/** The caller's own token, forwarded to order-service to authorize the read. */
function bearerFrom(req: AuthRequest): string {
  return (req.headers.authorization ?? '').slice(BEARER_PREFIX.length);
}

// ─── Controllers ──────────────────────────────────────────────────

/**
 * The customer's view of the delivery. Authorized by order-service, so the
 * people who can see the order are exactly the people who can see the driver,
 * and only for as long as the order lasts.
 */
export async function getTracking(req: AuthRequest, res: Response) {
  try {
    const { orderId } = req.params;
    const lookup = await getOrderAs(orderId, bearerFrom(req));
    if (!lookup.ok) return res.status(lookup.status).json(errorResponse(lookup.message));
    const { order } = lookup;

    const restaurant = await getRestaurantLocation(order.restaurant_id);

    // Not reading the position at all for a finished order means a key that
    // somehow outlived its delivery can never surface as "your driver is here".
    const trackable = isTrackable(order.status);
    const [position, trail, simulation] = trackable
      ? await Promise.all([getPosition(orderId), getTrail(orderId), getSimulation(orderId)])
      : [null, [] as LatLng[], null];

    return res.json(
      successResponse(
        buildTracking({
          order,
          restaurant,
          position,
          trail,
          simulated: !!simulation,
        })
      )
    );
  } catch (err) {
    console.error('getTracking error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

/**
 * A driver reporting where they are.
 *
 * Only the assigned driver, only while the order is in their hands. Both checks
 * matter: the first stops one driver from writing over another's delivery, and
 * the second stops a driver who has already delivered from going on
 * broadcasting their location to a customer with no reason left to see it.
 */
export async function reportPosition(req: AuthRequest, res: Response) {
  try {
    const { orderId } = req.params;
    const parsed = PositionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));

    const lookup = await getOrderAs(orderId, bearerFrom(req));
    if (!lookup.ok) return res.status(lookup.status).json(errorResponse(lookup.message));
    const { order } = lookup;

    if (!order.driver_id || order.driver_id !== req.user!.userId) {
      return res.status(403).json(errorResponse('You are not the driver for this order'));
    }
    if (!isTrackable(order.status)) {
      return res
        .status(409)
        .json(errorResponse(`An order that is ${order.status} is not out for delivery`));
    }

    const recordedAt = Date.now();
    const previous = await getPosition(orderId);
    if (!isPlausibleJump(previous, parsed.data, recordedAt)) {
      return res
        .status(422)
        .json(errorResponse('Position rejected: implausible jump from the last fix'));
    }

    // Real GPS wins over the simulator; otherwise the two would take turns
    // moving the customer's marker between two unrelated places.
    if (previous?.source === 'simulated' || (await getSimulation(orderId))) {
      await handOverFromSimulation(orderId);
    }

    const position: DriverPosition = {
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      heading: parsed.data.heading ?? null,
      speedKph: parsed.data.speedKph ?? null,
      accuracyM: parsed.data.accuracyM ?? null,
      source: 'gps',
      recordedAt: new Date(recordedAt).toISOString(),
    };
    await savePosition(orderId, position);

    const destination = resolveDestination(order.delivery_address);
    const etaMinutes = destination ? estimateEtaMinutes(position, destination) : null;

    // Fire-and-forget: the position is already stored, and the customer's next
    // poll finds it even with the broker down. Failing a driver's ping over a
    // relay problem would be the wrong trade.
    publishEvent(KAFKA_TOPICS.DELIVERY_LOCATION, {
      orderId,
      userId: order.user_id,
      driverId: order.driver_id,
      position,
      etaMinutes,
      timestamp: position.recordedAt,
    }).catch((err) => console.error('Kafka publish error:', err));

    return res.json(successResponse({ position, etaMinutes }, 'Position recorded'));
  } catch (err) {
    console.error('reportPosition error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

/**
 * Starts or stops the simulated courier for an order.
 *
 * Restricted to the driver who actually holds the delivery, exactly like a real
 * ping: a simulation the customer can see is still a claim about where their
 * food is, and only the person responsible for it gets to make that claim.
 */
export async function setSimulation(req: AuthRequest, res: Response) {
  try {
    if (!SIMULATION_ENABLED) {
      return res.status(404).json(errorResponse('Simulated tracking is disabled'));
    }

    const { orderId } = req.params;
    const parsed = SimulateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));

    const lookup = await getOrderAs(orderId, bearerFrom(req));
    if (!lookup.ok) return res.status(lookup.status).json(errorResponse(lookup.message));
    const { order } = lookup;

    if (!order.driver_id || order.driver_id !== req.user!.userId) {
      return res.status(403).json(errorResponse('You are not the driver for this order'));
    }

    if (!parsed.data.enabled) {
      await stopSimulation(orderId);
      return res.json(successResponse({ simulated: false }, 'Simulated courier stopped'));
    }

    if (!isTrackable(order.status)) {
      return res
        .status(409)
        .json(errorResponse(`An order that is ${order.status} is not out for delivery`));
    }

    // A made-up position must never replace a live real one on the customer's map.
    const current = await getPosition(orderId);
    if (current?.source === 'gps' && !isStale(current)) {
      return res
        .status(409)
        .json(errorResponse('Your real location is being shared - stop sharing to simulate the ride'));
    }

    const restaurant = await getRestaurantLocation(order.restaurant_id);
    const from = resolveOrigin(restaurant);
    const to = resolveDestination(order.delivery_address);
    if (!from || !to) {
      return res.status(409).json(errorResponse('This order has no coordinates to drive between'));
    }

    await startSimulation({
      orderId,
      userId: order.user_id,
      driverId: order.driver_id,
      from: { lat: from.lat, lng: from.lng },
      to: { lat: to.lat, lng: to.lng },
      startedAt: new Date().toISOString(),
      durationMs: SIM_TRIP_MINUTES * 60_000,
    });

    return res.json(
      successResponse(
        { simulated: true, tripMinutes: SIM_TRIP_MINUTES },
        'Simulated courier started'
      )
    );
  } catch (err) {
    console.error('setSimulation error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

/** Lets the driver UI know whether to offer the simulator at all. */
export function getCapabilities(_req: AuthRequest, res: Response) {
  return res.json(successResponse({ simulationEnabled: SIMULATION_ENABLED }));
}
