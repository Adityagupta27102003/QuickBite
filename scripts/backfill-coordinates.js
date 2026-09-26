// Gives every already-seeded restaurant a coordinate, via the real owner API.
//
// Restaurants seeded before delivery tracking existed have no lat/lng, so the
// map falls back to the city centre and every courier route in a city starts
// from the same point. `npm run seed` sets coordinates now; this backfills the
// data that is already in the database.
//
// Usage: node scripts/backfill-coordinates.js
// Re-runnable: the scatter is deterministic, so a restaurant keeps its spot.
// Restaurants that already have coordinates are left alone unless --force.

const USER_SERVICE_URL = process.env.USER_SERVICE_URL || 'http://localhost:3001';
const RESTAURANT_SERVICE_URL = process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002';
const PASSWORD = 'password123';
const OWNER_COUNT = 30; // seed script creates seedowner1..27; extra is harmless
const FORCE = process.argv.includes('--force');

// Mirrors packages/shared/src/geo.ts. Duplicated rather than imported because
// this script runs on the host as plain CommonJS, with no build step.
const CITY_CENTRES = {
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  delhi: { lat: 28.6139, lng: 77.209 },
  goa: { lat: 15.2993, lng: 74.124 },
  gurgaon: { lat: 28.4595, lng: 77.0266 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  indore: { lat: 22.7196, lng: 75.8577 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  kochi: { lat: 9.9312, lng: 76.2673 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  lucknow: { lat: 26.8467, lng: 80.9462 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  noida: { lat: 28.5355, lng: 77.391 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

/**
 * A stable point a few km from the city centre. The angle comes from the
 * restaurant's own id, so the same restaurant lands in the same place on every
 * run and two restaurants in one city do not stack on the same pixel.
 */
function scatterFor(city, id) {
  const centre = CITY_CENTRES[String(city || '').trim().toLowerCase()];
  if (!centre) return null;

  let hash = 0;
  for (const ch of String(id)) hash = (hash * 31 + ch.charCodeAt(0)) % 100000;

  const angle = ((hash % 360) * Math.PI) / 180;
  const radius = 0.012 + (hash % 4) * 0.011; // ~1.3 to ~5 km
  return {
    lat: Number((centre.lat + radius * Math.cos(angle)).toFixed(6)),
    lng: Number((centre.lng + radius * Math.sin(angle)).toFixed(6)),
  };
}

async function api(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(`${options.method || 'GET'} ${path} -> ${res.status}: ${body.error || res.statusText}`);
  }
  return body.data;
}

async function loginOwner(email) {
  try {
    const data = await api(USER_SERVICE_URL, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    return data.accessToken;
  } catch {
    return null;
  }
}

async function main() {
  const emails = [
    ...Array.from({ length: OWNER_COUNT }, (_, i) => `seedowner${i + 1}@quickbite.local`),
    'owner@test.com',
  ];

  let updated = 0;
  let skipped = 0;
  let unknownCity = 0;

  for (const email of emails) {
    const token = await loginOwner(email);
    if (!token) continue;
    const authHeader = { Authorization: `Bearer ${token}` };

    const mine = await api(RESTAURANT_SERVICE_URL, '/api/v1/restaurants/mine', { headers: authHeader });
    for (const restaurant of mine) {
      const { lat, lng } = restaurant.address || {};
      if (!FORCE && lat != null && lng != null) {
        skipped++;
        continue;
      }

      const point = scatterFor(restaurant.address?.city, restaurant._id);
      if (!point) {
        console.log(`  ? ${restaurant.name} - no centre known for "${restaurant.address?.city}"`);
        unknownCity++;
        continue;
      }

      // PATCH replaces the address object, so the existing fields are carried
      // over rather than dropped.
      await api(RESTAURANT_SERVICE_URL, `/api/v1/restaurants/${restaurant._id}`, {
        method: 'PATCH',
        headers: authHeader,
        body: JSON.stringify({ address: { ...restaurant.address, ...point } }),
      });
      console.log(`  + ${restaurant.name} (${restaurant.address.city}) -> ${point.lat}, ${point.lng}`);
      updated++;
    }
  }

  console.log(
    `\nDone - ${updated} updated, ${skipped} already had coordinates, ${unknownCity} in an unmapped city.`
  );
  if (unknownCity > 0) {
    console.log('Add unmapped cities to packages/shared/src/geo.ts and re-run.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
