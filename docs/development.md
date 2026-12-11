# Development guide

## Secrets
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


## Running services on the host
```bash
docker compose up -d postgres mongodb redis kafka mailpit
mvn -q install -DskipTests  # once: builds packages/shared-java into the local Maven repo
mvn -pl services/order-service spring-boot:run   # one service; repeat per service in its own terminal
npm run dev --workspace=frontend   # Vite dev server at http://localhost:5173
```


## Forgotten passwords
"Forgot password?" on the login page emails a reset link. In Docker the email goes to **Mailpit** — open http://localhost:8025 to read it. For real delivery, set `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASSWORD`/`MAIL_FROM` in `.env`, and `APP_BASE_URL` to the public frontend URL the link should point at. With `SMTP_HOST` blank, a host-run user-service prints the link to its console instead (never in production).

- The answer is identical whether or not the email has an account, and the email is sent without waiting on SMTP, so the endpoint cannot be used to find out who is registered. One email per address per minute.
- The token is 256 random bits, lives in the URL **fragment** (never sent to any server, so never in access logs), and only its SHA-256 is stored.
- A link works once, for 30 minutes; requesting another replaces it. Using it revokes the account's refresh token, so other sessions end when their current access token expires.
- Known limit: access tokens are stateless JWTs (`JWT_EXPIRES_IN`, 7 days by default), so one already issued keeps working until it expires. Shortening that lifetime is the lever if this matters.

## Database migrations
Postgres runs `infra/postgres/init.sql` only on an **empty** volume, so it now does nothing but create the three databases. Tables belong to each service, in its `migrations/Migrations.java`, and every Postgres-backed service (user, order, payment) applies whatever its database has not seen yet **at every boot**, recorded in a `schema_migrations` table and serialised with an advisory lock. A schema change therefore reaches databases that already hold data — no more hand-run `ALTER TABLE`.

To change a schema, add a migration and append it to that service's `Migrations.ALL`:

```java
// services/order-service/src/main/java/com/quickbite/order/migrations/Migrations.java
static final Migration ORDER_ETA = new Migration("002_order_eta",
    "ALTER TABLE orders ADD COLUMN estimated_delivery_at TIMESTAMPTZ;");

public static final List<Migration> ALL = List.of(INITIAL_SCHEMA, ORDER_ETA);
```

Never edit or reorder a migration that has shipped — databases that ran it will not run it again. Each runs in its own transaction with its record, so a failure leaves nothing half-applied and stops the service from starting (the log names the migration). MongoDB (restaurant-service) has no equivalent step: collections are schemaless, and the document classes in `store/Docs.java` are the schema.


## Tests

```bash
mvn test                   # JUnit 5: services and packages/shared-java
npm test                   # Vitest: frontend and the shared TypeScript package
npm run test:watch
npm run test:coverage      # enforces per-module thresholds, not a global percentage
npm run typecheck          # frontend, shared package and their test suites
```

The Java unit tests need no database. They cover the parts where a regression is
expensive: the order state machine (every transition and role), the simulated
payment gateway (Luhn, expiry, test-instrument guard), the trip and route maths
behind every map and ETA, JWT handling, pagination parsing, rate limiting, and the
secret validation above. Request handling against real datastores is covered by
the smoke test below.

What unit tests cannot catch is a service that will not boot, a wrong connection
string, or a gateway route pointing nowhere. For that there is a smoke test that
drives one real order through every service against a running stack:

```bash
npm run dev                          # or docker compose up -d
node scripts/smoke-test.js           # 92 checks, including payments, live tracking, password reset and the Kafka rating path
```

CI (`.github/workflows/ci.yml`) runs `mvn verify`, the frontend typecheck and unit tests, builds all eight
images, then stands the whole stack up and runs that smoke test — including a
check that every service agreed on the same JWT secret.


## Local development notes

- Each service has its own `.env` (gitignored) for host-based dev; `docker-compose.yml` overrides the database/broker hostnames to container service names when running in Docker (`localhost` only works when the process is on the host). Secrets are not in those files — they come from the root `.env`, which the shared `Env` class also loads when running on the host.
- Rotating `JWT_SECRET` signs everyone out, which is harmless. Rotating a **datastore** password in `.env` is not: the volumes were initialised with the old one, so the services will fail to authenticate. Either change it in the database to match first —

  ```bash
  docker exec -it quickbite-postgres psql -U quickbite -d quickbite     -c "ALTER USER quickbite WITH PASSWORD 'new-password';"
  docker exec -it quickbite-mongo mongosh -u quickbite -p old-password     --authenticationDatabase admin     --eval "db.getSiblingDB('admin').changeUserPassword('quickbite','new-password')"
  ```

  — or start from empty volumes with `docker compose down -v` (this destroys the seeded data).
- If a local antivirus or proxy does TLS interception and breaks `npm ci` or Maven downloads inside Docker builds, see `docker/ca-certs/README.md`.
