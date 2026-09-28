import { useQuery } from '@tanstack/react-query';
import { Bike, Phone } from 'lucide-react';
import { getOrderDriver } from '../api/orders';
import { Card } from './ui';

/** Digits and a leading +, which is all a tel: link should carry. */
export function telHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return `tel:${cleaned}`;
}

/**
 * Who is bringing the order, with a way to reach them. Only rendered while the
 * order is picked up; the API refuses outside that window too, so this is
 * convenience, not the control.
 */
export function DriverContactCard({ orderId }: { orderId: string }) {
  const { data: driver, isError } = useQuery({
    queryKey: ['orders', orderId, 'driver'],
    queryFn: () => getOrderDriver(orderId),
    staleTime: 5 * 60 * 1000,
  });

  // Like the map, this is an extra: if it cannot load, the order page is still the order.
  if (isError || !driver) return null;

  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <Bike className="h-5 w-5" />
        </span>
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Your delivery partner</p>
          <p className="font-bold text-ink-900">{driver.name}</p>
          {driver.phone ? (
            <p className="text-sm text-ink-600">{driver.phone}</p>
          ) : (
            <p className="text-sm text-ink-500">No phone number on file</p>
          )}
        </div>
      </div>

      {driver.phone && (
        <a
          href={telHref(driver.phone)}
          className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
        >
          <Phone className="h-4 w-4" />
          Call
        </a>
      )}
    </Card>
  );
}
