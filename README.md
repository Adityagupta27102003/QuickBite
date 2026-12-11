# 🍔 QuickBite

[![CI](https://github.com/Adityagupta27102003/QuickBite/actions/workflows/ci.yml/badge.svg)](https://github.com/Adityagupta27102003/QuickBite/actions/workflows/ci.yml)

A food delivery platform built as **7 Java / Spring Boot microservices** and a **React** frontend, talking over **REST, Kafka and WebSockets**. Customers order, restaurants cook, drivers deliver, and the customer watches the courier move on a live map.

It covers what a real delivery app has to get right: an order state machine shared across three roles, payments that can't double-charge, event-driven services that survive restarts, and live location data that is visible only to the people who should see it.

**Stack:** Java 21 · Spring Boot 3 · Spring Cloud Gateway · React 18 · TypeScript · PostgreSQL · MongoDB · Redis · Kafka (KRaft) · WebSockets · Docker Compose · JUnit 5 · Vitest · GitHub Actions

![Live delivery tracking](docs/screenshots/tracking.png)

---

## Features

| Customer | Restaurant owner | Driver |
|---|---|---|
| Browse restaurants in their city, search and filter by cuisine | Create restaurants and menus, upload photos | See orders ready for pickup in a queue |
| Cart and checkout with card, UPI or cash on delivery | Accept and advance orders through the kitchen | Claim an order (two drivers can never claim the same one) |
| Order timeline with live push updates | Ratings built from verified reviews | Share live GPS, or simulate the ride for a demo |
| Live map with courier position, distance and ETA | | Handle several deliveries at once |
| Driver's name and number while the order is on its way | | |
| Reviews, saved addresses, password reset by email | | |

## Screenshots

| | |
|---|---|
| ![Browse restaurants](docs/screenshots/browse.png) **Browse**: restaurants in the customer's city | ![Restaurant menu](docs/screenshots/restaurant.png) **Menu**: add dishes to the cart |
| ![Restaurant owner orders](docs/screenshots/owner-orders.png) **Owner**: incoming orders move through the kitchen | ![Owner menu](docs/screenshots/owner-menu.png) **Owner**: manage the menu and photos |
| ![Driver queue](docs/screenshots/driver-available.png) **Driver**: orders ready for pickup | ![Driver active delivery](docs/screenshots/driver-active.png) **Driver**: active delivery, live location sharing |

## Architecture

```mermaid
flowchart TB
    FE["React frontend<br/>(Vite, React Query, Zustand, Leaflet)"]
    GW["API Gateway<br/>routing · rate limits · WebSocket relay"]

    FE -- "REST /api/v1" --> GW
    FE <-. "WebSocket /ws" .-> GW

    subgraph services [Services]
        US["user-service<br/>auth, profiles, addresses"]
        RS["restaurant-service<br/>restaurants, menus, ratings"]
        OS["order-service<br/>checkout, order state machine"]
        PS["payment-service<br/>charges, refunds, expiry"]
        TS["tracking-service<br/>courier position, route, ETA"]
        NS["notification-service<br/>live push + history"]
    end

    GW --> US & RS & OS & PS & TS
    GW <-.-> NS

    US --- PG[(PostgreSQL)]
    OS --- PG
    PS --- PG
    RS --- MG[(MongoDB)]
    US & RS & TS & NS --- RD[(Redis)]

    OS & PS & RS & TS & NS <==> KF{{Kafka}}
```

- **Every service owns its data.** Users, orders and payments are relational, so they live in Postgres, one database per service. Menus vary in shape, so they live in MongoDB. Live positions and notifications are short-lived, so they live in Redis.
- **Services react to events instead of calling each other.** Placing an order publishes `order.placed`. Payment opens a charge, notifications push an update, and nobody waits on anyone. Synchronous HTTP is used only where an answer is needed right now, such as the server-side price check at checkout.
- **The gateway is the only public entry point.** It proxies REST to each service and relays WebSocket upgrades to notification-service.

The full list of topics and calls between services is in [docs/events.md](docs/events.md).

## Engineering decisions worth discussing

**Two drivers can't claim the same order.** Pickup is one conditional `UPDATE orders SET status = 'picked_up', driver_id = $me WHERE id = $id AND status = 'ready'`. Whichever request the database applies first wins, and the second sees zero rows changed and gets a 409. No locks are held across requests.

**Payments can't double-charge.** Paying claims the payment row with a conditional update first, so a double-click or a second tab gets a 409 rather than a second charge. Every Kafka consumer is an idempotent conditional update, so a redelivered message changes nothing. Cancelling a paid order refunds it, even when the cancel lands while the charge is still in flight. See [docs/payments.md](docs/payments.md).

**Authorization is delegated, not copied.** tracking-service never decides who may see a courier. It asks order-service, passing along the caller's own token, and answers whatever order-service answers. That rule is written and tested in one place, because a second copy is the one that drifts and leaks.

**Location data is treated as sensitive.** Courier positions live in Redis with a TTL and are never written to Postgres. Once the delivery is over, nobody can reconstruct where a driver went. A driver's phone number is shown only to the customer, only while the order is on its way. It comes from an internal endpoint the gateway never routes, guarded by a service-to-service token. See [docs/live-tracking.md](docs/live-tracking.md).

**The server sets the prices.** Checkout re-reads every item's price and availability from restaurant-service, and refuses an order to a city the restaurant doesn't deliver to. A tampered request can't change what the customer pays.

**A real production bug: rate limiting starved the app.** The gateway's rate limit originally covered image requests too. Once demo data meant one page load needed dozens of images, the budget ran out, and every request returned 429. That looked like "images missing" and "order stuck on Pending", even though the backend data was correct. The fix scoped the limiter to the API only, with a separate budget for map polling.

**Restarts heal themselves.** Kafka runs in KRaft mode (no Zookeeper) with a persistent volume, and Spring Kafka keeps reconnecting until the broker is back. A service only reports healthy once its consumer has actually been assigned partitions, so nothing is routed to it while it would still miss events. Schema migrations run at boot under a Postgres advisory lock, so two copies of a service can't apply one twice.

**Secrets fail closed.** Every service refuses to boot on a missing, short or example secret, and logs a fingerprint of the shared JWT secret, so a mismatch between services shows up in the logs instead of as mysterious 401s.

## How the services are built

| Concern | How |
|---|---|
| HTTP APIs | Spring Boot 3.3 on Java 21, Spring MVC (`@RestController`), Bean Validation |
| Gateway | Spring Cloud Gateway (reactive): routes, CORS, rate limits with `RateLimit-*` headers, WebSocket relay |
| Auth | Spring Security with a stateless JWT filter (jjwt); role rules per route; a service-to-service token for internal endpoints |
| Postgres | `JdbcTemplate` with hand-written SQL and conditional updates for every race; HikariCP; migrations applied at boot under an advisory lock |
| MongoDB | Spring Data MongoDB, with the native driver for queries; a rating is folded in by one atomic pipeline update, so concurrent reviews never lose one |
| Redis | Spring Data Redis: cache, live positions with a TTL, notification history |
| Kafka | Spring Kafka: JSON events, idempotent consumers, health tied to partition assignment |
| WebSockets | Spring WebSocket, authenticated with the same JWT; closes with `4001` on a bad token |
| Hardening | helmet-equivalent security headers on every response, JSON body caps (100kb, 10kb for payments, 4kb for GPS pings), secrets that fail closed |
| Shared code | `packages/shared-java`: JWT, secrets, migrations, geo maths, Kafka wiring, the `{ success, data, error }` envelope and validation messages |

Every service is a multi-stage Docker build (Maven on Temurin 21, then a JRE-only Alpine image running as a non-root user).

**Ported from Node.js without changing the API.** QuickBite started as Express/TypeScript services. The Java rewrite was checked against the original by replaying the same scripted requests at both versions and diffing every status code and response body, about 290 requests across the six services, until they matched. That includes validation messages, number formatting (prices serialize exactly as JavaScript printed them) and floating-point route geometry. The React frontend did not change.

## Getting started

Needs **Docker** and **Node.js 20+** (for the frontend tooling and helper scripts). The Java services build inside Docker, so a local **JDK 21 + Maven 3.9** is only needed to run the Java tests or a service outside Docker.

```bash
git clone https://github.com/Adityagupta27102003/QuickBite.git
cd QuickBite
npm install
cp .env.example .env
npm run secrets          # generates JWT secrets and database passwords into .env
npm run dev              # builds and starts all 14 containers
npm run seed             # optional: ~27 demo restaurants across 5 cities, with photos
```

Then open **http://localhost:8081** and sign up as a customer, restaurant owner or driver.

| URL | What |
|---|---|
| http://localhost:8081 | The app |
| http://localhost:3000/health | API gateway |
| http://localhost:8080 | Kafka UI: watch events flow between services |
| http://localhost:8025 | Mailpit: catches password-reset emails |

**Trying live tracking alone:** place an order as a customer, advance it as the restaurant owner, pick it up as a driver, then press **Simulate the ride**. A simulated courier drives the route through the same pipeline a real GPS ping uses, and the map labels it as simulated.

**Test payment details:** card `4111 1111 1111 1111` succeeds and `4000 0000 0000 0002` is declined. UPI `success@quickbite` succeeds. Checkout has one-click fill for these.

## Testing

```bash
mvn test                    # JUnit tests for the services and packages/shared-java
npm test                    # Vitest: frontend and the shared TypeScript package
npm run typecheck           # frontend, shared package and their test suites
node scripts/smoke-test.js  # 92 end-to-end checks against the running stack
```

The JUnit tests cover the logic that is expensive to get wrong without needing a database: every order state transition for every role, the payment gateway's test-card guard, Luhn and expiry checks, route and ETA maths, JWT handling, secret validation, request hardening and rate limiting. The smoke test covers the rest end to end: it registers users, pushes real orders through every service, through Kafka and back, takes payments and refunds, and checks who may see a courier.

**CI** runs on every push: `mvn verify` for the services, typecheck and frontend unit tests with coverage thresholds, a build of all 8 Docker images, then the whole stack is started and the smoke test runs against it.

## Project structure

```
services/
  api-gateway/            Spring Cloud Gateway: routing, rate limits, WebSocket relay
  user-service/           Auth (JWT + refresh), profiles, addresses, password reset
  restaurant-service/     Restaurants, menus, image uploads, ratings
  order-service/          Checkout, order state machine, driver assignment, reviews
  payment-service/        Payments, refunds, expiry sweeper (simulated gateway)
  tracking-service/       Live positions, routes, ETAs, simulated courier
  notification-service/   Kafka consumer -> Redis history + WebSocket push
packages/shared-java/     Service library: JWT, secrets, migrations, geo, Kafka, error envelope
packages/shared/          TypeScript types and geo helpers used by the frontend
frontend/                 React + TypeScript + Tailwind
scripts/                  Secrets, demo data, smoke test
pom.xml                   Maven reactor for shared-java and every service
docker-compose.yml        Local stack; docker-compose.prod.yml adds HTTPS via Caddy
```

## Further reading

- [docs/events.md](docs/events.md): Kafka topics and calls between services
- [docs/payments.md](docs/payments.md): payment flow, test instruments and guarantees
- [docs/live-tracking.md](docs/live-tracking.md): tracking, privacy rules and ETAs
- [docs/delivery-city.md](docs/delivery-city.md): how browsing is scoped to a city
- [docs/development.md](docs/development.md): secrets, migrations, hot reload, test details
- [docs/deployment.md](docs/deployment.md): running it on a server with HTTPS, redeploys and backups

## Known limitations

- Payments use a simulated gateway that behaves like a provider's test mode. A real provider plugs into one file, `services/payment-service/src/main/java/com/quickbite/payment/gateway/SimulatedGateway.java`.
- Routes and ETAs are straight-line estimates, labelled as such. Real routing (OSRM, Mapbox) plugs into `Router.java` in tracking-service.
- Access tokens are stateless JWTs, so one already issued stays valid until it expires, even after a password reset.
- Request handlers that talk to Postgres and MongoDB are covered by the end-to-end smoke test rather than by per-service integration tests (e.g. Testcontainers).
