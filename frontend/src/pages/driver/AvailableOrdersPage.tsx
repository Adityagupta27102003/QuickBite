import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { OrderStatus } from '@quickbite/shared';
import { getAvailableOrders, updateOrderStatus } from '../../api/orders';
import { StatusBadge } from '../../components/StatusBadge';
import { Card, Button, Spinner, EmptyState, ErrorBanner } from '../../components/ui';
import { ApiError } from '../../api/client';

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

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (!data || data.data.length === 0) {
    return <EmptyState title="No deliveries right now" subtitle="Orders ready for pickup will show up here" />;
  }

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Deliveries</h1>
      {statusMutation.isError && (
        <ErrorBanner
          message={
            statusMutation.error instanceof ApiError ? statusMutation.error.message : 'Could not update order'
          }
        />
      )}
      {data.data.map((order) => (
        <Card key={order.id} className="p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">Order #{order.id.slice(0, 8)}</p>
              <p className="text-sm text-neutral-500">
                {order.delivery_address.street}, {order.delivery_address.city}
              </p>
            </div>
            <StatusBadge status={order.status} />
          </div>
          <div className="mt-3">
            {order.status === OrderStatus.READY && (
              <Button
                loading={statusMutation.isPending}
                onClick={() => statusMutation.mutate({ orderId: order.id, status: OrderStatus.PICKED_UP })}
              >
                Pick up
              </Button>
            )}
            {order.status === OrderStatus.PICKED_UP && (
              <Button
                loading={statusMutation.isPending}
                onClick={() => statusMutation.mutate({ orderId: order.id, status: OrderStatus.DELIVERED })}
              >
                Mark delivered
              </Button>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
