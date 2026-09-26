import { Kafka, logLevel } from 'kafkajs';
import { KAFKA_TOPICS } from '@quickbite/shared';

const kafka = new Kafka({
  clientId: 'tracking-service',
  brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
  logLevel: logLevel.ERROR,
});

const producer = kafka.producer();
const consumer = kafka.consumer({ groupId: 'tracking-service' });

let producerConnected = false;
let consumerConnected = false;

export async function connectProducer(): Promise<void> {
  await producer.connect();
  producerConnected = true;
  console.log('✅ Kafka producer connected');
}

export function isKafkaReady(): boolean {
  return producerConnected && consumerConnected;
}

/**
 * Positions are published, never awaited by the caller that recorded them: a
 * broker hiccup must not fail a driver's ping, because the position is already
 * in Redis and the customer's next poll will pick it up regardless.
 */
export async function publishEvent(topic: string, payload: unknown): Promise<void> {
  if (!producerConnected) {
    console.error(`Kafka not connected, dropping event for topic ${topic}`);
    return;
  }
  await producer.send({ topic, messages: [{ value: JSON.stringify(payload) }] });
}

export type TopicHandler = (raw: string) => Promise<unknown>;

/**
 * Subscribes each topic to its handler. Handlers must be idempotent - Kafka
 * delivers at least once - and a throw is caught here, because an uncaught
 * error makes kafkajs redeliver the same message forever and stall the
 * partition behind it.
 */
export async function startConsumer(handlers: Record<string, TopicHandler>): Promise<void> {
  await consumer.connect();
  for (const topic of Object.keys(handlers)) {
    await consumer.subscribe({ topic, fromBeginning: false });
  }

  await consumer.run({
    eachMessage: async ({ topic, message }) => {
      if (!message.value) return;
      try {
        await handlers[topic](message.value.toString());
      } catch (err) {
        console.error(`Failed to process ${topic}:`, err);
      }
    },
  });

  consumerConnected = true;
  console.log(`✅ Kafka consumer subscribed to ${Object.keys(handlers).join(', ')}`);
}

export { KAFKA_TOPICS };
