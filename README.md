# 🍔 QuickBite — Food Delivery Platform

A production-grade microservices food delivery platform built with React, TypeScript, Node.js, PostgreSQL, MongoDB, Redis, and Kafka.

## Architecture

```
                    ┌─────────────┐
                    │ API Gateway │  :3000
                    │  (Express)  │
                    └──────┬──────┘
           ┌───────────────┼────────────────┐
           ▼               ▼                ▼
    ┌─────────────┐ ┌─────────────┐ ┌─────────────┐
    │User Service │ │ Restaurant  │ │   Order     │
    │   :3001     │ │  Service    │ │  Service    │
    │ PostgreSQL  │ │   :3002     │ │   :3003     │
    │   Redis     │ │   MongoDB   │ │ PostgreSQL  │
    └─────────────┘ │   Redis     │ └──────┬──────┘
                    └─────────────┘        │ Kafka
                                    ┌──────▼──────┐
                                    │Notification │
                                    │  Service    │
                                    │   :3004     │
                                    │  WebSocket  │
                                    └─────────────┘
```

## Services

| Service | Port | DB | Purpose |
|---|---|---|---|
| api-gateway | 3000 | — | Single entry point, rate limiting, routing |
| user-service | 3001 | PostgreSQL + Redis | Auth, profiles, addresses |
| restaurant-service | 3002 | MongoDB + Redis | Restaurants, menus, search |
| order-service | 3003 | PostgreSQL + Kafka | Cart, checkout, order lifecycle |
| notification-service | 3004 | Redis + Kafka | Live updates via WebSocket |

## Infrastructure

| Tool | Port | Purpose |
|---|---|---|
| PostgreSQL | 5432 | Relational data (users, orders) |
| MongoDB | 27017 | Flexible schema (restaurants, menus) |
| Redis | 6379 | Caching, sessions, pub/sub |
| Kafka | 9092 | Event streaming between services |
| Kafka UI | 8080 | Monitor Kafka topics |

## Getting Started

### Prerequisites
- Docker & Docker Compose
- Node.js 20+

### 1. Start Infrastructure
```bash
docker-compose up postgres mongodb redis zookeeper kafka kafka-ui
```

### 2. Install dependencies
```bash
npm install
```

### 3. Run services locally
```bash
npm run dev:services
```

### 4. Or run everything in Docker
```bash
docker-compose up
```

## Kafka Topics (Event Flow)

```
order.placed → restaurant confirms → order.confirmed
            → kitchen starts     → order.preparing
            → food ready         → order.ready
            → driver picks up    → order.picked_up
            → delivered          → order.delivered
```

Each topic publishes to `notification.send` → WebSocket → user sees live status.
