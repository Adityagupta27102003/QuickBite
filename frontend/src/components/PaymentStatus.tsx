import { PaymentMethod, PaymentRecordStatus } from '@quickbite/shared';
import { Payment } from '../types';

const STYLES: Record<PaymentRecordStatus, string> = {
  [PaymentRecordStatus.AWAITING_PAYMENT]: 'bg-amber-50 text-amber-700 ring-amber-200',
  [PaymentRecordStatus.PROCESSING]: 'bg-blue-50 text-blue-700 ring-blue-200',
  [PaymentRecordStatus.CAPTURED]: 'bg-green-50 text-green-700 ring-green-200',
  [PaymentRecordStatus.FAILED]: 'bg-red-50 text-red-700 ring-red-200',
  [PaymentRecordStatus.EXPIRED]: 'bg-ink-100 text-ink-600 ring-ink-200',
  [PaymentRecordStatus.REFUNDED]: 'bg-purple-50 text-purple-700 ring-purple-200',
  [PaymentRecordStatus.COD_PENDING]: 'bg-ink-100 text-ink-700 ring-ink-200',
  [PaymentRecordStatus.CANCELLED]: 'bg-ink-100 text-ink-600 ring-ink-200',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentRecordStatus, string> = {
  [PaymentRecordStatus.AWAITING_PAYMENT]: 'Awaiting payment',
  [PaymentRecordStatus.PROCESSING]: 'Processing',
  [PaymentRecordStatus.CAPTURED]: 'Paid',
  [PaymentRecordStatus.FAILED]: 'Payment failed',
  [PaymentRecordStatus.EXPIRED]: 'Expired',
  [PaymentRecordStatus.REFUNDED]: 'Refunded',
  [PaymentRecordStatus.COD_PENDING]: 'Pay on delivery',
  [PaymentRecordStatus.CANCELLED]: 'Not charged',
};

export function PaymentStatusPill({ status }: { status: PaymentRecordStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${STYLES[status]}`}
    >
      {PAYMENT_STATUS_LABELS[status]}
    </span>
  );
}

/** "Visa •••• 1111", "UPI su***@quickbite", "Cash on delivery", or just the method. */
export function describePayment(payment: Pick<Payment, 'method' | 'cardBrand' | 'cardLast4' | 'upiVpaMasked'>): string {
  if (payment.method === PaymentMethod.COD) return 'Cash on delivery';
  if (payment.method === PaymentMethod.CARD) {
    return payment.cardLast4 ? `${payment.cardBrand ?? 'Card'} •••• ${payment.cardLast4}` : 'Card';
  }
  return payment.upiVpaMasked ? `UPI ${payment.upiVpaMasked}` : 'UPI';
}

/** A payment the customer can still complete. */
export function isPayable(payment?: Payment): boolean {
  return (
    !!payment &&
    (payment.status === PaymentRecordStatus.AWAITING_PAYMENT || payment.status === PaymentRecordStatus.FAILED) &&
    payment.attemptsRemaining > 0
  );
}
