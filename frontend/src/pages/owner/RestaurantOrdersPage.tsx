import { useParams, Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, ArrowLeft, MapPin, Clock, Hourglass, Wallet } from 'lucide-react';
import { OrderStatus, PaymentMethod, PaymentStatus } from '@quickbite/shared';
import { getRestaurantOrders, updateOrderStatus } from '../../api/orders';
import { StatusBadge } from '../../components/StatusBadge';
import { Card, Button, PageLoader, EmptyState, ErrorBanner, LoadMore } from '../../components/ui';
import { ApiError } from '../../api/client';
import { Order } from '../../types';

const PAGE_SIZE = 20;

const NEXT_STATUS: Partial<Record<OrderStatus, { label: string; status: OrderStatus }>> = {
  [OrderStatus.PENDING]: { label: 'Accept order', status: OrderStatus.CONFIRMED },
  [OrderStatus.CONFIRMED]: { label: 'Start preparing', status: OrderStatus.PREPARING },
  [OrderStatus.PREPARING]: { label: 'Mark ready', status: OrderStatus.READY },
};

// Orders still needing the kitchen's attention are fetched separately from
// finished ones, so a long order history can never bury a pending order.
const ACTIVE_STATUSES = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
];
const PAST_STATUSES = [OrderStatus.PICKED_UP, OrderStatus.DELIVERED, OrderStatus.CANCELLED];

function useOrderQueue(restaurantId: string, statuses: OrderStatus[], live: boolean) {
  const queue = useInfiniteQuery({
    queryKey: ['orders', 'restaurant', restaurantId, statuses.join(',')],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getRestaurantOrders(restaurantId, pageParam, PAGE_SIZE, statuses),
    getNextPageParam: (lastPage) => (lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined),
    // Only the live queue needs polling; history doesn't change on its own.
    refetchInterval: live ? 15000 : false,
  });

  return {
    ...queue,
    orders: queue.data?.pages.flatMap((p) => p.data) ?? [],
    total: queue.data?.pages[0]?.total ?? 0,
  };
}

function OrderCard({
  order,
  onAdvance,
  advancing,
}: {
  order: Order;
  onAdvance: (status: OrderStatus) => void;
  advancing: boolean;
}) {
  const next = NEXT_STATUS[order.status];
  // The server refuses to confirm an online order nobody has paid for; say so
  // here instead of offering a button that can only fail.
  const awaitingPayment =
    order.status === OrderStatus.PENDING &&
    order.payment_method !== PaymentMethod.COD &&
    order.payment_status !== PaymentStatus.PAID;

  return (
    <Card className="p-5">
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
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500">
            <Wallet className="h-3.5 w-3.5" />
            {order.payment_method === PaymentMethod.COD
              ? 'Cash on delivery'
              : order.payment_status === PaymentStatus.PAID
                ? 'Paid online'
                : order.payment_status === PaymentStatus.REFUNDED
                  ? 'Refunded'
                  : 'Not paid yet'}
          </span>
        </div>
      </div>

      {next && awaitingPayment && (
        <div className="mt-4 flex items-center gap-2 border-t border-ink-100 pt-4 text-sm font-semibold text-amber-700">
          <Hourglass className="h-4 w-4" />
          Waiting for the customer to pay - you can accept it once it's paid.
        </div>
      )}
      {next && !awaitingPayment && (
        <div className="mt-4 border-t border-ink-100 pt-4">
          <Button loading={advancing} onClick={() => onAdvance(next.status)}>
            {next.label}
          </Button>
        </div>
      )}
    </Card>
  );
}

export function RestaurantOrdersPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();

  const active = useOrderQueue(id, ACTIVE_STATUSES, true);
  const past = useOrderQueue(id, PAST_STATUSES, false);

  const statusMutation = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: OrderStatus }) => updateOrderStatus(orderId, status),
    // An advanced order can move between the two queues, so refresh both.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });

  if (active.isLoading && past.isLoading) return <PageLoader />;

  const queues = [
    { label: 'Needs action', queue: active, loadLabel: 'Load more active orders' },
    { label: 'Completed', queue: past, loadLabel: 'Load older orders' },
  ];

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
          {active.total} active · {active.total + past.total} total · auto-refreshes
        </p>
      </div>

      {statusMutation.isError && (
        <ErrorBanner
          message={statusMutation.error instanceof ApiError ? statusMutation.error.message : 'Could not update order'}
        />
      )}

      {active.total === 0 && past.total === 0 && (
        <EmptyState title="No orders yet" subtitle="New orders will appear here automatically" icon={ClipboardList} />
      )}

      {queues.map(({ label, queue, loadLabel }) =>
        queue.total === 0 ? null : (
          <section key={label} className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-400">
              {label} ({queue.total})
            </h2>

            {queue.orders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                advancing={statusMutation.isPending && statusMutation.variables?.orderId === order.id}
                onAdvance={(status) => statusMutation.mutate({ orderId: order.id, status })}
              />
            ))}

            <LoadMore
              loaded={queue.orders.length}
              total={queue.total}
              loading={queue.isFetchingNextPage}
              onClick={() => queue.fetchNextPage()}
              label={loadLabel}
            />
          </section>
        )
      )}
    </div>
  );
}
