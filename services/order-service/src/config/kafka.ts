import { Kafka, logLevel } from 'kafkajs';

const kafka = new Kafka({
  clientId: 'order-service',
  brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
  logLevel: logLevel.ERROR,
});

const producer = kafka.producer();
const consumer = kafka.consumer({ groupId: 'order-service' });
let connected = false;
let consumerConnected = false;

export async function connectProducer(): Promise<void> {
  await producer.connect();
  connected = true;
  console.log('✅ Kafka producer connected');
}

export function isProducerConnected(): boolean {
  return connected;
}

// Publishing failures are logged by the caller and never block the HTTP
// response — a Kafka hiccup shouldn't fail an otherwise-valid order/status update.
export async function publishEvent(topic: string, payload: unknown): Promise<void> {
  if (!connected) {
    console.error(`Kafka not connected, dropping event for topic ${topic}`);
    return;
  }
  await producer.send({ topic, messages: [{ value: JSON.stringify(payload) }] });
}

/**
 * Subscribes to the payment outcomes order-service mirrors onto orders. A
 * handler that throws is caught here: uncaught, kafkajs would redeliver the
 * same message forever and stall everything queued behind it.
 */
export async function startConsumer(handlers: Record<string, (raw: string) => Promise<unknown>>): Promise<void> {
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

export function isConsumerConnected(): boolean {
  return consumerConnected;
}

export default producer;
