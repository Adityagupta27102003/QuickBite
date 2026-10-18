# Events and service-to-service calls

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

## Order lifecycle topics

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

