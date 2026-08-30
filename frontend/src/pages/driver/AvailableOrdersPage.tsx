import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bike } from 'lucide-react';
import { OrderStatus } from '@quickbite/shared';
import { getAvailableOrders, updateOrderStatus } from '../../api/orders';
import { getRestaurant } from '../../api/restaurants';
import { StatusBadge } from '../../components/StatusBadge';
import { Card, Button, Spinner, EmptyState, ErrorBanner } from '../../components/ui';
import { ApiError } from '../../api/client';
import { Order } from '../../types';

function OrderCard({
  order,
  restaurantName,
  actionLabel,
  nextStatus,
  onAction,
  loading,
}: {
  order: Order;
  restaurantName?: string;
  actionLabel: string;
  nextStatus: OrderStatus;
  onAction: (orderId: string, status: OrderStatus) => void;
  loading: boolean;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-medium">
            Order #{order.id.slice(0, 8)}
            {restaurantName ? ` · ${restaurantName}` : ''}
          </p>
          <p className="text-sm text-neutral-500">
            {order.delivery_address.street}, {order.delivery_address.city}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>
      <div className="mt-3">
        <Button loading={loading} onClick={() => onAction(order.id, nextStatus)}>
          {actionLabel}
        </Button>
      </div>
    </Card>
  );
}

export function AvailableOrdersPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['orders', 'available'],
    queryFn: () => getAvailableOrders(),
    refetchInterval: 10000,
  });

  const statusMutation = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: OrderStatus }) => updateOrderStatus(orderId, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });

  const orders = data?.data ?? [];
  const restaurantIds = Array.from(new Set(orders.map((o) => o.restaurant_id)));
  const restaurantQueries = useQueries({
    queries: restaurantIds.map((id) => ({
      queryKey: ['restaurant', id],
      queryFn: () => getRestaurant(id),
      staleTime: 5 * 60 * 1000,
    })),
  });
  const restaurantNameById = new Map(restaurantIds.map((id, i) => [id, restaurantQueries[i].data?.name]));

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (orders.length === 0) {
    return (
      <EmptyState
        title="No deliveries right now"
        subtitle="Orders ready for pickup will show up here"
        icon={Bike}
      />
    );
  }

  // A driver can carry several deliveries at once - these are kept in two
  // clearly separate groups rather than one undifferentiated list, so it's
  // obvious what's already claimed vs. what's still up for grabs.
  const active = orders.filter((o) => o.status === OrderStatus.PICKED_UP);
  const available = orders.filter((o) => o.status === OrderStatus.READY);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">Deliveries</h1>
      {statusMutation.isError && (
        <ErrorBanner
          message={
            statusMutation.error instanceof ApiError ? statusMutation.error.message : 'Could not update order'
          }
        />
      )}

      {active.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            My active deliveries ({active.length})
          </h2>
          {active.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              restaurantName={restaurantNameById.get(order.restaurant_id)}
              actionLabel="Mark delivered"
              nextStatus={OrderStatus.DELIVERED}
              loading={statusMutation.isPending}
              onAction={(orderId, status) => statusMutation.mutate({ orderId, status })}
            />
          ))}
        </div>
      )}

      {available.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            Available for pickup ({available.length})
          </h2>
          {available.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              restaurantName={restaurantNameById.get(order.restaurant_id)}
              actionLabel="Pick up"
              nextStatus={OrderStatus.PICKED_UP}
              loading={statusMutation.isPending}
              onAction={(orderId, status) => statusMutation.mutate({ orderId, status })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
