# Live delivery tracking

Once a driver picks an order up, the customer's order page shows a map with the
restaurant, their address, and the courier moving between them, with a distance
and an ETA. It updates over the existing WebSocket and falls back to polling.

**No API key is needed.** The map renders OpenStreetMap raster tiles, and routes
are computed in-house. To use a commercial provider instead, set
`VITE_MAP_TILE_URL` and `VITE_MAP_ATTRIBUTION` (see `.env.example`); anything set
there is baked into the frontend bundle, so only use a key that is safe to
publish and restrict it by HTTP referrer.

## Who can see a courier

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

## Routes and ETAs are estimates, and say so

There are no map-provider keys here, so a route is a great-circle path and the
ETA is that distance (times a road-winding factor) over an assumed city speed:

| Setting | Default | Meaning |
|---|---|---|
| `TRACKING_AVG_SPEED_KPH` | 20 | Assumed speed through city traffic |
| `TRACKING_ROAD_FACTOR` | 1.35 | Roads are longer than the straight line |
| `TRACKING_STALE_AFTER_SECONDS` | 90 | Older than this is shown as "last seen" |
| `TRACKING_POSITION_TTL_SECONDS` | 900 | How long a position survives at all |

The route is labelled `straight-line` all the way to a note under the map, so
nobody reads a ruler as a road. To plug in real routing, replace
`Router.buildRoute` in `services/tracking-service/src/main/java/com/quickbite/tracking/trip/Router.java` with a call to
OSRM, Mapbox Directions or Google Directions — nothing else in the service talks
to a router, the same single-file seam payments use for the gateway.

## Coordinates, and what happens without them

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

## Watching it work without a second phone

Live tracking is the one feature you cannot test alone. A **simulated courier**
drives a delivery along its route: on the driver's active delivery, press
"Simulate the ride".

It is not a shortcut around the real path — it writes through the same store and
publishes the same event a GPS ping does, with `source: "simulated"`, which the
customer's map states outright. It also stops at the door without marking
anything delivered; only the real driver does that, through the state machine.

Off in production (`NODE_ENV=production`), since a fabricated position is worse
than none. `TRACKING_SIMULATION_ENABLED` overrides either way.

