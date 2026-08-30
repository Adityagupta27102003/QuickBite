import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import { getMyOrders } from '../api/orders';
import { StatusBadge } from '../components/StatusBadge';
import { Card, Spinner, EmptyState } from '../components/ui';

export function OrdersPage() {
  const { data, isLoading } = useQuery({ queryKey: ['orders', 'mine'], queryFn: () => getMyOrders() });

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (!data || data.data.length === 0) {
    return (
      <EmptyState title="No orders yet" subtitle="Place your first order from a restaurant" icon={Receipt} />
    );
  }

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Your orders</h1>
      {data.data.map((order) => (
        <Link key={order.id} to={`/orders/${order.id}`}>
          <Card className="flex items-center justify-between p-4 transition-shadow hover:shadow-md">
            <div>
              <p className="font-medium">Order #{order.id.slice(0, 8)}</p>
              <p className="text-sm text-neutral-500">
                {order.items.length} item{order.items.length !== 1 ? 's' : ''} · ₹{order.total_amount}
              </p>
              <p className="text-xs text-neutral-400">{new Date(order.created_at).toLocaleString()}</p>
            </div>
            <StatusBadge status={order.status} />
          </Card>
        </Link>
      ))}
    </div>
  );
}
