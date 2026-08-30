FROM node:20-alpine AS builder
WORKDIR /app
COPY . .
# Trust any locally-provided CA certs (see docker/ca-certs/README.md) before hitting the network.
# Node/npm don't read the system trust store, so they need NODE_EXTRA_CA_CERTS explicitly.
RUN for f in docker/ca-certs/*.pem; do [ -f "$f" ] && cat "$f" >> /etc/ssl/certs/ca-certificates.crt; done; \
    cat docker/ca-certs/*.pem > /tmp/extra-ca.pem 2>/dev/null || true
ENV NODE_EXTRA_CA_CERTS=/tmp/extra-ca.pem
RUN npm ci
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=services/notification-service

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY . .
RUN for f in docker/ca-certs/*.pem; do [ -f "$f" ] && cat "$f" >> /etc/ssl/certs/ca-certificates.crt; done; \
    cat docker/ca-certs/*.pem > /tmp/extra-ca.pem 2>/dev/null || true
ENV NODE_EXTRA_CA_CERTS=/tmp/extra-ca.pem
RUN npm ci --omit=dev
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/notification-service/dist ./services/notification-service/dist
EXPOSE 3004
CMD ["node", "services/notification-service/dist/index.js"]
