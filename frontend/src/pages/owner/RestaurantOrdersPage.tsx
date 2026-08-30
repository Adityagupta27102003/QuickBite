import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { OrderStatus } from '@quickbite/shared';
import { getRestaurantOrders, updateOrderStatus } from '../../api/orders';
import { StatusBadge } from '../../components/StatusBadge';
import { Card, Button, Spinner, EmptyState } from '../../components/ui';

const NEXT_STATUS: Partial<Record<OrderStatus, { label: string; status: OrderStatus }>> = {
  [OrderStatus.PENDING]: { label: 'Confirm', status: OrderStatus.CONFIRMED },
  [OrderStatus.CONFIRMED]: { label: 'Start preparing', status: OrderStatus.PREPARING },
  [OrderStatus.PREPARING]: { label: 'Mark ready', status: OrderStatus.READY },
};

export function RestaurantOrdersPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['orders', 'restaurant', id],
    queryFn: () => getRestaurantOrders(id),
    refetchInterval: 15000,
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
  if (!data || data.data.length === 0) return <EmptyState title="No orders yet" icon={ClipboardList} />;

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Incoming orders</h1>
      {data.data.map((order) => {
        const next = NEXT_STATUS[order.status];
        return (
          <Card key={order.id} className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">Order #{order.id.slice(0, 8)}</p>
                <p className="text-sm text-neutral-500">
                  {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                </p>
                <p className="text-xs text-neutral-400">{new Date(order.created_at).toLocaleString()}</p>
              </div>
              <StatusBadge status={order.status} />
            </div>
            {next && (
              <div className="mt-3">
                <Button
                  loading={statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ orderId: order.id, status: next.status })}
                >
                  {next.label}
                </Button>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
