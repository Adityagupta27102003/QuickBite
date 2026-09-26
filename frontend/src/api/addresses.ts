import { apiFetch } from './client';
import { SavedAddress } from '../types';

export interface NewAddressInput {
  label?: string;
  street: string;
  city: string;
  state?: string;
  pincode: string;
  /** Optional pin, used by delivery tracking. Without it the map falls back to
   * the city centre. */
  lat?: number;
  lng?: number;
  is_default?: boolean;
}

export function getAddresses(): Promise<SavedAddress[]> {
  return apiFetch('/users/me/addresses');
}

export function addAddress(input: NewAddressInput): Promise<{ id: string }> {
  return apiFetch('/users/me/addresses', { method: 'POST', body: JSON.stringify(input) });
}

export function setDefaultAddress(addressId: string): Promise<null> {
  return apiFetch(`/users/me/addresses/${addressId}/default`, { method: 'PATCH' });
}

export function deleteAddress(addressId: string): Promise<null> {
  return apiFetch(`/users/me/addresses/${addressId}`, { method: 'DELETE' });
}
