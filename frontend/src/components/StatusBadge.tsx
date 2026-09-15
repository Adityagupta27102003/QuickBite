import { OrderStatus } from '@quickbite/shared';

const STYLES: Record<OrderStatus, string> = {
  [OrderStatus.PENDING]: 'bg-amber-50 text-amber-700 ring-amber-200',
  [OrderStatus.CONFIRMED]: 'bg-blue-50 text-blue-700 ring-blue-200',
  [OrderStatus.PREPARING]: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  [OrderStatus.READY]: 'bg-purple-50 text-purple-700 ring-purple-200',
  [OrderStatus.PICKED_UP]: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  [OrderStatus.DELIVERED]: 'bg-green-50 text-green-700 ring-green-200',
  [OrderStatus.CANCELLED]: 'bg-red-50 text-red-700 ring-red-200',
};

export const STATUS_LABELS: Record<OrderStatus, string> = {
  [OrderStatus.PENDING]: 'Pending',
  [OrderStatus.CONFIRMED]: 'Confirmed',
  [OrderStatus.PREPARING]: 'Preparing',
  [OrderStatus.READY]: 'Ready',
  [OrderStatus.PICKED_UP]: 'On the way',
  [OrderStatus.DELIVERED]: 'Delivered',
  [OrderStatus.CANCELLED]: 'Cancelled',
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
