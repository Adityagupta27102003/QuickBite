import { useInfiniteQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bike, MapPin, Store, PackageCheck } from 'lucide-react';
import { OrderStatus } from '@quickbite/shared';
import { getAvailableOrders, updateOrderStatus } from '../../api/orders';
import { getRestaurant } from '../../api/restaurants';
import { StatusBadge } from '../../components/StatusBadge';
import { DriverLocationSharing } from '../../components/DriverLocationSharing';
import { Card, Button, PageLoader, EmptyState, ErrorBanner, LoadMore } from '../../components/ui';
import { ApiError } from '../../api/client';
import { Order } from '../../types';

function DeliveryCard({
  order,
  restaurantName,
  actionLabel,
  nextStatus,
  onAction,
  loading,
  /** Only a delivery in progress has a position worth sharing. */
  shareLocation = false,
}: {
  order: Order;
  restaurantName?: string;
  actionLabel: string;
  nextStatus: OrderStatus;
  onAction: (orderId: string, status: OrderStatus) => void;
  loading: boolean;
  shareLocation?: boolean;
}) {
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-ink-900">Order #{order.id.slice(0, 8)}</p>

          {restaurantName && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-ink-600">
              <Store className="h-3.5 w-3.5 text-brand-600" />
              {restaurantName}
            </p>
          )}

          <p className="mt-1.5 inline-flex items-start gap-1.5 text-sm text-ink-500">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {order.delivery_address.street}, {order.delivery_address.city} {order.delivery_address.pincode}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className="font-bold text-ink-900">₹{order.total_amount}</span>
          <StatusBadge status={order.status} />
        </div>
      </div>

      <div className="mt-4 border-t border-ink-100 pt-4">
        <Button loading={loading} onClick={() => onAction(order.id, nextStatus)}>
          {actionLabel}
        </Button>
      </div>

      {shareLocation && <DriverLocationSharing order={order} />}
    </Card>
  );
}

const PAGE_SIZE = 20;

export function AvailableOrdersPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['orders', 'available'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getAvailableOrders(pageParam, PAGE_SIZE),
    getNextPageParam: (lastPage) => (lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined),
    refetchInterval: 10000,
  });

  const statusMutation = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: OrderStatus }) => updateOrderStatus(orderId, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });

  const orders = data?.pages.flatMap((p) => p.data) ?? [];
  const total = data?.pages[0]?.total ?? 0;
  const restaurantIds = Array.from(new Set(orders.map((o) => o.restaurant_id)));
  const restaurantQueries = useQueries({
    queries: restaurantIds.map((id) => ({
      queryKey: ['restaurant', id],
      queryFn: () => getRestaurant(id),
      staleTime: 5 * 60 * 1000,
    })),
  });
  const restaurantNameById = new Map(restaurantIds.map((id, i) => [id, restaurantQueries[i].data?.name]));

  if (isLoading) return <PageLoader />;

  if (orders.length === 0) {
    return (
      <EmptyState
        title="No deliveries right now"
        subtitle="Orders ready for pickup will show up here automatically"
        icon={Bike}
      />
    );
  }

  // A driver can carry several deliveries at once - these are kept in two
  // clearly separate groups rather than one undifferentiated list.
  const active = orders.filter((o) => o.status === OrderStatus.PICKED_UP);
  const available = orders.filter((o) => o.status === OrderStatus.READY);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">Deliveries</h1>
        <p className="mt-0.5 text-sm text-ink-500">
          {active.length} in progress · {available.length} available to claim
        </p>
      </div>

      {statusMutation.isError && (
        <ErrorBanner
          message={statusMutation.error instanceof ApiError ? statusMutation.error.message : 'Could not update order'}
        />
      )}

      {active.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink-400">
            <PackageCheck className="h-4 w-4" />
            My active deliveries ({active.length})
          </h2>
          {active.map((order) => (
            <DeliveryCard
              key={order.id}
              order={order}
              restaurantName={restaurantNameById.get(order.restaurant_id)}
              actionLabel="Mark delivered"
              nextStatus={OrderStatus.DELIVERED}
              loading={statusMutation.isPending && statusMutation.variables?.orderId === order.id}
              onAction={(orderId, status) => statusMutation.mutate({ orderId, status })}
              shareLocation
            />
          ))}
        </section>
      )}

      {available.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink-400">
            <Bike className="h-4 w-4" />
            Available for pickup ({available.length})
          </h2>
          {available.map((order) => (
            <DeliveryCard
              key={order.id}
              order={order}
              restaurantName={restaurantNameById.get(order.restaurant_id)}
              actionLabel="Pick up"
              nextStatus={OrderStatus.PICKED_UP}
              loading={statusMutation.isPending && statusMutation.variables?.orderId === order.id}
              onAction={(orderId, status) => statusMutation.mutate({ orderId, status })}
            />
          ))}
        </section>
      )}

      <LoadMore
        loaded={orders.length}
        total={total}
        loading={isFetchingNextPage}
        onClick={() => fetchNextPage()}
        label="Load more deliveries"
      />
    </div>
  );
}
