import './config/env';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes from './routes';
import redis from './config/redis';
import { KAFKA_TOPICS } from '@quickbite/shared';
import { connectProducer, isKafkaReady, startConsumer } from './config/kafka';
import { handleOrderFinished } from './events/handlers';
import { startCourierSimulator } from './jobs/courierSimulator';

const app = express();
const PORT = process.env.PORT || 3006;

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
// A position is five numbers; anything larger is not ours.
app.use(express.json({ limit: '4kb' }));

// ─── Routes ───────────────────────────────────────────────────────
app.use('/api/v1', routes);

// ─── Health Check ─────────────────────────────────────────────────
app.get('/health', async (_req, res) => {
  try {
    await redis.ping();
    if (!isKafkaReady()) throw new Error('Kafka not connected');
    res.json({ status: 'ok', service: 'tracking-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Start ────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🚀 Tracking Service running on port ${PORT}`);
});

// Kafka relays positions to the customer's socket and tells us when a delivery
// has ended. Redis already holds the positions and every key has a TTL, so a
// broker that is slow to come up delays live pushes rather than stopping the
// service from answering or leaving anything tracked forever.
async function connectKafka() {
  await connectProducer();
  await startConsumer({
    [KAFKA_TOPICS.ORDER_DELIVERED]: handleOrderFinished,
    [KAFKA_TOPICS.ORDER_CANCELLED]: handleOrderFinished,
  });
}

connectKafka().catch((err) => console.error('Kafka connection error:', err));

startCourierSimulator();

export default app;
