import { Kafka, logLevel } from 'kafkajs';

const kafka = new Kafka({
  clientId: 'order-service',
  brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
  logLevel: logLevel.ERROR,
});

const producer = kafka.producer();
let connected = false;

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

export default producer;
