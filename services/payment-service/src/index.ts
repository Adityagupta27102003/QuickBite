import './config/env';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { KAFKA_TOPICS } from '@quickbite/shared';
import routes from './routes';
import pool from './config/db';
import { ensureSchema } from './config/schema';
import { connectProducer, isKafkaReady, startConsumer } from './config/kafka';
import { handleOrderCancelled, handleOrderDelivered, handleOrderPlaced } from './events/handlers';
import { startExpirySweeper } from './jobs/expirySweeper';

const app = express();
const PORT = process.env.PORT || 3005;

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
// Payment bodies are a handful of short fields; anything larger is not ours.
app.use(express.json({ limit: '10kb' }));

// ─── Routes ───────────────────────────────────────────────────────
app.use('/api/v1', routes);

// ─── Health Check ─────────────────────────────────────────────────
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    if (!isKafkaReady()) throw new Error('Kafka not connected');
    res.json({ status: 'ok', service: 'payment-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Start ────────────────────────────────────────────────────────
async function start() {
  // Without its table the service cannot do anything useful, so a schema
  // failure stops startup rather than serving 500s.
  await ensureSchema();
  console.log('✅ payments schema ready');

  app.listen(PORT, () => {
    console.log(`🚀 Payment Service running on port ${PORT}`);
  });

  try {
    await connectProducer();
    await startConsumer({
      [KAFKA_TOPICS.ORDER_PLACED]: handleOrderPlaced,
      [KAFKA_TOPICS.ORDER_DELIVERED]: handleOrderDelivered,
      [KAFKA_TOPICS.ORDER_CANCELLED]: handleOrderCancelled,
    });
  } catch (err) {
    console.error('Kafka connection error:', err);
  }

  startExpirySweeper();
}

start().catch((err) => {
  console.error('Payment service failed to start:', err);
  process.exit(1);
});

export default app;
