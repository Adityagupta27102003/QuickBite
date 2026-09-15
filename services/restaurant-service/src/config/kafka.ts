import { Kafka, logLevel } from 'kafkajs';
import { KAFKA_TOPICS, ReviewSubmittedEvent } from '@quickbite/shared';
import Restaurant from '../models/restaurant.model';
import { invalidateRestaurant } from '../utils/cache';

const kafka = new Kafka({
  clientId: 'restaurant-service',
  brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
  logLevel: logLevel.ERROR,
});

const consumer = kafka.consumer({ groupId: 'restaurant-service' });
let connected = false;

export function isConsumerConnected(): boolean {
  return connected;
}

/**
 * Folds a new review's score into the restaurant's running average.
 *
 * Done as a single atomic aggregation pipeline update so concurrent reviews
 * can't read-modify-write over each other (the naive
 * "fetch, average in JS, save" would lose one of two simultaneous reviews).
 */
export function ratingUpdatePipeline(rating: number) {
  return [
    {
      $set: {
        rating: {
          $round: [
            {
              $divide: [
                { $add: [{ $multiply: ['$rating', '$ratingCount'] }, rating] },
                { $add: ['$ratingCount', 1] },
              ],
            },
            2,
          ],
        },
        ratingCount: { $add: ['$ratingCount', 1] },
      },
    },
  ];
}

export async function applyRating(restaurantId: string, rating: number): Promise<boolean> {
  const result = await Restaurant.updateOne({ _id: restaurantId }, ratingUpdatePipeline(rating));
  return result.matchedCount > 0;
}

/**
 * Handles one review.submitted message. Exported so the decisions it makes -
 * which malformed events to drop, when to invalidate the cache - can be tested
 * without a broker; `apply` is injectable for the same reason.
 */
export async function handleReviewEvent(
  raw: string,
  apply: (restaurantId: string, rating: number) => Promise<boolean> = applyRating
): Promise<'applied' | 'ignored' | 'unknown-restaurant' | 'malformed'> {
  let event: ReviewSubmittedEvent;
  try {
    event = JSON.parse(raw) as ReviewSubmittedEvent;
  } catch {
    console.error('Failed to process review.submitted: unparseable message');
    return 'malformed';
  }

  // A rating outside 1-5 would skew the average permanently, and the producer
  // is a separate service - so the bound is re-checked here rather than trusted.
  if (!event.restaurantId || typeof event.rating !== 'number') return 'ignored';
  if (!Number.isInteger(event.rating) || event.rating < 1 || event.rating > 5) {
    console.error(`review.submitted carried an out-of-range rating: ${event.rating}`);
    return 'ignored';
  }

  const applied = await apply(event.restaurantId, event.rating);
  if (!applied) {
    console.error(`review.submitted for unknown restaurant ${event.restaurantId}`);
    return 'unknown-restaurant';
  }

  // The new score has to be visible on the next read.
  await invalidateRestaurant(event.restaurantId);
  console.log(`★ rating ${event.rating} applied to ${event.restaurantId}`);
  return 'applied';
}

export async function startConsumer(): Promise<void> {
  await consumer.connect();
  await consumer.subscribe({ topic: KAFKA_TOPICS.REVIEW_SUBMITTED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      // A throw here would make kafkajs retry the message forever, so a single
      // bad event must not stall the partition.
      try {
        await handleReviewEvent(message.value.toString());
      } catch (err) {
        console.error('Failed to process review.submitted:', err);
      }
    },
  });

  connected = true;
  console.log(`✅ Kafka consumer connected and subscribed to ${KAFKA_TOPICS.REVIEW_SUBMITTED}`);
}
