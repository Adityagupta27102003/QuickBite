import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DeliveryTracking, DriverPosition } from '@quickbite/shared';
import { useAuthStore } from '../store/authStore';
import { AppNotification } from '../types';
import { TRAIL_LIMIT, trackingKey } from './useDeliveryTracking';

const WS_URL = import.meta.env.VITE_WS_URL;

/** A driver position pushed for an order this customer is watching. */
interface DeliveryLocationMessage {
  type: 'delivery_location';
  orderId: string;
  position: DriverPosition;
  etaMinutes: number | null;
  timestamp: string;
}

type SocketMessage = AppNotification | DeliveryLocationMessage;

function isDeliveryLocation(message: SocketMessage): message is DeliveryLocationMessage {
  return message.type === 'delivery_location';
}

// One persistent socket per logged-in session; invalidates the queries that
// display live data (orders, notifications) whenever a push arrives.
export function useNotificationSocket(onMessage?: (n: AppNotification) => void) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const queryClient = useQueryClient();
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    if (!accessToken) return;

    const ws = new WebSocket(`${WS_URL}?token=${accessToken}`);

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as SocketMessage;

        // A moving driver pushes a position every few seconds. Invalidating the
        // order and notification queries for each one would refetch the whole
        // page on a timer, so a position is written straight into the tracking
        // cache instead and touches nothing else.
        if (isDeliveryLocation(message)) {
          queryClient.setQueryData<DeliveryTracking>(trackingKey(message.orderId), (current) =>
            current
              ? {
                  ...current,
                  driver: message.position,
                  etaMinutes: message.etaMinutes,
                  stale: false,
                  trail: [...current.trail, { lat: message.position.lat, lng: message.position.lng }].slice(
                    -TRAIL_LIMIT
                  ),
                }
              : current
          );
          return;
        }

        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        // Payment outcomes arrive the same way; a refund or an expiry changes
        // what the order and payment pages should show.
        queryClient.invalidateQueries({ queryKey: ['payments'] });
        onMessageRef.current?.(message as AppNotification);
      } catch {
        // ignore malformed messages
      }
    };

    return () => ws.close();
  }, [accessToken, queryClient]);
}
