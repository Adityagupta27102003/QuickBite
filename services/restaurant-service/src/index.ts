import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes from './routes';
import { connectDB } from './config/db';
import mongoose from './config/db';
import redis from './config/redis';
import { UPLOADS_DIR } from './config/uploads';
import { startConsumer, isConsumerConnected } from './config/kafka';
import { errorResponse } from '@quickbite/shared';

const app = express();
const PORT = process.env.PORT || 3002;

// ─── Middleware ───────────────────────────────────────────────────
// Uploaded images are embedded cross-origin (frontend origin != gateway
// origin), which helmet's default same-origin resource policy would block.
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors());
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/api/v1', routes);

// ─── Health Check ─────────────────────────────────────────────────
app.get('/health', async (_req, res) => {
  try {
    const mongoOk = mongoose.connection.readyState === 1;
    await redis.ping();
    if (!mongoOk) throw new Error('MongoDB not connected');
    if (!isConsumerConnected()) throw new Error('Kafka consumer not connected');
    res.json({ status: 'ok', service: 'restaurant-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Error handler (e.g. multer file-type/size rejections) ────────
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Request error:', err);
  res.status(400).json(errorResponse(err.message || 'Request failed'));
});

// ─── Start ────────────────────────────────────────────────────────
connectDB().then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Restaurant Service running on port ${PORT}`);
  });
  startConsumer().catch((err) => console.error('Kafka consumer connection error:', err));
});

export default app;
