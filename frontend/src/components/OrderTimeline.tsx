import { OrderStatus } from '@quickbite/shared';
import { Check, Receipt, ChefHat, CookingPot, ShoppingBag, Bike, PartyPopper, XCircle } from 'lucide-react';

const FLOW: { status: OrderStatus; label: string; blurb: string; icon: typeof Check }[] = [
  { status: OrderStatus.PENDING, label: 'Order placed', blurb: 'Waiting for the restaurant to confirm', icon: Receipt },
  { status: OrderStatus.CONFIRMED, label: 'Confirmed', blurb: 'The restaurant accepted your order', icon: ChefHat },
  { status: OrderStatus.PREPARING, label: 'Preparing', blurb: 'Your food is being cooked', icon: CookingPot },
  { status: OrderStatus.READY, label: 'Ready for pickup', blurb: 'Waiting for a delivery partner', icon: ShoppingBag },
  { status: OrderStatus.PICKED_UP, label: 'On the way', blurb: 'Your order is out for delivery', icon: Bike },
  { status: OrderStatus.DELIVERED, label: 'Delivered', blurb: 'Enjoy your meal!', icon: PartyPopper },
];

export function OrderTimeline({ status }: { status: OrderStatus }) {
  if (status === OrderStatus.CANCELLED) {
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-red-50 p-4 ring-1 ring-inset ring-red-100">
        <XCircle className="h-6 w-6 shrink-0 text-red-600" />
        <div>
          <p className="font-bold text-red-800">Order cancelled</p>
          <p className="text-sm text-red-600">This order is no longer being prepared.</p>
        </div>
      </div>
    );
  }

  const currentIndex = FLOW.findIndex((step) => step.status === status);

  return (
    <ol className="relative">
      {FLOW.map((step, i) => {
        const done = i < currentIndex;
        const current = i === currentIndex;
        const Icon = done ? Check : step.icon;
        const isLast = i === FLOW.length - 1;

        return (
          <li key={step.status} className="relative flex gap-4 pb-6 last:pb-0">
            {/* Connector line between markers */}
            {!isLast && (
              <span
                className={`absolute left-[19px] top-10 h-[calc(100%-1.5rem)] w-0.5 ${
                  done ? 'bg-brand-500' : 'bg-ink-200'
                }`}
                aria-hidden
              />
            )}

            <span
              className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                done
                  ? 'bg-brand-500 text-white'
                  : current
                    ? 'bg-brand-600 text-white ring-4 ring-brand-500/20'
                    : 'bg-ink-100 text-ink-400'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={2.25} />
              {current && (
                <span className="absolute inset-0 animate-ping rounded-full bg-brand-500/40" aria-hidden />
              )}
            </span>

            <div className="pt-1.5">
              <p className={`font-bold ${current ? 'text-ink-900' : done ? 'text-ink-700' : 'text-ink-400'}`}>
                {step.label}
              </p>
              <p className={`text-sm ${current ? 'text-ink-600' : 'text-ink-400'}`}>{step.blurb}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
