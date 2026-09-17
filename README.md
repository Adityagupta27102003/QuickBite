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
| PostgreSQL | 5432 (host port: `POSTGRES_HOST_PORT`) | Relational data (users, orders) |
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

### 2. Generate secrets
```bash
cp .env.example .env
npm run secrets            # fills in JWT secrets and datastore passwords
```
The root `.env` is the single place real secrets live: `docker compose` reads it
automatically, and every credential in `docker-compose.yml` is interpolated from
it. It is gitignored and excluded from Docker build context, so secrets never
reach an image.

Each service validates its secrets before it starts listening and refuses to
boot on anything missing, short, low-entropy, or left at an example value. All
services must share one `JWT_SECRET` — user-service signs tokens and everyone
else verifies them — so each logs a short fingerprint of it at boot:

```
JWT_SECRET fingerprint f9418727
```

If those differ between services, tokens will not verify and every request 401s.

### 3. Run everything in Docker
```bash
npm run dev
```
This brings up all infrastructure (Postgres, MongoDB, Redis, Kafka, Zookeeper, Kafka UI) and all 5 services + the frontend. Visit http://localhost:8081.

### 4. Or run services locally with hot reload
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

## Tests

```bash
npm test                   # 323 unit tests across the services and the frontend
npm run test:watch
npm run test:coverage      # enforces per-module thresholds, not a global percentage
npm run typecheck          # every workspace plus the test suites
```

Unit tests run the controllers directly with their data layer mocked, so no test
needs a database. They cover the parts where a regression is expensive: the order
state machine (every transition and role, exhaustively), server-side pricing and
the city restriction, review eligibility, address ownership scoping, and the
secret validation above.

What unit tests cannot catch is a service that will not boot, a wrong connection
string, or a gateway route pointing nowhere. For that there is a smoke test that
drives one real order through every service against a running stack:

```bash
npm run dev                          # or docker compose up -d
node scripts/smoke-test.js           # 35 checks, including the Kafka rating path
```

CI (`.github/workflows/ci.yml`) runs typecheck and unit tests, builds all six
images, then stands the whole stack up and runs that smoke test — including a
check that every service agreed on the same JWT secret.

## Local development notes

- Each service has its own `.env` (gitignored) for host-based dev; `docker-compose.yml` overrides the database/broker hostnames to container service names when running in Docker (`localhost` only works when the process is on the host). Secrets are not in those files — they come from the root `.env`, which `src/config/env.ts` also loads when running on the host.
- Rotating `JWT_SECRET` signs everyone out, which is harmless. Rotating a **datastore** password in `.env` is not: the volumes were initialised with the old one, so the services will fail to authenticate. Either change it in the database to match first —

  ```bash
  docker exec -it quickbite-postgres psql -U quickbite -d quickbite     -c "ALTER USER quickbite WITH PASSWORD 'new-password';"
  docker exec -it quickbite-mongo mongosh -u quickbite -p old-password     --authenticationDatabase admin     --eval "db.getSiblingDB('admin').changeUserPassword('quickbite','new-password')"
  ```

  — or start from empty volumes with `docker compose down -v` (this destroys the seeded data).
- If a local antivirus or proxy does TLS interception and breaks `npm ci` inside Docker builds, see `docker/ca-certs/README.md`.
