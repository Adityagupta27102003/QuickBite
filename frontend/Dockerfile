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

# Vite inlines these into the built JS at build time, not read at container
# runtime, so they must be passed as build args pointing at wherever the
# gateway is actually reachable from a user's browser (localhost for local
# dev, the real public host/domain when deployed).
ARG VITE_API_BASE_URL=http://localhost:3000/api/v1
ARG VITE_WS_URL=ws://localhost:3000/ws
# Blank on purpose: the app falls back to OpenStreetMap tiles, which need no
# key. Set these to use a commercial tile provider instead.
ARG VITE_MAP_TILE_URL=
ARG VITE_MAP_ATTRIBUTION=
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_WS_URL=$VITE_WS_URL
ENV VITE_MAP_TILE_URL=$VITE_MAP_TILE_URL
ENV VITE_MAP_ATTRIBUTION=$VITE_MAP_ATTRIBUTION
RUN npm run build --workspace=frontend

FROM nginx:1.27-alpine AS runner
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
