import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Minus, Plus, Trash2, ShoppingCart } from 'lucide-react';
import { useCartStore } from '../store/cartStore';
import { placeOrder } from '../api/orders';
import { Button, Input, Field, Card, ErrorBanner, EmptyState } from '../components/ui';
import { ApiError } from '../api/client';

export function CartPage() {
  const { restaurantId, restaurantName, items, updateQuantity, removeItem, clear } = useCartStore();
  const navigate = useNavigate();

  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [notes, setNotes] = useState('');

  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);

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
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-3 lg:col-span-2">
        <h1 className="text-xl font-bold">Your cart · {restaurantName}</h1>
        {items.map((item) => (
          <Card key={item.menuItemId} className="flex items-center justify-between p-4">
            <div>
              <p className="font-medium">{item.name}</p>
              <p className="text-sm text-neutral-500">₹{item.price} each</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                className="rounded-full border border-neutral-300 p-1 hover:bg-neutral-100"
                onClick={() => updateQuantity(item.menuItemId, item.quantity - 1)}
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-6 text-center font-medium">{item.quantity}</span>
              <button
                className="rounded-full border border-neutral-300 p-1 hover:bg-neutral-100"
                onClick={() => updateQuantity(item.menuItemId, item.quantity + 1)}
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                className="ml-2 text-neutral-400 hover:text-red-500"
                onClick={() => removeItem(item.menuItemId)}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </Card>
        ))}
      </div>

      <Card className="h-fit space-y-4 p-5">
        <h2 className="font-semibold">Delivery details</h2>
        <Field label="Street">
          <Input required value={street} onChange={(e) => setStreet(e.target.value)} />
        </Field>
        <Field label="City">
          <Input required value={city} onChange={(e) => setCity(e.target.value)} />
        </Field>
        <Field label="Pincode">
          <Input required value={pincode} onChange={(e) => setPincode(e.target.value)} />
        </Field>
        <Field label="Notes (optional)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>

        <div className="border-t border-neutral-200 pt-3 text-sm">
          <div className="flex justify-between">
            <span className="text-neutral-500">Subtotal</span>
            <span className="font-medium">₹{subtotal.toFixed(2)}</span>
          </div>
        </div>

        {mutation.isError && (
          <ErrorBanner
            message={mutation.error instanceof ApiError ? mutation.error.message : 'Could not place order'}
          />
        )}

        <Button className="w-full" loading={mutation.isPending} onClick={() => mutation.mutate()}>
          Place order
        </Button>
      </Card>
    </div>
  );
}
