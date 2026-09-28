import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Radio, ShieldOff, Square } from 'lucide-react';
import { getTrackingCapabilities, setSimulation } from '../api/tracking';
import { useDeliveryTracking } from '../hooks/useDeliveryTracking';
import { useLocationSharing } from '../hooks/useLocationSharing';
import { formatAge } from '../utils/tracking';
import { Button } from './ui';
import { ApiError } from '../api/client';
import { Order } from '../types';

/**
 * What a driver sees for a delivery they are carrying.
 *
 * Location sharing is opt-in and visibly on or off. A courier's live position is
 * their own movement, so it is never started for them, and the panel says
 * plainly who can see it and for how long.
 */
export function DriverLocationSharing({ order }: { order: Order }) {
  const queryClient = useQueryClient();
  const { state, sharing, toggle } = useLocationSharing(order.id);
  const { data: tracking } = useDeliveryTracking(order.id, order.status);

  const { data: capabilities } = useQuery({
    queryKey: ['tracking', 'capabilities'],
    queryFn: getTrackingCapabilities,
    staleTime: Infinity,
  });

  const simulating = !!tracking?.simulated;
  const simulationMutation = useMutation({
    mutationFn: (enabled: boolean) => setSimulation(order.id, enabled),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tracking', order.id] }),
  });

  return (
    <div className="mt-4 space-y-3 border-t border-ink-100 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={sharing ? 'danger' : 'secondary'} onClick={toggle}>
          {sharing ? <Square className="h-4 w-4" /> : <Radio className="h-4 w-4" />}
          {sharing ? 'Stop sharing location' : 'Share live location'}
        </Button>

        {/* Hidden while sharing: a simulated ride would fight the real one on the customer's map. */}
        {capabilities?.simulationEnabled && !sharing && (
          <Button
            variant="ghost"
            loading={simulationMutation.isPending}
            onClick={() => simulationMutation.mutate(!simulating)}
          >
            <FlaskConical className="h-4 w-4" />
            {simulating ? 'Stop simulation' : 'Simulate the ride'}
          </Button>
        )}
      </div>

      {/* One line of status, so "is it actually on?" is never a guess. */}
      {state.kind === 'starting' && <p className="text-sm text-ink-500">Waiting for a GPS fix…</p>}
      {state.kind === 'sharing' && (
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500/70" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
          </span>
          Sharing with the customer
          {state.sentAt && <span className="font-normal text-ink-500">· sent {formatAge(new Date(state.sentAt).toISOString())}</span>}
        </p>
      )}
      {state.kind === 'denied' && (
        <p className="flex items-start gap-1.5 text-sm text-amber-700">
          <ShieldOff className="mt-0.5 h-4 w-4 shrink-0" />
          Location permission is blocked for this site. Allow it in your browser settings to share
          your position.
        </p>
      )}
      {state.kind === 'unsupported' && (
        <p className="text-sm text-amber-700">This browser cannot report a location.</p>
      )}
      {state.kind === 'ended' && (
        <p className="text-sm text-ink-500">
          Sharing stopped — this order is no longer out for delivery.
        </p>
      )}
      {state.kind === 'error' && <p className="text-sm text-red-600">{state.message}</p>}

      {simulationMutation.isError && (
        <p className="text-sm text-red-600">
          {simulationMutation.error instanceof ApiError
            ? simulationMutation.error.message
            : 'Could not change the simulation'}
        </p>
      )}

      {simulating && (
        <p className="text-sm text-ink-500">
          A simulated courier is driving this order. The customer's map says so.
        </p>
      )}

      <p className="text-xs text-ink-400">
        Only the customer waiting for this order can see your position, name and phone number, and
        only until you mark it delivered.
      </p>
    </div>
  );
}
