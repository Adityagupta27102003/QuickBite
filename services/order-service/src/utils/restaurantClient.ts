const RESTAURANT_SERVICE_URL = process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002';

export interface RestaurantSummary {
  _id: string;
  ownerId: string;
  isOpen: boolean;
  deliveryFee: number;
  minOrderAmount: number;
  address: {
    city: string;
  };
}

export interface MenuItemSummary {
  _id: string;
  name: string;
  price: number;
  isAvailable: boolean;
}

export async function getRestaurant(restaurantId: string): Promise<RestaurantSummary | null> {
  const res = await fetch(`${RESTAURANT_SERVICE_URL}/api/v1/restaurants/${restaurantId}`);
  if (!res.ok) return null;
  const body = (await res.json()) as { data: RestaurantSummary };
  return body.data;
}

export async function getMenuItems(restaurantId: string): Promise<MenuItemSummary[]> {
  const res = await fetch(`${RESTAURANT_SERVICE_URL}/api/v1/menus/${restaurantId}`);
  if (!res.ok) return [];
  const body = (await res.json()) as { data: MenuItemSummary[] };
  return body.data;
}
