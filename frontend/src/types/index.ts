import { Address, OrderStatus } from '@quickbite/shared';

export interface Restaurant {
  _id: string;
  name: string;
  description?: string;
  ownerId: string;
  cuisine: string[];
  address: Address;
  phone?: string;
  email?: string;
  isOpen: boolean;
  rating: number;
  ratingCount: number;
  deliveryFee: number;
  minOrderAmount: number;
  avgPreparationTime: number;
  images: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CustomizationOption {
  label: string;
  priceDelta: number;
}

export interface CustomizationGroup {
  name: string;
  required: boolean;
  multiple: boolean;
  options: CustomizationOption[];
}

export interface MenuItem {
  _id: string;
  restaurantId: string;
  name: string;
  description?: string;
  price: number;
  category: string;
  isVeg: boolean;
  isAvailable: boolean;
  imageUrl?: string;
  customizations: CustomizationGroup[];
}

export interface OrderItem {
  id: string;
  order_id: string;
  menu_item_id: string;
  name: string;
  price: number;
  quantity: number;
  customizations: unknown;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  status: OrderStatus;
  driver_id: string | null;
  total_amount: number;
  delivery_fee: number;
  delivery_address: Address;
  payment_status: string;
  payment_method: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
  items: OrderItem[];
}

/** A row from user-service's `addresses` table (snake_case, as stored). */
export interface SavedAddress {
  id: string;
  label: string;
  street: string;
  city: string;
  state: string | null;
  pincode: string;
  lat: number | null;
  lng: number | null;
  is_default: boolean;
  created_at: string;
}

export interface Review {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  read: boolean;
  timestamp: string;
  createdAt: string;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
