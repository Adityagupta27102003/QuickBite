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
async function applyRating(restaurantId: string, rating: number): Promise<boolean> {
  const result = await Restaurant.updateOne({ _id: restaurantId }, [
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
  ]);
  return result.matchedCount > 0;
}

export async function startConsumer(): Promise<void> {
  await consumer.connect();
  await consumer.subscribe({ topic: KAFKA_TOPICS.REVIEW_SUBMITTED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      try {
        const event = JSON.parse(message.value.toString()) as ReviewSubmittedEvent;
        if (!event.restaurantId || typeof event.rating !== 'number') return;

        const applied = await applyRating(event.restaurantId, event.rating);
        if (!applied) {
          console.error(`review.submitted for unknown restaurant ${event.restaurantId}`);
          return;
        }

        // The new score has to be visible on the next read.
        await invalidateRestaurant(event.restaurantId);
        console.log(`★ rating ${event.rating} applied to ${event.restaurantId}`);
      } catch (err) {
        console.error('Failed to process review.submitted:', err);
      }
    },
  });

  connected = true;
  console.log(`✅ Kafka consumer connected and subscribed to ${KAFKA_TOPICS.REVIEW_SUBMITTED}`);
}
