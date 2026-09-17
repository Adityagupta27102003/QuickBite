import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../store/authStore';
import { AppNotification } from '../types';

const WS_URL = import.meta.env.VITE_WS_URL;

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
        const notification = JSON.parse(event.data) as AppNotification;
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        // Payment outcomes arrive the same way; a refund or an expiry changes
        // what the order and payment pages should show.
        queryClient.invalidateQueries({ queryKey: ['payments'] });
        onMessageRef.current?.(notification);
      } catch {
        // ignore malformed messages
      }
    };

    return () => ws.close();
  }, [accessToken, queryClient]);
}
