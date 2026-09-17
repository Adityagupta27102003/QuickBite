import { PaymentMethod } from '@quickbite/shared';
import { apiFetch } from './client';
import { Payment, TestInstrument } from '../types';

export type PayInput =
  | { method: PaymentMethod.CARD; card: { number: string; expiry: string; cvv: string; name?: string } }
  | { method: PaymentMethod.UPI; upi: { vpa: string } };

export function getPaymentForOrder(orderId: string): Promise<Payment> {
  return apiFetch(`/payments/order/${orderId}`);
}

/** Resolves with the captured payment; a decline rejects with an ApiError (402) carrying the updated payment. */
export function payForOrder(orderId: string, input: PayInput): Promise<Payment> {
  return apiFetch(`/payments/order/${orderId}/pay`, { method: 'POST', body: JSON.stringify(input) });
}

export function getTestInstruments(): Promise<TestInstrument[]> {
  return apiFetch('/payments/test-instruments');
}
