import { OrderStatusChangedEvent } from '@quickbite/shared';
import { clearTracking } from '../utils/positionStore';

/**
 * A delivery that has ended stops being tracked.
 *
 * The TTL on every key means nothing leaks in the long run, and getTracking
 * already refuses to read a position for an order that is not out for delivery -
 * so this is not what makes the feature safe. What it does is make it prompt: a
 * simulated courier stops driving the instant the real driver marks the order
 * delivered instead of finishing its run, and the keys go away now rather than
 * in fifteen minutes.
 *
 * Idempotent by construction: deleting keys that are already gone is a no-op, so
 * Kafka redelivering the event costs nothing.
 */
export async function handleOrderFinished(raw: string): Promise<void> {
  const event = JSON.parse(raw) as OrderStatusChangedEvent;
  if (!event.orderId) return;
  await clearTracking(event.orderId);
}
