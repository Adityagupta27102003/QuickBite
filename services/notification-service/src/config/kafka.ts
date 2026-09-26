import { Kafka, logLevel } from 'kafkajs';
import { DeliveryLocationEvent, KAFKA_TOPICS } from '@quickbite/shared';
import { saveNotification } from '../utils/notificationStore';
import { broadcastToUser } from '../ws/socketServer';

const kafka = new Kafka({
  clientId: 'notification-service',
  brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
  logLevel: logLevel.ERROR,
});

const consumer = kafka.consumer({ groupId: 'notification-service' });
let connected = false;

const TOPICS = [KAFKA_TOPICS.NOTIFICATION_SEND, KAFKA_TOPICS.DELIVERY_LOCATION];

interface NotificationEvent {
  userId: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

/**
 * This service owns the only socket the frontend keeps open, so anything that
 * has to reach a logged-in user live comes through here. Two topics do, and they
 * are handled differently on purpose:
 *
 * - notification.send is *news*: stored, counted as unread, and replayable from
 *   the notification history long after it arrives.
 * - delivery.location is *state*: only the current value means anything. Storing
 *   a position every few seconds would bury a customer's real notifications
 *   under hundreds of map updates and inflate the unread badge, so it is
 *   relayed to the socket and never written down.
 */
export async function startConsumer(): Promise<void> {
  await consumer.connect();
  for (const topic of TOPICS) {
    await consumer.subscribe({ topic, fromBeginning: false });
  }

  await consumer.run({
    eachMessage: async ({ topic, message }) => {
      if (!message.value) return;
      try {
        if (topic === KAFKA_TOPICS.DELIVERY_LOCATION) {
          const event = JSON.parse(message.value.toString()) as DeliveryLocationEvent;
          broadcastToUser(event.userId, {
            type: 'delivery_location',
            orderId: event.orderId,
            position: event.position,
            etaMinutes: event.etaMinutes,
            timestamp: event.timestamp,
          });
          return;
        }

        const event = JSON.parse(message.value.toString()) as NotificationEvent;
        const notification = await saveNotification(event);
        broadcastToUser(event.userId, notification);
      } catch (err) {
        console.error(`Failed to process ${topic} event:`, err);
      }
    },
  });

  connected = true;
  console.log(`✅ Kafka consumer connected and subscribed to ${TOPICS.join(', ')}`);
}

export function isConsumerConnected(): boolean {
  return connected;
}
