import { apiFetch, apiUpload } from './client';
import { Address } from '@quickbite/shared';
import { Restaurant, MenuItem, Paginated, City } from '../types';

export interface RestaurantListParams {
  city?: string;
  cuisine?: string;
  q?: string;
  page?: number;
  limit?: number;
}

function toQueryString(params: object): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') usp.set(key, String(value));
  }
  const qs = usp.toString();
  return qs ? `?${qs}` : '';
}

export function listRestaurants(params: RestaurantListParams = {}): Promise<Paginated<Restaurant>> {
  return apiFetch(`/restaurants${toQueryString(params)}`);
}

export function getCities(): Promise<City[]> {
  return apiFetch('/restaurants/cities');
}

export function getRestaurant(id: string): Promise<Restaurant> {
  return apiFetch(`/restaurants/${id}`);
}

export function getMyRestaurants(): Promise<Restaurant[]> {
  return apiFetch('/restaurants/mine');
}

export interface CreateRestaurantInput {
  name: string;
  description?: string;
  cuisine: string[];
  address: Address;
  phone?: string;
  email?: string;
  deliveryFee?: number;
  minOrderAmount?: number;
  avgPreparationTime?: number;
}

export function createRestaurant(input: CreateRestaurantInput): Promise<Restaurant> {
  return apiFetch('/restaurants', { method: 'POST', body: JSON.stringify(input) });
}

export function updateRestaurant(id: string, input: Partial<CreateRestaurantInput & { isOpen: boolean }>): Promise<Restaurant> {
  return apiFetch(`/restaurants/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
}

export function getMenu(restaurantId: string): Promise<MenuItem[]> {
  return apiFetch(`/menus/${restaurantId}`);
}

export interface MenuItemInput {
  name: string;
  description?: string;
  price: number;
  category: string;
  isVeg?: boolean;
  isAvailable?: boolean;
}

export function addMenuItem(restaurantId: string, input: MenuItemInput): Promise<MenuItem> {
  return apiFetch(`/menus/${restaurantId}`, { method: 'POST', body: JSON.stringify(input) });
}

export function updateMenuItem(
  restaurantId: string,
  itemId: string,
  input: Partial<MenuItemInput>
): Promise<MenuItem> {
  return apiFetch(`/menus/${restaurantId}/${itemId}`, { method: 'PATCH', body: JSON.stringify(input) });
}

export function deleteMenuItem(restaurantId: string, itemId: string): Promise<null> {
  return apiFetch(`/menus/${restaurantId}/${itemId}`, { method: 'DELETE' });
}

export function uploadRestaurantImage(id: string, file: File): Promise<Restaurant> {
  const formData = new FormData();
  formData.append('image', file);
  return apiUpload(`/restaurants/${id}/image`, formData);
}

export function uploadMenuItemImage(restaurantId: string, itemId: string, file: File): Promise<MenuItem> {
  const formData = new FormData();
  formData.append('image', file);
  return apiUpload(`/menus/${restaurantId}/${itemId}/image`, formData);
}
