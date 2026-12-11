#!/usr/bin/env bash
# Builds and starts QuickBite in production mode on the machine it runs on:
#
#   scripts/deploy/deploy.sh
#
# Run it from anywhere inside the repo on the server. It is safe to run again to
# redeploy (e.g. after `git pull`): compose rebuilds what changed and recreates
# only those containers, and the data volumes are kept.
#
# It checks everything that would otherwise fail halfway through - Docker,
# Compose version, .env, DOMAIN, secrets - before touching a container, then
# waits until https://$DOMAIN/health answers. See docs/deployment.md.
set -euo pipefail

cd "$(dirname "$0")/../.."

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)
MIN_COMPOSE=2.24.4   # first version with the !reset / !override tags prod uses

fail() { echo "deploy: $*" >&2; exit 1; }
warn() { echo "deploy: warning: $*" >&2; }

# Value of KEY in .env, without surrounding quotes; empty if unset.
env_value() {
  local line
  line=$(grep -E "^$1=" .env | tail -n 1 || true)
  line=${line#*=}
  line=${line%\"}; line=${line#\"}
  line=${line%\'}; line=${line#\'}
  printf '%s' "$line"
}

# ─── Preflight ────────────────────────────────────────────────────
command -v docker >/dev/null || fail "docker is not installed"
docker info >/dev/null 2>&1 || fail "cannot reach the Docker daemon (is it running, and is this user in the docker group?)"

compose_version=$(docker compose version --short 2>/dev/null || true)
[ -n "$compose_version" ] || fail "the Docker Compose plugin is not installed (need 'docker compose', not 'docker-compose')"
compose_version=${compose_version#v}
if [ "$(printf '%s\n%s\n' "$MIN_COMPOSE" "$compose_version" | sort -V | head -n 1)" != "$MIN_COMPOSE" ]; then
  fail "Docker Compose $compose_version is too old; need $MIN_COMPOSE or newer"
fi

[ -f .env ] || fail ".env not found. Run: cp .env.example .env && node scripts/generate-secrets.js"

DOMAIN=$(env_value DOMAIN)
[ -n "$DOMAIN" ] || fail "DOMAIN is not set in .env (the public hostname, e.g. quickbite.duckdns.org)"
case "$DOMAIN" in
  *://*|*/*) fail "DOMAIN must be a bare hostname like quickbite.example.com, not '$DOMAIN'" ;;
  localhost|127.*) fail "DOMAIN must be a public hostname; Let's Encrypt cannot issue a certificate for '$DOMAIN'" ;;
esac

for key in POSTGRES_PASSWORD MONGO_PASSWORD REDIS_PASSWORD JWT_SECRET JWT_REFRESH_SECRET INTERNAL_API_TOKEN; do
  [ -n "$(env_value "$key")" ] || fail "$key is empty in .env. Run: node scripts/generate-secrets.js"
done

# Not fatal - a demo deployment may want both - but worth a second look.
[ "$(env_value TRACKING_SIMULATION_ENABLED)" = "false" ] ||
  warn "TRACKING_SIMULATION_ENABLED is not false: drivers can fake a ride with simulated positions"
[ -n "$(env_value SMTP_HOST)" ] ||
  warn "SMTP_HOST is blank: password-reset emails go to Mailpit on this server, not to users"

# ─── Build and start ──────────────────────────────────────────────
echo "deploy: building and starting QuickBite for https://$DOMAIN"
"${COMPOSE[@]}" up -d --build --remove-orphans

# ─── Verify ───────────────────────────────────────────────────────
# The first start includes Caddy obtaining a certificate, which takes a little
# longer, and the services wait for Kafka - so allow a few minutes.
echo "deploy: waiting for https://$DOMAIN/health"
for _ in $(seq 1 60); do
  if curl -fsS --max-time 5 "https://$DOMAIN/health" >/dev/null 2>&1; then
    echo "deploy: QuickBite is live at https://$DOMAIN"
    "${COMPOSE[@]}" ps --format 'table {{.Name}}\t{{.Status}}'
    exit 0
  fi
  sleep 5
done

"${COMPOSE[@]}" ps --format 'table {{.Name}}\t{{.Status}}' >&2
fail "https://$DOMAIN/health did not answer within 5 minutes.
  - Does $DOMAIN resolve to this server's public IP?  (dig +short $DOMAIN)
  - Are ports 80 and 443 open in the firewall / cloud security group?
  - Caddy's log:    ${COMPOSE[*]} logs caddy
  - Gateway's log:  ${COMPOSE[*]} logs api-gateway"
