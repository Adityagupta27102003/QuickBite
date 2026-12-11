# Payments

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
`services/payment-service/src/main/java/com/quickbite/payment/gateway/SimulatedGateway.java`; nothing else talks
to the gateway.

