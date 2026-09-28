import './config/env';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes from './routes';
import pool from './config/db';
import { retryForever, runMigrations } from '@quickbite/shared';
import { migrations } from './migrations';
import { connectProducer, isProducerConnected, isConsumerConnected, startConsumer } from './config/kafka';
import { PAYMENT_TOPIC_HANDLERS } from './events/paymentHandlers';

const app = express();
const PORT = process.env.PORT || 3003;

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────
app.use('/api/v1', routes);

// ─── Health Check ─────────────────────────────────────────────────
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    if (!isProducerConnected()) throw new Error('Kafka producer not connected');
    if (!isConsumerConnected()) throw new Error('Kafka consumer not connected');
    res.json({ status: 'ok', service: 'order-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Start ────────────────────────────────────────────────────────
async function start() {
  const applied = await runMigrations(pool, migrations);
  console.log(`✅ Schema up to date${applied.length ? ` (applied ${applied.join(', ')})` : ''}`);

  app.listen(PORT, () => {
    console.log(`🚀 Order Service running on port ${PORT}`);
  });

  // Not awaited: orders can still be read while the broker is coming up, and
  // the health check reports Kafka as down until this completes.
  retryForever('Kafka connection', async () => {
    await connectProducer();
    await startConsumer(PAYMENT_TOPIC_HANDLERS);
  });
}

start().catch((err) => {
  console.error('Order service failed to start:', err);
  process.exit(1);
});

export default app;
