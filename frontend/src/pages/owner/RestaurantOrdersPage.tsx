import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, ArrowLeft, MapPin, Clock } from 'lucide-react';
import { OrderStatus } from '@quickbite/shared';
import { getRestaurantOrders, updateOrderStatus } from '../../api/orders';
import { StatusBadge } from '../../components/StatusBadge';
import { Card, Button, PageLoader, EmptyState, ErrorBanner } from '../../components/ui';
import { ApiError } from '../../api/client';

const NEXT_STATUS: Partial<Record<OrderStatus, { label: string; status: OrderStatus }>> = {
  [OrderStatus.PENDING]: { label: 'Accept order', status: OrderStatus.CONFIRMED },
  [OrderStatus.CONFIRMED]: { label: 'Start preparing', status: OrderStatus.PREPARING },
  [OrderStatus.PREPARING]: { label: 'Mark ready', status: OrderStatus.READY },
};

// Orders still needing the kitchen's attention sort above finished ones.
const ACTIVE_STATUSES: string[] = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
];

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

  if (isLoading) return <PageLoader />;

  const orders = data?.data ?? [];
  const active = orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const past = orders.filter((o) => !ACTIVE_STATUSES.includes(o.status));

  return (
    <div className="space-y-6">
      <Link
        to="/owner/restaurants"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-500 transition-colors hover:text-ink-800"
      >
        <ArrowLeft className="h-4 w-4" />
        My Restaurants
      </Link>

      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">Incoming orders</h1>
        <p className="mt-0.5 text-sm text-ink-500">
          {active.length} active · {orders.length} total · auto-refreshes
        </p>
      </div>

      {statusMutation.isError && (
        <ErrorBanner
          message={statusMutation.error instanceof ApiError ? statusMutation.error.message : 'Could not update order'}
        />
      )}

      {orders.length === 0 && (
        <EmptyState title="No orders yet" subtitle="New orders will appear here automatically" icon={ClipboardList} />
      )}

      {[
        { label: 'Needs action', list: active },
        { label: 'Completed', list: past },
      ].map(({ label, list }) =>
        list.length === 0 ? null : (
          <section key={label} className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-400">
              {label} ({list.length})
            </h2>
            {list.map((order) => {
              const next = NEXT_STATUS[order.status];
              return (
                <Card key={order.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-ink-900">Order #{order.id.slice(0, 8)}</p>
                      <p className="mt-1 text-sm text-ink-600">
                        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {new Date(order.created_at).toLocaleString()}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" />
                          {order.delivery_address.street}, {order.delivery_address.city}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <span className="font-bold text-ink-900">₹{order.total_amount}</span>
                      <StatusBadge status={order.status} />
                    </div>
                  </div>

                  {next && (
                    <div className="mt-4 border-t border-ink-100 pt-4">
                      <Button
                        loading={statusMutation.isPending && statusMutation.variables?.orderId === order.id}
                        onClick={() => statusMutation.mutate({ orderId: order.id, status: next.status })}
                      >
                        {next.label}
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </section>
        )
      )}
    </div>
  );
}
