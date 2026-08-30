import { Kafka, logLevel } from 'kafkajs';
import { KAFKA_TOPICS } from '@quickbite/shared';
import { saveNotification } from '../utils/notificationStore';
import { broadcastToUser } from '../ws/socketServer';

const kafka = new Kafka({
  clientId: 'notification-service',
  brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
  logLevel: logLevel.ERROR,
});

const consumer = kafka.consumer({ groupId: 'notification-service' });
let connected = false;

interface NotificationEvent {
  userId: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export async function startConsumer(): Promise<void> {
  await consumer.connect();
  await consumer.subscribe({ topic: KAFKA_TOPICS.NOTIFICATION_SEND, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      try {
        const event = JSON.parse(message.value.toString()) as NotificationEvent;
        const notification = await saveNotification(event);
        broadcastToUser(event.userId, notification);
      } catch (err) {
        console.error('Failed to process notification event:', err);
      }
    },
  });

  connected = true;
  console.log(`✅ Kafka consumer connected and subscribed to ${KAFKA_TOPICS.NOTIFICATION_SEND}`);
}

export function isConsumerConnected(): boolean {
  return connected;
}
