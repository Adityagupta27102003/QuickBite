import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes from './routes';
import { connectDB } from './config/db';
import mongoose from './config/db';
import redis from './config/redis';

const app = express();
const PORT = process.env.PORT || 3002;

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────
app.use('/api/v1', routes);

// ─── Health Check ─────────────────────────────────────────────────
app.get('/health', async (_req, res) => {
  try {
    const mongoOk = mongoose.connection.readyState === 1;
    await redis.ping();
    if (!mongoOk) throw new Error('MongoDB not connected');
    res.json({ status: 'ok', service: 'restaurant-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Start ────────────────────────────────────────────────────────
connectDB().then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Restaurant Service running on port ${PORT}`);
  });
});

export default app;
