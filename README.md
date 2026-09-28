# 🍔 QuickBite — Food Delivery Platform

A production-grade microservices food delivery platform built with React, TypeScript, Node.js, PostgreSQL, MongoDB, Redis, and Kafka.

## Architecture

```
                              ┌──────────┐
                              │ Frontend │  :5173 (dev) / :8081 (docker, nginx)
                              │  (React) │  Leaflet map over OpenStreetMap tiles
                              └────┬─────┘
           REST /api/v1/*          │          /ws  (WebSocket upgrade)
                                   ▼
                        ┌─────────────────────┐
                        │     API Gateway     │  :3000
                        │      (Express)      │  routing + rate limits
                        └──────────┬──────────┘
      ┌──────────┬──────────┬──────┴───┬──────────┬────────────────┐
      ▼          ▼          ▼          ▼          ▼                ▼
 ┌─────────┐┌──────────┐┌─────────┐┌─────────┐┌──────────┐┌──────────────┐
 │  User   ││Restaurant││  Order  ││ Payment ││ Tracking ││ Notification │
 │  :3001  ││  :3002   ││  :3003  ││  :3005  ││  :3006   ││    :3004     │
 │Postgres ││ MongoDB  ││Postgres ││Postgres ││  Redis   ││    Redis     │
 │  Redis  ││  Redis   ││  Kafka  ││  Kafka  ││  Kafka   ││    Kafka     │
 │         ││          ││         ││         ││          ││  WebSocket   │
 └─────────┘└──────────┘└─────────┘└─────────┘└──────────┘└──────────────┘
```

The gateway proxies all `/api/v1/*` REST traffic to the right service, and separately
relays raw WebSocket upgrades on `/ws` straight through to `notification-service`
(the REST proxy library can't forward upgrades). Live tracking gets its own, larger
rate-limit budget, since a map polls and a driver pushes.

The edges between services are the part worth knowing:

```
order      ──HTTP──►  restaurant    price and ownership checks at checkout
tracking   ──HTTP──►  order         "may this caller see this order?" — forwarding
                                     the caller's own token, so tracking never
                                     re-implements that authorization
tracking   ──HTTP──►  restaurant    where the delivery route starts

order      ──Kafka─►  payment       order.placed / delivered / cancelled
payment    ──Kafka─►  order         payment.succeeded / failed / expired / refunded
order      ──Kafka─►  restaurant    review.submitted → running rating average
order      ──Kafka─►  tracking      order.delivered / cancelled → stop tracking
tracking   ──Kafka─►  notification  delivery.location → relayed to the customer
*          ──Kafka─►  notification  notification.send → stored + pushed over /ws
```

## Services

| Service | Port | DB | Purpose |
|---|---|---|---|
| frontend | 5173 (dev) / 8081 (docker) | — | React app: customer browse/cart/checkout, live delivery map, restaurant owner dashboard, driver deliveries |
| api-gateway | 3000 | — | Single entry point, rate limiting, routing, WebSocket relay |
| user-service | 3001 | PostgreSQL + Redis | Auth, profiles, addresses |
| restaurant-service | 3002 | MongoDB + Redis | Restaurants, menus, search |
| order-service | 3003 | PostgreSQL + Kafka | Checkout, order lifecycle, status transitions |
| notification-service | 3004 | Redis + Kafka | Live order updates via WebSocket + notification history |
| payment-service | 3005 | PostgreSQL + Kafka | Card/UPI payments, refunds, payment expiry, cash-on-delivery capture |
| tracking-service | 3006 | Redis + Kafka | Live delivery tracking: driver positions, route, ETA |

## Infrastructure

| Tool | Port | Purpose |
|---|---|---|
| PostgreSQL | 5432 (host port: `POSTGRES_HOST_PORT`) | Relational data (users, orders, payments) |
| MongoDB | 27017 | Flexible schema (restaurants, menus) |
| Redis | 6379 | Caching, sessions, notifications |
| Kafka | 9092 | Event streaming between services (KRaft mode, no Zookeeper) |
| Kafka UI | 8080 | Monitor Kafka topics |
| Mailpit | 8025 | Catches outgoing email in development (password reset links) |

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
This brings up all infrastructure (Postgres, MongoDB, Redis, Kafka, Kafka UI, Mailpit) and all 7 services + the frontend. Visit http://localhost:8081.

Kafka runs in KRaft mode, so there is no Zookeeper and no stale broker registration to clear after a hard shutdown. Services that start before the broker is ready keep retrying (with backoff, logged) rather than giving up, so a cold start of Docker Desktop settles on its own; until then, a service's `/health` reports Kafka as not connected.

### 4. Or run services locally with hot reload
```bash
docker compose up -d postgres mongodb redis kafka mailpit
npm run dev:services      # api-gateway, user, restaurant, order, notification, payment, tracking
npm run dev --workspace=frontend   # Vite dev server at http://localhost:5173
```

### Roles
Sign up picks a role: **Customer** (browse/order), **Restaurant Owner** (manage restaurants/menus, fulfill orders), or **Driver** (pick up/deliver ready orders). A user's role determines what the frontend shows and what the backend authorizes them to do. Drivers must give a mobile number, because the customer is shown it during delivery.

### Forgotten passwords
"Forgot password?" on the login page emails a reset link. In Docker the email goes to **Mailpit** — open http://localhost:8025 to read it. For real delivery, set `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASSWORD`/`MAIL_FROM` in `.env`, and `APP_BASE_URL` to the public frontend URL the link should point at. With `SMTP_HOST` blank, a host-run user-service prints the link to its console instead (never in production).

- The answer is identical whether or not the email has an account, and the email is sent without waiting on SMTP, so the endpoint cannot be used to find out who is registered. One email per address per minute.
- The token is 256 random bits, lives in the URL **fragment** (never sent to any server, so never in access logs), and only its SHA-256 is stored.
- A link works once, for 30 minutes; requesting another replaces it. Using it revokes the account's refresh token, so other sessions end when their current access token expires.
- Known limit: access tokens are stateless JWTs (`JWT_EXPIRES_IN`, 7 days by default), so one already issued keeps working until it expires. Shortening that lifetime is the lever if this matters.

### Database migrations
Postgres runs `infra/postgres/init.sql` only on an **empty** volume, so it now does nothing but create the three databases. Tables belong to each service, in `services/<name>/src/migrations/`, and every Postgres-backed service (user, order, payment) applies whatever its database has not seen yet **at every boot**, recorded in a `schema_migrations` table and serialised with an advisory lock. A schema change therefore reaches databases that already hold data — no more hand-run `ALTER TABLE`.

To change a schema, add a file and append it to that service's `migrations/index.ts`:

```ts
// services/order-service/src/migrations/002_order_eta.ts
export const orderEta: Migration = {
  id: '002_order_eta',
  sql: `ALTER TABLE orders ADD COLUMN estimated_delivery_at TIMESTAMPTZ;`,
};
```

Never edit or reorder a migration that has shipped — databases that ran it will not run it again. Each runs in its own transaction with its record, so a failure leaves nothing half-applied and stops the service from starting (the log names the migration). MongoDB (restaurant-service) has no equivalent step: collections are schemaless, and the Mongoose models are the schema.

## Kafka Topics (Event Flow)

```
order.placed → restaurant confirms → order.confirmed
            → kitchen starts     → order.preparing
            → food ready         → order.ready
            → driver picks up    → order.picked_up
            → delivered          → order.delivered
```

Each status-change topic also publishes to `notification.send` → consumed by notification-service → pushed live over WebSocket to the customer, and stored in Redis for notification history.

While an order is picked up, tracking-service publishes `delivery.location` on every
position report. notification-service relays it over the same socket but, unlike a
notification, never stores it — only the current position means anything, and one
every few seconds would bury the customer's real notifications.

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

## Live delivery tracking

Once a driver picks an order up, the customer's order page shows a map with the
restaurant, their address, and the courier moving between them, with a distance
and an ETA. It updates over the existing WebSocket and falls back to polling.

**No API key is needed.** The map renders OpenStreetMap raster tiles, and routes
are computed in-house. To use a commercial provider instead, set
`VITE_MAP_TILE_URL` and `VITE_MAP_ATTRIBUTION` (see `.env.example`); anything set
there is baked into the frontend bundle, so only use a key that is safe to
publish and restrict it by HTTP referrer.

### Who can see a courier

tracking-service does not decide this itself. Every request re-reads the order
from order-service **as the caller**, forwarding their own bearer token, and
answers exactly who order-service answers — a 403 there is a 403 here. That rule
(the customer who placed it, the restaurant that cooked it, the assigned driver)
is already written and tested in one place, and a second copy is the copy that
drifts and leaks.

On top of that read, reporting a position requires being the **assigned** driver
**and** the order being `picked_up`. So a driver cannot write over another
driver's delivery, and cannot go on broadcasting their location after marking an
order delivered.

Positions live in Redis with a TTL, never in Postgres. A courier's location
matters while the food is in transit and not afterwards, and nobody should be
able to reconstruct where a driver went last Tuesday. The TTL is also the
cleanup; `order.delivered` and `order.cancelled` clear the keys immediately.

The driver's **name and mobile number** follow a narrower rule: only the customer
who placed the order, and only while it is `picked_up` (`GET /orders/:id/driver`).
The restaurant can see the delivery but not the number, and once the order is
delivered or cancelled the number stops being shown. order-service decides and
then fetches the contact from user-service's `/internal/users/:id/contact`,
which the gateway never routes and which requires `INTERNAL_API_TOKEN`.

Drivers share location explicitly, per delivery, from a toggle on their
deliveries page — it is never started for them, and the panel says who can see it
and for how long.

### Routes and ETAs are estimates, and say so

There are no map-provider keys here, so a route is a great-circle path and the
ETA is that distance (times a road-winding factor) over an assumed city speed:

| Setting | Default | Meaning |
|---|---|---|
| `TRACKING_AVG_SPEED_KPH` | 20 | Assumed speed through city traffic |
| `TRACKING_ROAD_FACTOR` | 1.35 | Roads are longer than the straight line |
| `TRACKING_STALE_AFTER_SECONDS` | 90 | Older than this is shown as "last seen" |
| `TRACKING_POSITION_TTL_SECONDS` | 900 | How long a position survives at all |

The route is labelled `straight-line` all the way to a note under the map, so
nobody reads a ruler as a road. To plug in real routing, replace `buildRoute` in
`services/tracking-service/src/routing/straightLineRouter.ts` with a call to
OSRM, Mapbox Directions or Google Directions — nothing else in the service talks
to a router, the same single-file seam payments use for the gateway.

### Coordinates, and what happens without them

A delivery map needs points, and street addresses are not points. There is no
geocoder here, so the person who knows where somewhere is drops a pin: on the
checkout address form, and on the owner's new-restaurant form. Both are optional.

Without a pin, tracking falls back to the **city centre** and marks the point
`approximate`, which the UI states plainly. A confidently wrong pin is worse than
an admitted vague one. If the city is not in the table either, that end of the
route is simply absent rather than guessed.

The seeder gives its restaurants coordinates scattered deterministically around
their city centre, so seeded data renders as a real map rather than every
restaurant in a city stacked on one pixel. Restaurants seeded *before* tracking
existed have none, which shows up as every route in a city starting from the same
point — backfill them once with:

```bash
node scripts/backfill-coordinates.js     # --force to also move ones that have coords
```

### Watching it work without a second phone

Live tracking is the one feature you cannot test alone. A **simulated courier**
drives a delivery along its route: on the driver's active delivery, press
"Simulate the ride".

It is not a shortcut around the real path — it writes through the same store and
publishes the same event a GPS ping does, with `source: "simulated"`, which the
customer's map states outright. It also stops at the door without marking
anything delivered; only the real driver does that, through the state machine.

Off in production (`NODE_ENV=production`), since a fabricated position is worse
than none. `TRACKING_SIMULATION_ENABLED` overrides either way.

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
`packages/shared/src/geo.ts` for location detection to find it. They live in the
shared package because delivery tracking falls back to the same centres when an
address has no pin of its own, and a second copy would drift from this one.

## Tests

```bash
npm test                   # 792 unit tests across the services and the frontend
npm run test:watch
npm run test:coverage      # enforces per-module thresholds, not a global percentage
npm run typecheck          # every workspace plus the test suites
```

Unit tests run the controllers directly with their data layer mocked, so no test
needs a database. They cover the parts where a regression is expensive: the order
state machine (every transition and role, exhaustively), server-side pricing and
the city restriction, review eligibility, address ownership scoping, who may see a
courier's position, the geography behind every map and ETA, and the secret
validation above.

What unit tests cannot catch is a service that will not boot, a wrong connection
string, or a gateway route pointing nowhere. For that there is a smoke test that
drives one real order through every service against a running stack:

```bash
npm run dev                          # or docker compose up -d
node scripts/smoke-test.js           # 92 checks, including payments, live tracking, password reset and the Kafka rating path
```

CI (`.github/workflows/ci.yml`) runs typecheck and unit tests, builds all eight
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
