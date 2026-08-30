import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes from './routes';
import pool from './config/db';
import redis from './config/redis';

const app = express();
const PORT = process.env.PORT || 3001;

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
    await redis.ping();
    res.json({ status: 'ok', service: 'user-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Start ────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🚀 User Service running on port ${PORT}`);
});

export default app;
