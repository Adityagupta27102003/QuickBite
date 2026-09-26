import { DeliveryTracking, DriverPosition } from '@quickbite/shared';
import { apiFetch } from './client';

export interface PositionReport {
  lat: number;
  lng: number;
  heading?: number | null;
  speedKph?: number | null;
  accuracyM?: number | null;
}

export function getTracking(orderId: string): Promise<DeliveryTracking> {
  return apiFetch(`/tracking/orders/${orderId}`);
}

export function reportPosition(
  orderId: string,
  position: PositionReport
): Promise<{ position: DriverPosition; etaMinutes: number | null }> {
  return apiFetch(`/tracking/orders/${orderId}/position`, {
    method: 'POST',
    body: JSON.stringify(position),
  });
}

export function setSimulation(
  orderId: string,
  enabled: boolean
): Promise<{ simulated: boolean; tripMinutes?: number }> {
  return apiFetch(`/tracking/orders/${orderId}/simulate`, {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });
}

export function getTrackingCapabilities(): Promise<{ simulationEnabled: boolean }> {
  return apiFetch('/tracking/capabilities');
}
