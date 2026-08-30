import mongoose from 'mongoose';
import Restaurant, { IRestaurant } from '../models/restaurant.model';

type OwnershipResult =
  | { ok: true; restaurant: IRestaurant }
  | { ok: false; status: 404 | 403; message: string };

export async function getOwnedRestaurant(
  restaurantId: string,
  userId: string
): Promise<OwnershipResult> {
  if (!mongoose.isValidObjectId(restaurantId)) {
    return { ok: false, status: 404, message: 'Restaurant not found' };
  }

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) {
    return { ok: false, status: 404, message: 'Restaurant not found' };
  }
  if (restaurant.ownerId !== userId) {
    return { ok: false, status: 403, message: 'You do not own this restaurant' };
  }
  return { ok: true, restaurant };
}
