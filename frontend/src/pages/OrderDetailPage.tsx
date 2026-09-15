import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MapPin, StickyNote, Wallet, XCircle, Star } from 'lucide-react';
import { OrderStatus } from '@quickbite/shared';
import { getOrder, updateOrderStatus } from '../api/orders';
import { submitReview, getMyReviewedOrderIds } from '../api/reviews';
import { StatusBadge } from '../components/StatusBadge';
import { OrderTimeline } from '../components/OrderTimeline';
import { StarPicker } from '../components/StarRating';
import { Card, PageLoader, EmptyState, Button, Textarea, ErrorBanner } from '../components/ui';
import { ApiError } from '../api/client';

function ReviewPrompt({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');

  const mutation = useMutation({
    mutationFn: () => submitReview({ orderId, rating, comment: comment.trim() || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      // The restaurant's average is recomputed asynchronously (Kafka), so
      // refresh restaurant data too.
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      queryClient.invalidateQueries({ queryKey: ['restaurant'] });
    },
  });

  if (mutation.isSuccess) {
    return (
      <Card className="flex items-center gap-3 p-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700">
          <Star className="h-5 w-5 fill-green-700" />
        </span>
        <div>
          <p className="font-bold text-ink-900">Thanks for your review</p>
          <p className="text-sm text-ink-500">It'll show up on the restaurant's page shortly.</p>
        </div>
      </Card>
    );
  }

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="font-bold text-ink-900">How was your order?</h2>
        <p className="mt-0.5 text-sm text-ink-500">Your rating helps other customers decide.</p>
      </div>

      <StarPicker value={rating} onChange={setRating} disabled={mutation.isPending} />

      <Textarea
        rows={3}
        placeholder="Anything you'd like to add? (optional)"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={1000}
      />

      {mutation.isError && (
        <ErrorBanner
          message={mutation.error instanceof ApiError ? mutation.error.message : 'Could not submit review'}
        />
      )}

      <Button disabled={rating === 0} loading={mutation.isPending} onClick={() => mutation.mutate()}>
        Submit review
      </Button>
    </Card>
  );
}

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { data: order, isLoading } = useQuery({ queryKey: ['orders', id], queryFn: () => getOrder(id) });
  const { data: reviewedIds } = useQuery({
    queryKey: ['reviews', 'mine'],
    queryFn: getMyReviewedOrderIds,
  });

  const cancelMutation = useMutation({
    mutationFn: () => updateOrderStatus(id, OrderStatus.CANCELLED),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });

  if (isLoading) return <PageLoader />;
  if (!order) return <EmptyState title="Order not found" />;

  const itemTotal = order.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const canCancel = order.status === OrderStatus.PENDING;
  const canReview = order.status === OrderStatus.DELIVERED && !reviewedIds?.includes(order.id);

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
          <p className="mt-0.5 text-sm text-ink-500">Placed {new Date(order.created_at).toLocaleString()}</p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {/* ─── Review prompt (delivered, not yet reviewed) ─── */}
      {canReview && <ReviewPrompt orderId={order.id} />}

      {/* ─── Live progress ─── */}
      <Card className="p-6">
        <h2 className="mb-5 text-sm font-bold uppercase tracking-wide text-ink-400">Progress</h2>
        <OrderTimeline status={order.status} />

        {canCancel && (
          <div className="mt-6 border-t border-ink-100 pt-5">
            {cancelMutation.isError && (
              <div className="mb-3">
                <ErrorBanner
                  message={
                    cancelMutation.error instanceof ApiError
                      ? cancelMutation.error.message
                      : 'Could not cancel order'
                  }
                />
              </div>
            )}
            <p className="mb-3 text-sm text-ink-500">
              You can still cancel while the restaurant hasn't confirmed your order.
            </p>
            <Button variant="danger" loading={cancelMutation.isPending} onClick={() => cancelMutation.mutate()}>
              <XCircle className="h-4 w-4" />
              Cancel order
            </Button>
          </div>
        )}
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
