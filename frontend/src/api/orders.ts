import { apiFetch } from './client';
import { Address, DriverContact, OrderStatus, PaymentMethod } from '@quickbite/shared';
import { Order, Paginated } from '../types';

export interface PlaceOrderInput {
  restaurantId: string;
  items: { menuItemId: string; quantity: number }[];
  deliveryAddress: Address;
  paymentMethod?: PaymentMethod;
  notes?: string;
}

export function placeOrder(
  input: PlaceOrderInput
): Promise<{ id: string; status: OrderStatus; totalAmount: number; paymentMethod: PaymentMethod }> {
  return apiFetch('/orders', { method: 'POST', body: JSON.stringify(input) });
}

export function getMyOrders(page = 1, limit = 20): Promise<Paginated<Order>> {
  return apiFetch(`/orders/my?page=${page}&limit=${limit}`);
}

export function getRestaurantOrders(
  restaurantId: string,
  page = 1,
  limit = 20,
  status?: OrderStatus[]
): Promise<Paginated<Order>> {
  const statusParam = status?.length ? `&status=${status.join(',')}` : '';
  return apiFetch(`/orders/restaurant/${restaurantId}?page=${page}&limit=${limit}${statusParam}`);
}

export function getAvailableOrders(page = 1, limit = 20): Promise<Paginated<Order>> {
  return apiFetch(`/orders/available?page=${page}&limit=${limit}`);
}

export function getOrder(id: string): Promise<Order> {
  return apiFetch(`/orders/${id}`);
}

/** Only for the customer, and only while the order is picked up. */
export function getOrderDriver(id: string): Promise<DriverContact> {
  return apiFetch(`/orders/${id}/driver`);
}

export function updateOrderStatus(id: string, status: OrderStatus): Promise<null> {
  return apiFetch(`/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
}
