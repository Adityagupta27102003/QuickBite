import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getOrder } from '../api/orders';
import { StatusBadge } from '../components/StatusBadge';
import { Card, Spinner, EmptyState } from '../components/ui';

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const { data: order, isLoading } = useQuery({ queryKey: ['orders', id], queryFn: () => getOrder(id) });

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (!order) return <EmptyState title="Order not found" />;

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Order #{order.id.slice(0, 8)}</h1>
        <StatusBadge status={order.status} />
      </div>

      <Card className="divide-y divide-neutral-100">
        {order.items.map((item) => (
          <div key={item.id} className="flex items-center justify-between px-4 py-3">
            <span>
              {item.quantity} × {item.name}
            </span>
            <span className="font-medium">₹{(item.price * item.quantity).toFixed(2)}</span>
          </div>
        ))}
        <div className="flex items-center justify-between px-4 py-3 text-sm text-neutral-500">
          <span>Delivery fee</span>
          <span>₹{order.delivery_fee}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3 font-semibold">
          <span>Total</span>
          <span>₹{order.total_amount}</span>
        </div>
      </Card>

      <Card className="p-4 text-sm text-neutral-600">
        <p className="font-medium text-neutral-900">Delivery address</p>
        <p>
          {order.delivery_address.street}, {order.delivery_address.city} {order.delivery_address.pincode}
        </p>
      </Card>

      {order.notes && (
        <Card className="p-4 text-sm text-neutral-600">
          <p className="font-medium text-neutral-900">Notes</p>
          <p>{order.notes}</p>
        </Card>
      )}
    </div>
  );
}
