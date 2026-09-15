import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, MapPin, StickyNote, Wallet } from 'lucide-react';
import { getOrder } from '../api/orders';
import { StatusBadge } from '../components/StatusBadge';
import { OrderTimeline } from '../components/OrderTimeline';
import { Card, PageLoader, EmptyState } from '../components/ui';

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const { data: order, isLoading } = useQuery({ queryKey: ['orders', id], queryFn: () => getOrder(id) });

  if (isLoading) return <PageLoader />;
  if (!order) return <EmptyState title="Order not found" />;

  const itemTotal = order.items.reduce((sum, i) => sum + i.price * i.quantity, 0);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/orders"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-500 transition-colors hover:text-ink-800"
      >
        <ArrowLeft className="h-4 w-4" />
        All orders
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">Order #{order.id.slice(0, 8)}</h1>
          <p className="mt-0.5 text-sm text-ink-500">
            Placed {new Date(order.created_at).toLocaleString()}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {/* ─── Live progress ─── */}
      <Card className="p-6">
        <h2 className="mb-5 text-sm font-bold uppercase tracking-wide text-ink-400">Progress</h2>
        <OrderTimeline status={order.status} />
      </Card>

      {/* ─── Items & total ─── */}
      <Card className="overflow-hidden">
        <h2 className="border-b border-ink-100 px-6 py-4 text-sm font-bold uppercase tracking-wide text-ink-400">
          Your order
        </h2>
        <div className="divide-y divide-ink-100">
          {order.items.map((item) => (
            <div key={item.id} className="flex items-center justify-between px-6 py-3.5">
              <span className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-xs font-bold text-ink-700">
                  {item.quantity}
                </span>
                <span className="font-medium text-ink-800">{item.name}</span>
              </span>
              <span className="font-semibold text-ink-900">₹{(item.price * item.quantity).toFixed(2)}</span>
            </div>
          ))}
        </div>
        <div className="space-y-2 border-t border-ink-100 bg-ink-50/60 px-6 py-4 text-sm">
          <div className="flex justify-between text-ink-600">
            <span>Item total</span>
            <span>₹{itemTotal.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-ink-600">
            <span>Delivery fee</span>
            <span>{order.delivery_fee === 0 ? 'Free' : `₹${order.delivery_fee}`}</span>
          </div>
          <div className="flex justify-between border-t border-ink-200 pt-2 text-base font-extrabold text-ink-900">
            <span>Total paid</span>
            <span>₹{order.total_amount}</span>
          </div>
        </div>
      </Card>

      {/* ─── Delivery details ─── */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <MapPin className="h-4 w-4 text-brand-600" />
            Delivery address
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink-600">
            {order.delivery_address.street}
            <br />
            {order.delivery_address.city} {order.delivery_address.pincode}
          </p>
        </Card>

        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <Wallet className="h-4 w-4 text-brand-600" />
            Payment
          </p>
          <p className="mt-2 text-sm text-ink-600">
            {order.payment_method === 'cod' ? 'Cash on delivery' : order.payment_method.toUpperCase()}
            <span className="ml-1.5 text-ink-400">({order.payment_status})</span>
          </p>
        </Card>

        {order.notes && (
          <Card className="p-5 sm:col-span-2">
            <p className="flex items-center gap-2 text-sm font-bold text-ink-900">
              <StickyNote className="h-4 w-4 text-brand-600" />
              Notes
            </p>
            <p className="mt-2 text-sm text-ink-600">{order.notes}</p>
          </Card>
        )}
      </div>
    </div>
  );
}
