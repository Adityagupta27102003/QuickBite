import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import proxy from 'express-http-proxy';
import rateLimit from 'express-rate-limit';
import { errorResponse } from '@quickbite/shared';

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Service URLs ─────────────────────────────────────────────────
const SERVICES = {
  user: process.env.USER_SERVICE_URL || 'http://localhost:3001',
  restaurant: process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002',
  order: process.env.ORDER_SERVICE_URL || 'http://localhost:3003',
  notification: process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3004',
};

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(morgan('combined'));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json(errorResponse('Too many requests, please slow down')),
});
app.use(limiter);

// ─── Proxy Routes ─────────────────────────────────────────────────
// All traffic goes in via :3000 and gets forwarded to the right service
app.use('/api/v1/auth', proxy(SERVICES.user));
app.use('/api/v1/users', proxy(SERVICES.user));
app.use('/api/v1/restaurants', proxy(SERVICES.restaurant));
app.use('/api/v1/menus', proxy(SERVICES.restaurant));
app.use('/api/v1/orders', proxy(SERVICES.order));
app.use('/api/v1/notifications', proxy(SERVICES.notification));

// ─── Health ───────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'api-gateway',
    services: SERVICES,
  });
});

// ─── 404 ──────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json(errorResponse('Route not found'));
});

app.listen(PORT, () => {
  console.log(`🚀 API Gateway running on port ${PORT}`);
  console.log(`   → Routing to services:`, SERVICES);
});
