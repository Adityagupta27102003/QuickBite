import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Trash2, ShoppingCart, Store, MapPin, Check, Banknote, CreditCard, Smartphone } from 'lucide-react';
import { LatLng, PaymentMethod } from '@quickbite/shared';
import { useLocationStore } from '../store/locationStore';
import { sameCity } from '../utils/geo';
import { useCartStore } from '../store/cartStore';
import { placeOrder } from '../api/orders';
import { getAddresses, addAddress } from '../api/addresses';
import { Button, Input, Field, Card, ErrorBanner, EmptyState, Spinner } from '../components/ui';
import { FoodPlaceholder } from '../components/illustrations';
import { PointPicker } from '../components/PointPicker';
import { ApiError, assetUrl } from '../api/client';

const NEW_ADDRESS = 'new';

const PAYMENT_OPTIONS = [
  { method: PaymentMethod.CARD, label: 'Card', hint: 'Credit or debit', icon: CreditCard },
  { method: PaymentMethod.UPI, label: 'UPI', hint: 'Any UPI app', icon: Smartphone },
  { method: PaymentMethod.COD, label: 'Cash', hint: 'Pay on delivery', icon: Banknote },
];

export function CartPage() {
  const { restaurantId, restaurantName, items, updateQuantity, removeItem, clear } = useCartStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const deliveryCity = useLocationStore((s) => s.city);
  const [selectedId, setSelectedId] = useState<string>(NEW_ADDRESS);
  const [street, setStreet] = useState('');
  // The cart holds one restaurant from the city being browsed, so a new
  // address starts in that city.
  const [city, setCity] = useState(deliveryCity ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(PaymentMethod.CARD);
  const [pincode, setPincode] = useState('');
  // Optional pin for the new address. With it, live tracking can show the
  // courier approaching the actual door rather than the middle of the city.
  const [point, setPoint] = useState<LatLng | null>(null);
  const [label, setLabel] = useState('home');
  const [saveAddress, setSaveAddress] = useState(true);
  const [notes, setNotes] = useState('');

  const { data: addresses, isLoading: loadingAddresses } = useQuery({
    queryKey: ['addresses'],
    queryFn: getAddresses,
  });

  // Only addresses in the delivery city can receive this order; the others are
  // shown but cannot be picked, rather than failing at checkout.
  const deliverable = (a: { city: string }) => !deliveryCity || sameCity(a.city, deliveryCity);

  // Pre-select the default (or first) saved address in this city once they load.
  useEffect(() => {
    if (addresses && addresses.length > 0 && selectedId === NEW_ADDRESS) {
      const inCity = addresses.filter((a) => !deliveryCity || sameCity(a.city, deliveryCity));
      const preferred = inCity.find((a) => a.is_default) ?? inCity[0];
      if (preferred) setSelectedId(preferred.id);
    }
  }, [addresses, selectedId, deliveryCity]);

  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const chosen = addresses?.find((a) => a.id === selectedId);
  const usingNew = selectedId === NEW_ADDRESS;
  const canSubmit = usingNew ? street.trim() && city.trim() && pincode.trim() : !!chosen;

  const mutation = useMutation({
    mutationFn: async () => {
      // Coordinates ride along with the order, so tracking can place the
      // destination without having to read the customer's address book.
      const deliveryAddress = usingNew
        ? { street, city, pincode, ...(point ?? {}) }
        : {
            street: chosen!.street,
            city: chosen!.city,
            pincode: chosen!.pincode,
            ...(chosen!.lat != null && chosen!.lng != null
              ? { lat: chosen!.lat, lng: chosen!.lng }
              : {}),
          };

      // Saving the address is a convenience, not part of the order - if it
      // fails the order should still go through.
      if (usingNew && saveAddress) {
        try {
          await addAddress({
            label,
            street,
            city,
            pincode,
            ...(point ?? {}),
            is_default: !addresses?.length,
          });
          queryClient.invalidateQueries({ queryKey: ['addresses'] });
        } catch {
          // ignore - proceed with the order
        }
      }

      return placeOrder({
        restaurantId: restaurantId!,
        items: items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity })),
        deliveryAddress,
        paymentMethod,
        notes: notes || undefined,
      });
    },
    onSuccess: (order) => {
      clear();
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      // An online order is not sent to the kitchen until it is paid.
      navigate(order.paymentMethod === PaymentMethod.COD ? `/orders/${order.id}` : `/orders/${order.id}/pay`);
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
                  disabled={!deliverable(a)}
                  title={deliverable(a) ? undefined : `Outside ${deliveryCity}`}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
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
                      {!deliverable(a) && (
                        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-700">
                          Outside {deliveryCity}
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
              <Field
                label="City"
                hint={deliveryCity ? `We can only deliver within ${deliveryCity}` : "Must match the restaurant's city"}
              >
                <Input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="Pune" />
              </Field>
              <Field label="Pincode">
                <Input required value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="411001" />
              </Field>
              <PointPicker value={point} onChange={setPoint} city={city || deliveryCity || undefined} />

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

          <fieldset className="space-y-2 border-t border-ink-100 pt-4">
            <legend className="mb-2 text-sm font-bold text-ink-900">Pay with</legend>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_OPTIONS.map(({ method, label, hint, icon: Icon }) => {
                const active = paymentMethod === method;
                return (
                  <label
                    key={method}
                    className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border p-3 text-center transition-colors ${
                      active ? 'border-brand-400 bg-brand-50' : 'border-ink-200 bg-white hover:border-ink-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="payment-method"
                      value={method}
                      checked={active}
                      onChange={() => setPaymentMethod(method)}
                      className="sr-only"
                    />
                    <Icon className={`h-5 w-5 ${active ? 'text-brand-600' : 'text-ink-400'}`} />
                    <span className="text-sm font-bold text-ink-900">{label}</span>
                    <span className="text-[11px] leading-tight text-ink-500">{hint}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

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
            {paymentMethod === PaymentMethod.COD ? 'Place order' : 'Continue to payment'} · ₹{subtotal.toFixed(2)}
          </Button>
        </Card>
      </div>
    </div>
  );
}
