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
| payment-service | 3005 | PostgreSQL + Kafka | Card/UPI payments, refunds, payment expiry, cash-on-delivery capture |

## Infrastructure

| Tool | Port | Purpose |
|---|---|---|
| PostgreSQL | 5432 (host port: `POSTGRES_HOST_PORT`) | Relational data (users, orders, payments) |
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

Payments run alongside the order as their own choreography - no service calls another to ask about a payment:

```
order.placed ─────────► payment-service opens a payment
                         card/UPI → awaiting_payment (15 min window)
                         cash     → cod_pending

customer pays ─────────► payment.succeeded ─► order-service marks the order paid
                         payment.failed    ─► order-service marks it failed (retryable)

window passes ─────────► payment.expired   ─► order-service cancels the order
order.cancelled ───────► payment-service refunds a captured payment ─► payment.refunded
order.delivered ───────► payment-service marks cash collected       ─► payment.succeeded
```

## Payments

The restaurant cannot accept a card or UPI order until it is paid - the kitchen
sees "waiting for the customer to pay" instead of an Accept button, and the API
refuses the transition. Cash orders go straight through.

There are no real gateway keys, so payment-service charges a **simulated gateway**
that behaves like a gateway's test mode. It accepts only published test
instruments, and refuses a real card number before anything is recorded:

| Instrument | Result |
|---|---|
| `4111 1111 1111 1111`, `5555 5555 5555 4444` | Succeeds |
| `4000 0000 0000 0002` | Declined by the bank |
| `4000 0000 0000 9995` | Insufficient funds |
| `success@quickbite` | UPI succeeds |
| `failure@quickbite` | UPI declined |

Any future expiry and any 3-digit CVV work. The checkout page lists these with
one-click fill. Only a card's brand and last four digits are ever stored.

What the payment flow guarantees, each covered by tests:

- **No double charges.** Paying takes a row lock via a conditional `UPDATE`, so a
  double-click or a second tab gets a 409 instead of a second charge.
- **Refund on cancel.** Cancelling a paid order refunds it - including an order
  cancelled *while* its payment is in flight, which is refunded the moment the
  charge completes.
- **Expiry.** A card/UPI order unpaid after `PAYMENT_WINDOW_MINUTES` (default 15)
  is expired by a sweep and the order cancelled. A crash mid-payment is released
  as a retryable failure after two minutes rather than stranding the customer.
- **Five attempts.** A mistyped card number is a validation error and does not
  count; a decline does.
- **Idempotent consumers.** Every event handler is a conditional update, so
  Kafka redelivering a message changes nothing the second time.

To plug in a real gateway, replace `charge` and `refund` in
`services/payment-service/src/gateway/simulatedGateway.ts`; nothing else talks
to the gateway.

## Delivery city

Restaurants only deliver within their own city (order-service enforces this on
every order), so customers browse one city at a time. The header's location
picker offers **Use my current location** or a list of served cities.

- The browser's position is matched to the nearest city **in the browser**, so
  precise coordinates never reach the server. Anyone more than ~50 km from every
  served city is told there is no delivery in their area rather than guessed into
  one.
- Before anyone chooses, the city defaults to the customer's saved default
  address when that city is served.
- A restaurant opened from another city (an old tab, a shared link) stays
  readable but cannot be ordered from, with a one-click switch.
- Switching city with a full cart asks first, then empties it - the cart's
  restaurant cannot deliver to the new city.

Served cities and their coordinates come from `GET /api/v1/restaurants/cities`.
A new city appears automatically once it has a restaurant; add its coordinates to
`services/restaurant-service/src/utils/cities.ts` for location detection to find it.

## Tests

```bash
npm test                   # 509 unit tests across the services and the frontend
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
node scripts/smoke-test.js           # 51 checks, including payments and the Kafka rating path
```

CI (`.github/workflows/ci.yml`) runs typecheck and unit tests, builds all seven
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
