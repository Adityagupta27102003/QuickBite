import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Minus, Plus, Trash2, ShoppingCart, Store } from 'lucide-react';
import { useCartStore } from '../store/cartStore';
import { placeOrder } from '../api/orders';
import { Button, Input, Field, Card, ErrorBanner, EmptyState } from '../components/ui';
import { FoodPlaceholder } from '../components/illustrations';
import { ApiError, assetUrl } from '../api/client';

export function CartPage() {
  const { restaurantId, restaurantName, items, updateQuantity, removeItem, clear } = useCartStore();
  const navigate = useNavigate();

  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [notes, setNotes] = useState('');

  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const canSubmit = street.trim() && city.trim() && pincode.trim();

  const mutation = useMutation({
    mutationFn: () =>
      placeOrder({
        restaurantId: restaurantId!,
        items: items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity })),
        deliveryAddress: { street, city, pincode },
        notes: notes || undefined,
      }),
    onSuccess: (order) => {
      clear();
      navigate(`/orders/${order.id}`);
    },
  });

  if (items.length === 0) {
    return (
      <EmptyState
        title="Your cart is empty"
        subtitle="Add items from a restaurant to get started"
        icon={ShoppingCart}
        action={
          <Link to="/">
            <Button>Browse restaurants</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      {/* ─── Items ─── */}
      <div className="space-y-4 lg:col-span-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">Your cart</h1>
          <Link
            to={`/restaurants/${restaurantId}`}
            className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            <Store className="h-4 w-4" />
            {restaurantName}
          </Link>
        </div>

        <div className="space-y-3">
          {items.map((item) => (
            <Card key={item.menuItemId} className="flex items-center gap-4 p-4">
              {item.imageUrl ? (
                <img
                  src={assetUrl(item.imageUrl)}
                  alt={item.name}
                  className="h-16 w-16 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <FoodPlaceholder className="h-16 w-16 shrink-0 rounded-xl" />
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-ink-900">{item.name}</p>
                <p className="text-sm text-ink-500">₹{item.price} each</p>
              </div>

              <div className="flex shrink-0 items-center gap-1 rounded-xl bg-ink-100 p-1">
                <button
                  className="rounded-lg p-1.5 text-ink-600 transition-colors hover:bg-white hover:text-ink-900"
                  onClick={() => updateQuantity(item.menuItemId, item.quantity - 1)}
                  aria-label={`Decrease ${item.name}`}
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-7 text-center text-sm font-bold text-ink-900">{item.quantity}</span>
                <button
                  className="rounded-lg p-1.5 text-ink-600 transition-colors hover:bg-white hover:text-ink-900"
                  onClick={() => updateQuantity(item.menuItemId, item.quantity + 1)}
                  aria-label={`Increase ${item.name}`}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <div className="w-20 shrink-0 text-right font-bold text-ink-900">
                ₹{(item.price * item.quantity).toFixed(2)}
              </div>

              <button
                className="shrink-0 rounded-lg p-2 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                onClick={() => removeItem(item.menuItemId)}
                aria-label={`Remove ${item.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </Card>
          ))}
        </div>
      </div>

      {/* ─── Checkout ─── */}
      <div className="lg:col-span-2">
        <Card className="sticky top-24 space-y-4 p-5">
          <h2 className="font-bold text-ink-900">Delivery details</h2>

          <Field label="Street address">
            <Input required value={street} onChange={(e) => setStreet(e.target.value)} placeholder="12 MG Road" />
          </Field>
          <Field label="City" hint="Must match the restaurant's city">
            <Input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="Pune" />
          </Field>
          <Field label="Pincode">
            <Input required value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="411001" />
          </Field>
          <Field label="Delivery notes" hint="Optional">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ring the bell twice" />
          </Field>

          <div className="space-y-2 border-t border-ink-100 pt-4 text-sm">
            <div className="flex justify-between text-ink-600">
              <span>Subtotal</span>
              <span className="font-semibold text-ink-900">₹{subtotal.toFixed(2)}</span>
            </div>
            <p className="text-xs text-ink-400">Delivery fee is added at checkout based on the restaurant.</p>
          </div>

          {mutation.isError && (
            <ErrorBanner
              message={mutation.error instanceof ApiError ? mutation.error.message : 'Could not place order'}
            />
          )}

          <Button
            className="w-full"
            size="lg"
            loading={mutation.isPending}
            disabled={!canSubmit}
            onClick={() => mutation.mutate()}
          >
            Place order · ₹{subtotal.toFixed(2)}
          </Button>
        </Card>
      </div>
    </div>
  );
}
