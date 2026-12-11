# Deploying QuickBite

Production runs the same containers as local development, on one Linux server,
with [Caddy](https://caddyserver.com) in front for automatic HTTPS.
`docker-compose.prod.yml` layers the production differences on top of
`docker-compose.yml`, and `scripts/deploy/deploy.sh` checks the setup and starts it.

```
internet ──443──▶ Caddy ──┬── /api/* /ws /uploads/* /health ──▶ api-gateway ──▶ services
                          └── everything else ────────────────▶ frontend (nginx)
```

Only Caddy listens publicly. Postgres, MongoDB, Redis, Kafka and the services
publish no ports and are reachable only on the compose network.

## What you need

- A Linux server with **4 GB RAM or more** (Kafka, three datastores and eight
  Node/nginx containers; 2 GB will swap). 2 vCPUs and 20 GB of disk is comfortable.
- **Docker Engine** with the **Compose plugin 2.24.4 or newer** (`docker compose version`).
- A **hostname** whose DNS `A` record points at the server's public IP. A free
  [DuckDNS](https://www.duckdns.org) subdomain works.
- **Ports 80 and 443 open** to the internet, both in the server firewall and in
  the cloud provider's security group. Caddy needs port 80 to obtain the certificate.

## First deployment

```bash
git clone https://github.com/Adityagupta27102003/QuickBite.git
cd QuickBite
cp .env.example .env
node scripts/generate-secrets.js     # fresh secrets for this server; never reuse your local ones
```

Then edit `.env`:

| Setting | Production value |
|---|---|
| `DOMAIN` | Your hostname, e.g. `quickbite.duckdns.org` (no `https://`) |
| `TRACKING_SIMULATION_ENABLED` | `false`, unless this is a public demo that should keep the **Simulate the ride** button |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Your mail provider's SMTP settings, so password-reset emails reach users |

`APP_BASE_URL` and the frontend's API and WebSocket URLs are derived from
`DOMAIN` by the production compose file, so you don't set them.

Deploy:

```bash
scripts/deploy/deploy.sh
```

It refuses to start if Docker, the Compose version, `DOMAIN` or any secret is
missing. Otherwise it builds every image, starts the stack, and waits until
`https://$DOMAIN/health` answers. The first run takes several minutes to build.

Optionally load the demo restaurants. The seed script normally calls the
services directly, which production doesn't expose, so point both of its URLs
at the gateway through your domain (run it on the server, or from your own machine):

```bash
export DOMAIN=quickbite.duckdns.org   # your hostname
USER_SERVICE_URL=https://$DOMAIN RESTAURANT_SERVICE_URL=https://$DOMAIN npm run seed
```

## Redeploying

```bash
git pull
scripts/deploy/deploy.sh
```

Compose rebuilds the images whose code changed and recreates only those
containers. Data volumes are kept, and database migrations run automatically
when each service starts.

## Operating it

```bash
alias qb='docker compose -f docker-compose.yml -f docker-compose.prod.yml'

qb ps                       # what is running
qb logs -f api-gateway      # follow one service's log
qb restart order-service    # restart one service
qb --profile debug up -d kafka-ui   # Kafka UI, off by default; reach it via an SSH tunnel
```

Mailpit's inbox listens on the server's loopback only:
`ssh -L 8025:localhost:8025 <server>`, then open http://localhost:8025.

**Back up the volumes.** Everything users create lives in Docker volumes:
Postgres (accounts, orders, payments), MongoDB (restaurants and menus) and the
uploaded images. Losing the server without a backup loses all of it. At a minimum:

```bash
qb exec -T postgres pg_dumpall -U quickbite | gzip > pg-$(date +%F).sql.gz
qb exec -T mongodb sh -c 'mongodump --archive -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD"' > mongo-$(date +%F).archive
```

Copy the dumps off the server. Keep the `caddy_data` volume too: losing it means
re-issuing certificates, and Let's Encrypt rate-limits that.

## When the deploy script times out

- `dig +short $DOMAIN` must print this server's public IP.
- Ports 80 and 443 must be open. A cloud security group is the usual culprit.
- `qb logs caddy` shows certificate errors. After repeated failures Let's
  Encrypt rate-limits the hostname for a while.
- `qb logs api-gateway` and `qb ps` show a service that failed to boot, often a
  secret that was left empty or at an example value.
