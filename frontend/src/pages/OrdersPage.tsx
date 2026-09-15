import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Receipt, ChevronRight } from 'lucide-react';
import { getMyOrders } from '../api/orders';
import { StatusBadge } from '../components/StatusBadge';
import { Card, PageLoader, EmptyState, Button, LoadMore } from '../components/ui';

const PAGE_SIZE = 10;

export function OrdersPage() {
  const { data, isLoading, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['orders', 'mine'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getMyOrders(pageParam, PAGE_SIZE),
    getNextPageParam: (lastPage) => (lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined),
  });

  const orders = data?.pages.flatMap((p) => p.data) ?? [];
  const total = data?.pages[0]?.total ?? 0;

  if (isLoading) return <PageLoader />;

  if (orders.length === 0) {
    return (
      <EmptyState
        title="No orders yet"
        subtitle="Your order history will show up here"
        icon={Receipt}
        action={
          <Link to="/">
            <Button>Browse restaurants</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">Your orders</h1>
        <p className="mt-0.5 text-sm text-ink-500">
          {total} order{total !== 1 ? 's' : ''} placed
        </p>
      </div>

      <div className="space-y-3">
        {orders.map((order) => (
          <Link key={order.id} to={`/orders/${order.id}`} className="group block">
            <Card className="flex items-center gap-4 p-4 transition-all group-hover:-translate-y-0.5 group-hover:shadow-card-hover">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <Receipt className="h-5 w-5" />
              </span>

              <div className="min-w-0 flex-1">
                <p className="font-bold text-ink-900">Order #{order.id.slice(0, 8)}</p>
                <p className="truncate text-sm text-ink-500">
                  {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                </p>
                <p className="mt-0.5 text-xs text-ink-400">{new Date(order.created_at).toLocaleString()}</p>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span className="font-bold text-ink-900">₹{order.total_amount}</span>
                <StatusBadge status={order.status} />
              </div>

              <ChevronRight className="h-5 w-5 shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" />
            </Card>
          </Link>
        ))}
      </div>

      <LoadMore
        loaded={orders.length}
        total={total}
        loading={isFetchingNextPage}
        onClick={() => fetchNextPage()}
        label="Load older orders"
      />
    </div>
  );
}
