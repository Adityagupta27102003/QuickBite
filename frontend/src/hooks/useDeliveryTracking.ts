import { useQuery } from '@tanstack/react-query';
import { OrderStatus } from '@quickbite/shared';
import { getTracking } from '../api/tracking';

/** Cache key, shared with the socket handler that patches live positions in. */
export const trackingKey = (orderId: string) => ['tracking', orderId];

/** Matches the server's trail cap, so a patched trail is trimmed the same way. */
export const TRAIL_LIMIT = 60;

/**
 * How often to ask the server for the whole picture.
 *
 * Positions normally arrive over the WebSocket the moment the driver reports
 * one, so this is the fallback, not the mechanism: it covers a dropped socket,
 * a tab that was asleep, and the first load. Frequent enough that a customer
 * with a broken socket still sees movement, rare enough that a page left open
 * is not hammering the service.
 */
const POLL_MS = 15_000;

/**
 * The delivery as the customer sees it.
 *
 * Only polls while the order could actually be moving. A delivered order's map
 * is a final picture, and an order still in the kitchen only needs the route
 * preview, so neither is worth a request every fifteen seconds.
 */
export function useDeliveryTracking(orderId: string, status: OrderStatus | undefined) {
  const live = status === OrderStatus.PICKED_UP;
  const worthShowing =
    live ||
    status === OrderStatus.CONFIRMED ||
    status === OrderStatus.PREPARING ||
    status === OrderStatus.READY;

  return useQuery({
    queryKey: trackingKey(orderId),
    queryFn: () => getTracking(orderId),
    enabled: !!orderId && worthShowing,
    refetchInterval: live ? POLL_MS : false,
    // A position is worthless the moment it is superseded; never serve one from
    // cache on a remount without checking.
    staleTime: 0,
    retry: 1,
  });
}
