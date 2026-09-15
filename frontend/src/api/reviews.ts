import { apiFetch } from './client';
import { Review, Paginated } from '../types';

export interface SubmitReviewInput {
  orderId: string;
  rating: number;
  comment?: string;
}

export function submitReview(input: SubmitReviewInput): Promise<Review> {
  return apiFetch('/reviews', { method: 'POST', body: JSON.stringify(input) });
}

export function getRestaurantReviews(
  restaurantId: string,
  page = 1,
  limit = 20
): Promise<Paginated<Review> & { averageRating: number }> {
  return apiFetch(`/reviews/restaurant/${restaurantId}?page=${page}&limit=${limit}`);
}

/** Order ids the current customer has already reviewed. */
export function getMyReviewedOrderIds(): Promise<string[]> {
  return apiFetch('/reviews/mine');
}
