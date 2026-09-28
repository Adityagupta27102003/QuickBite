import './config/env';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes from './routes';
import redis from './config/redis';
import { startConsumer, isConsumerConnected } from './config/kafka';
import { attachWebSocketServer } from './ws/socketServer';
import { retryForever } from '@quickbite/shared';

const app = express();
const PORT = process.env.PORT || 3004;

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────
app.use('/api/v1', routes);

// ─── Health Check ─────────────────────────────────────────────────
app.get('/health', async (_req, res) => {
  try {
    await redis.ping();
    if (!isConsumerConnected()) throw new Error('Kafka consumer not connected');
    res.json({ status: 'ok', service: 'notification-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Start ────────────────────────────────────────────────────────
const server = app.listen(PORT, () => {
  console.log(`🚀 Notification Service running on port ${PORT}`);
});

attachWebSocketServer(server);
retryForever('Kafka consumer', startConsumer);

export default app;
