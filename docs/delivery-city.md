# Delivery city

Restaurants only deliver within their own city (order-service enforces this on
every order), so customers browse one city at a time. The header's location
picker offers **Use my current location** or a list of served cities.

- The browser's position is matched to the nearest city **in the browser**, so
  precise coordinates never reach the server. Anyone more than ~50 km from every
  served city is told there is no delivery in their area rather than guessed into
  one.
- Before anyone chooses, the city defaults to the customer's saved default
  address when that city is served.
- A restaurant opened from another city (an old tab, a shared link) stays
  readable but cannot be ordered from, with a one-click switch.
- Switching city with a full cart asks first, then empties it - the cart's
  restaurant cannot deliver to the new city.

Served cities and their coordinates come from `GET /api/v1/restaurants/cities`.
A new city appears automatically once it has a restaurant; add its coordinates to
`packages/shared/src/geo.ts` (and `Geo.java` in packages/shared-java) for location detection to find it. They live in the
shared package because delivery tracking falls back to the same centres when an
address has no pin of its own, and the two copies (TypeScript for the browser, Java for the services) must be kept identical.

