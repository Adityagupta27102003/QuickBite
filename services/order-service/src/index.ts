import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import routes from './routes';
import pool from './config/db';
import { connectProducer, isProducerConnected } from './config/kafka';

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
    res.json({ status: 'ok', service: 'order-service' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: String(err) });
  }
});

// ─── Start ────────────────────────────────────────────────────────
connectProducer()
  .catch((err) => console.error('Kafka connection error:', err))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`🚀 Order Service running on port ${PORT}`);
    });
  });

export default app;
