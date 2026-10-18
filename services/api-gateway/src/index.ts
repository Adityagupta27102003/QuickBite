import './config/env';
import express, { Request } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import proxy from 'express-http-proxy';
import rateLimit from 'express-rate-limit';
import httpProxy from 'http-proxy';
import { errorResponse } from '@quickbite/shared';

const app = express();
const PORT = process.env.PORT || 3000;

// Behind a reverse proxy every request arrives from the proxy's address, so the
// rate limiter would count all visitors as one client and lock everyone out
// together. TRUST_PROXY is the number of proxy hops in front of the gateway
// (1 for the Caddy in docker-compose.prod.yml); unset means none, which keeps a
// directly-exposed gateway from trusting a client-forged X-Forwarded-For.
const trustedHops = Number(process.env.TRUST_PROXY);
if (Number.isInteger(trustedHops) && trustedHops > 0) {
  app.set('trust proxy', trustedHops);
}

// ─── Service URLs ─────────────────────────────────────────────────
const SERVICES = {
  user: process.env.USER_SERVICE_URL || 'http://localhost:3001',
  restaurant: process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002',
  order: process.env.ORDER_SERVICE_URL || 'http://localhost:3003',
  notification: process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3004',
  payment: process.env.PAYMENT_SERVICE_URL || 'http://localhost:3005',
  tracking: process.env.TRACKING_SERVICE_URL || 'http://localhost:3006',
};

// express-http-proxy's default path resolver uses req.url, which Express has
// already stripped of the app.use() mount prefix by the time it gets here.
// Downstream services expect the full /api/v1/... path, so preserve it.
function proxyTo(target: string) {
  return proxy(target, {
    proxyReqPathResolver: (req: Request) => req.originalUrl,
  });
}

// ─── Middleware ───────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(morgan('combined'));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json(errorResponse('Too many requests, please slow down')),
});

/**
 * A live map polls, and a driver sharing GPS pushes. Both are legitimately
 * chatty - a customer watching one delivery and a driver reporting every few
 * seconds would burn through the general budget in minutes and lock themselves
 * out of the rest of the API.
 */
const trackingLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json(errorResponse('Too many tracking requests')),
});

// ─── Proxy Routes ─────────────────────────────────────────────────
// Rate limiting applies only to the API, not to static asset serving -
// a single restaurant browse page can need dozens of image requests, and
// those shouldn't share a budget with (and starve) real API calls.
app.use('/api/v1/auth', limiter, proxyTo(SERVICES.user));
app.use('/api/v1/users', limiter, proxyTo(SERVICES.user));
app.use('/api/v1/restaurants', limiter, proxyTo(SERVICES.restaurant));
app.use('/api/v1/menus', limiter, proxyTo(SERVICES.restaurant));
app.use('/api/v1/orders', limiter, proxyTo(SERVICES.order));
app.use('/api/v1/reviews', limiter, proxyTo(SERVICES.order));
app.use('/api/v1/notifications', limiter, proxyTo(SERVICES.notification));
app.use('/api/v1/payments', limiter, proxyTo(SERVICES.payment));
// Tracking is polled every few seconds by every open order page, so it gets its
// own budget rather than eating into the one shared by the rest of the API.
app.use('/api/v1/tracking', trackingLimiter, proxyTo(SERVICES.tracking));
app.use('/uploads', proxyTo(SERVICES.restaurant));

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

const server = app.listen(PORT, () => {
  console.log(`🚀 API Gateway running on port ${PORT}`);
  console.log(`   → Routing to services:`, SERVICES);
});

// express-http-proxy is HTTP-only and can't forward WebSocket upgrades, so
// notification-service's /ws endpoint is relayed separately at the raw
// http.Server level using http-proxy, which does support ws.
const wsProxy = httpProxy.createProxyServer({ target: SERVICES.notification, ws: true });
server.on('upgrade', (req, socket, head) => {
  if (req.url?.startsWith('/ws')) {
    wsProxy.ws(req, socket, head);
  } else {
    socket.destroy();
  }
});
