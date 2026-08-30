# 🍔 QuickBite — Food Delivery Platform

A production-grade microservices food delivery platform built with React, TypeScript, Node.js, PostgreSQL, MongoDB, Redis, and Kafka.

## Architecture

```
                                   ┌──────────┐
                                   │ Frontend │  :5173 (dev) / :8081 (docker, nginx)
                                   │  (React) │
                                   └────┬─────┘
                                        │
                    ┌───────────────┬───┴──────────┬────────────────┐
                    ▼               ▼               ▼                │
             ┌─────────────┐ ┌─────────────┐ ┌─────────────┐         │ /ws (raw upgrade relay)
             │ API Gateway │ │             │ │             │         ▼
             │  (Express)  │ :3000         │ │             │  ┌─────────────┐
             └──────┬──────┘               │ │             │  │Notification │
           ┌─────────┼────────────────┬────┘ └─────────────┘  │  Service    │
           ▼         ▼                ▼                       │   :3004     │
    ┌─────────────┐ ┌─────────────┐ ┌─────────────┐            │  WebSocket  │
    │User Service │ │ Restaurant  │ │   Order     │            │ Redis+Kafka │
    │   :3001     │ │  Service    │ │  Service    │            └──────┬──────┘
    │ PostgreSQL  │ │   :3002     │ │   :3003     │                   │
    │   Redis     │ │   MongoDB   │ │ PostgreSQL  │◄──────────────────┘
    └─────────────┘ │   Redis     │ │   Kafka     │   notification.send
                     └──────┬──────┘ └──────┬──────┘
                            │ HTTP (price/  │ Kafka
                            │ ownership     │ (order.*)
                            │ checks)       ▼
                            └───────►(cross-service call back into restaurant-service)
```

The gateway proxies all `/api/v1/*` REST traffic to the right service, and separately relays raw WebSocket upgrades on `/ws` straight through to `notification-service` (the REST proxy library can't forward upgrades).

## Services

| Service | Port | DB | Purpose |
|---|---|---|---|
| frontend | 5173 (dev) / 8081 (docker) | — | React app: customer browse/cart/checkout, restaurant owner dashboard, driver deliveries |
| api-gateway | 3000 | — | Single entry point, rate limiting, routing, WebSocket relay |
| user-service | 3001 | PostgreSQL + Redis | Auth, profiles, addresses |
| restaurant-service | 3002 | MongoDB + Redis | Restaurants, menus, search |
| order-service | 3003 | PostgreSQL + Kafka | Checkout, order lifecycle, status transitions |
| notification-service | 3004 | Redis + Kafka | Live order updates via WebSocket + notification history |

## Infrastructure

| Tool | Port | Purpose |
|---|---|---|
| PostgreSQL | 5432 | Relational data (users, orders) |
| MongoDB | 27017 | Flexible schema (restaurants, menus) |
| Redis | 6379 | Caching, sessions, notifications |
| Kafka | 9092 | Event streaming between services |
| Kafka UI | 8080 | Monitor Kafka topics |

## Getting Started

### Prerequisites
- Docker & Docker Compose
- Node.js 20+

### 1. Install dependencies
```bash
npm install
```

### 2. Run everything in Docker
```bash
npm run dev
```
This brings up all infrastructure (Postgres, MongoDB, Redis, Kafka, Zookeeper, Kafka UI) and all 5 services + the frontend. Visit http://localhost:8081.

### 3. Or run services locally with hot reload
```bash
docker compose up -d postgres mongodb redis zookeeper kafka
npm run dev:services      # api-gateway, user, restaurant, order, notification services
npm run dev --workspace=frontend   # Vite dev server at http://localhost:5173
```

### Roles
Sign up picks a role: **Customer** (browse/order), **Restaurant Owner** (manage restaurants/menus, fulfill orders), or **Driver** (pick up/deliver ready orders). A user's role determines what the frontend shows and what the backend authorizes them to do.

## Kafka Topics (Event Flow)

```
order.placed → restaurant confirms → order.confirmed
            → kitchen starts     → order.preparing
            → food ready         → order.ready
            → driver picks up    → order.picked_up
            → delivered          → order.delivered
```

Each status-change topic also publishes to `notification.send` → consumed by notification-service → pushed live over WebSocket to the customer, and stored in Redis for notification history.

## Local development notes

- Each service has its own `.env` (gitignored) for host-based dev; `docker-compose.yml` overrides the database/broker hostnames to container service names when running in Docker (`localhost` only works when the process is on the host).
- If a local antivirus or proxy does TLS interception and breaks `npm ci` inside Docker builds, see `docker/ca-certs/README.md`.
