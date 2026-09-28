import './config/env';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes, { internalRouter } from './routes';
import pool from './config/db';
import redis from './config/redis';
import { runMigrations } from '@quickbite/shared';
import { migrations } from './migrations';

const app = express();
const PORT = process.env.PORT || 3001;

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────
app.use('/api/v1', routes);
app.use('/internal', internalRouter);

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
async function start() {
  const applied = await runMigrations(pool, migrations);
  console.log(`✅ Schema up to date${applied.length ? ` (applied ${applied.join(', ')})` : ''}`);

  app.listen(PORT, () => {
    console.log(`🚀 User Service running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error('User service failed to start:', err);
  process.exit(1);
});

export default app;
