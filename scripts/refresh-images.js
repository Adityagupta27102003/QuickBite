// Replaces restaurant cover photos and menu-item photos with real food
// photography (TheMealDB) for every seeded restaurant, via the real upload API.
//
// Usage: node scripts/refresh-images.js
// Re-runnable: picks are deterministic, so the same restaurant keeps the same photo.

const { poolForCuisine, poolForDish, downloadImage, pickFrom } = require('./lib/food-images');

const USER_SERVICE_URL = process.env.USER_SERVICE_URL || 'http://localhost:3001';
const RESTAURANT_SERVICE_URL = process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002';
const PASSWORD = 'password123';
const OWNER_COUNT = 30; // seed script creates seedowner1..27; extra is harmless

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

async function uploadImage(path, token, buffer, filename) {
  const formData = new FormData();
  const type = filename.endsWith('.png') ? 'image/png' : 'image/jpeg';
  formData.append('image', new Blob([buffer], { type }), filename);
  const res = await fetch(`${RESTAURANT_SERVICE_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(`upload ${path} -> ${res.status}: ${body.error || res.statusText}`);
  }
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
  // Owners created by seed-demo-data.js, plus the original manual test owner.
  const emails = [
    ...Array.from({ length: OWNER_COUNT }, (_, i) => `seedowner${i + 1}@quickbite.local`),
    'owner@test.com',
  ];

  let restaurants = 0;
  let items = 0;
  let skipped = 0;

  for (const email of emails) {
    const token = await loginOwner(email);
    if (!token) continue;
    const authHeader = { Authorization: `Bearer ${token}` };

    let owned = [];
    try {
      owned = await api(RESTAURANT_SERVICE_URL, '/api/v1/restaurants/mine', { headers: authHeader });
    } catch {
      continue;
    }

    for (const restaurant of owned) {
      const cuisine = restaurant.cuisine[0] || 'Fast Food';

      // ── Cover photo ──
      try {
        const pool = await poolForCuisine(cuisine);
        const choice = pickFrom(pool, restaurant._id);
        if (choice) {
          const buffer = await downloadImage(choice.thumb);
          await uploadImage(`/api/v1/restaurants/${restaurant._id}/image`, token, buffer, 'cover.jpg');
          restaurants += 1;
          console.log(`✓ ${restaurant.name} (${cuisine}) <- ${choice.name}`);
        } else {
          skipped += 1;
          console.log(`- ${restaurant.name}: no photo found for ${cuisine}`);
        }
      } catch (err) {
        skipped += 1;
        console.log(`! ${restaurant.name} cover failed: ${err.message}`);
      }

      // ── Menu item photos ──
      let menu = [];
      try {
        menu = await api(RESTAURANT_SERVICE_URL, `/api/v1/menus/${restaurant._id}`);
      } catch {
        menu = [];
      }

      for (const item of menu) {
        try {
          const pool = await poolForDish(item.name, cuisine);
          const choice = pickFrom(pool, item._id);
          if (!choice) continue;
          const buffer = await downloadImage(choice.thumb);
          await uploadImage(
            `/api/v1/menus/${restaurant._id}/${item._id}/image`,
            token,
            buffer,
            'item.jpg'
          );
          items += 1;
        } catch {
          // A single item photo failing shouldn't abort the run.
        }
      }
      console.log(`   ${menu.length} menu items processed`);
    }
  }

  console.log(`\nDone - ${restaurants} covers, ${items} menu item photos updated (${skipped} skipped).`);
}

main().catch((err) => {
  console.error('\nRefresh failed:', err.message);
  process.exit(1);
});
