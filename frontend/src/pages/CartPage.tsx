import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Trash2, ShoppingCart, Store, MapPin, Check } from 'lucide-react';
import { useCartStore } from '../store/cartStore';
import { placeOrder } from '../api/orders';
import { getAddresses, addAddress } from '../api/addresses';
import { Button, Input, Field, Card, ErrorBanner, EmptyState, Spinner } from '../components/ui';
import { FoodPlaceholder } from '../components/illustrations';
import { ApiError, assetUrl } from '../api/client';

const NEW_ADDRESS = 'new';

export function CartPage() {
  const { restaurantId, restaurantName, items, updateQuantity, removeItem, clear } = useCartStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string>(NEW_ADDRESS);
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [label, setLabel] = useState('home');
  const [saveAddress, setSaveAddress] = useState(true);
  const [notes, setNotes] = useState('');

  const { data: addresses, isLoading: loadingAddresses } = useQuery({
    queryKey: ['addresses'],
    queryFn: getAddresses,
  });

  // Pre-select the default (or first) saved address once they load.
  useEffect(() => {
    if (addresses && addresses.length > 0 && selectedId === NEW_ADDRESS) {
      setSelectedId((addresses.find((a) => a.is_default) ?? addresses[0]).id);
    }
  }, [addresses, selectedId]);

  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const chosen = addresses?.find((a) => a.id === selectedId);
  const usingNew = selectedId === NEW_ADDRESS;
  const canSubmit = usingNew ? street.trim() && city.trim() && pincode.trim() : !!chosen;

  const mutation = useMutation({
    mutationFn: async () => {
      const deliveryAddress = usingNew
        ? { street, city, pincode }
        : { street: chosen!.street, city: chosen!.city, pincode: chosen!.pincode };

      // Saving the address is a convenience, not part of the order - if it
      // fails the order should still go through.
      if (usingNew && saveAddress) {
        try {
          await addAddress({ label, street, city, pincode, is_default: !addresses?.length });
          queryClient.invalidateQueries({ queryKey: ['addresses'] });
        } catch {
          // ignore - proceed with the order
        }
      }

      return placeOrder({
        restaurantId: restaurantId!,
        items: items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity })),
        deliveryAddress,
        notes: notes || undefined,
      });
    },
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
          <h2 className="font-bold text-ink-900">Deliver to</h2>

          {loadingAddresses && (
            <div className="flex justify-center py-4">
              <Spinner />
            </div>
          )}

          {/* Saved addresses */}
          {addresses && addresses.length > 0 && (
            <div className="space-y-2">
              {addresses.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setSelectedId(a.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                    selectedId === a.id
                      ? 'border-brand-400 bg-brand-50'
                      : 'border-ink-200 bg-white hover:border-ink-300'
                  }`}
                >
                  <MapPin
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      selectedId === a.id ? 'text-brand-600' : 'text-ink-400'
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-bold capitalize text-ink-900">{a.label}</span>
                      {a.is_default && (
                        <span className="rounded-full bg-ink-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink-500">
                          Default
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-ink-500">
                      {a.street}, {a.city} {a.pincode}
                    </span>
                  </span>
                  {selectedId === a.id && <Check className="h-4 w-4 shrink-0 text-brand-600" />}
                </button>
              ))}

              <button
                onClick={() => setSelectedId(NEW_ADDRESS)}
                className={`flex w-full items-center gap-2 rounded-xl border border-dashed p-3 text-sm font-semibold transition-colors ${
                  usingNew
                    ? 'border-brand-400 bg-brand-50 text-brand-700'
                    : 'border-ink-300 text-ink-500 hover:border-ink-400 hover:text-ink-700'
                }`}
              >
                <Plus className="h-4 w-4" />
                Use a new address
              </button>
            </div>
          )}

          {/* New address form */}
          {usingNew && (
            <div className="space-y-3 border-t border-ink-100 pt-4">
              <Field label="Street address">
                <Input required value={street} onChange={(e) => setStreet(e.target.value)} placeholder="12 MG Road" />
              </Field>
              <Field label="City" hint="Must match the restaurant's city">
                <Input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="Pune" />
              </Field>
              <Field label="Pincode">
                <Input required value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="411001" />
              </Field>

              <label className="flex items-center gap-2 text-sm text-ink-600">
                <input
                  type="checkbox"
                  checked={saveAddress}
                  onChange={(e) => setSaveAddress(e.target.checked)}
                  className="h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-500"
                />
                Save this address
              </label>

              {saveAddress && (
                <Field label="Save as">
                  <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="home" />
                </Field>
              )}
            </div>
          )}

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
