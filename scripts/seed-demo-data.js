// Seeds ~25-30 demo restaurants (with menus and real food photos) by
// calling the real running API directly - not a DB insert script - so it
// exercises the exact same registration/creation/upload code paths a real
// owner would use. Talks straight to user-service/restaurant-service
// (bypassing the gateway) to avoid the gateway's request rate limit, since
// seeding this much data easily exceeds it.
//
// Usage: node scripts/seed-demo-data.js
// Safe to re-run: an owner with existing restaurants is skipped.

const zlib = require('zlib');
const { poolForCuisine, poolForDish, downloadImage, pickFrom } = require('./lib/food-images');

const USER_SERVICE_URL = process.env.USER_SERVICE_URL || 'http://localhost:3001';
const RESTAURANT_SERVICE_URL = process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002';
const PASSWORD = 'password123';
const CITIES = ['Pune', 'Mumbai', 'Bangalore', 'Delhi', 'Hyderabad'];

/**
 * City centres, matching packages/shared/src/geo.ts. Seeded restaurants are
 * scattered around these rather than left without coordinates, so the delivery
 * map has a real point to start a route from instead of stacking every
 * restaurant in a city on the exact same pixel.
 */
const CITY_CENTRES = {
  Pune: { lat: 18.5204, lng: 73.8567 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Bangalore: { lat: 12.9716, lng: 77.5946 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
};

/**
 * A point a few kilometres from the city centre, spread deterministically around
 * it so re-running the seeder puts each restaurant back where it was. 0.045 deg
 * is roughly 5 km, which keeps every restaurant well inside its own city.
 */
function scatterAround(city, index) {
  const centre = CITY_CENTRES[city];
  if (!centre) return {};
  const angle = (index * 137.5 * Math.PI) / 180; // golden angle: no clustering
  const radius = 0.012 + (index % 4) * 0.011;
  return {
    lat: Number((centre.lat + radius * Math.cos(angle)).toFixed(6)),
    lng: Number((centre.lng + radius * Math.sin(angle)).toFixed(6)),
  };
}
const STREETS = ['MG Road', 'Park Street', 'Station Road', 'Church Street', 'FC Road', 'Linking Road', 'Brigade Road'];

// ─── Cuisine templates: name pool, color, menu ─────────────────────

const CUISINES = [
  {
    cuisine: ['Italian'],
    color: [190, 60, 55],
    names: ['Bella Italia', 'Napoli Nights', 'Pasta Bella'],
    menu: [
      ['Margherita Pizza', 'Pizza', 250, true],
      ['Pepperoni Pizza', 'Pizza', 320, false],
      ['Spaghetti Carbonara', 'Pasta', 280, false],
      ['Garlic Bread', 'Sides', 120, true],
      ['Tiramisu', 'Dessert', 150, true],
      ['Lasagna', 'Pasta', 300, false],
    ],
  },
  {
    cuisine: ['Chinese'],
    color: [200, 155, 40],
    names: ['Golden Dragon', 'Wok This Way', 'Bamboo Garden'],
    menu: [
      ['Veg Fried Rice', 'Rice', 180, true],
      ['Chicken Manchurian', 'Main', 240, false],
      ['Spring Rolls', 'Starters', 140, true],
      ['Hakka Noodles', 'Noodles', 200, true],
      ['Sweet Corn Soup', 'Soup', 100, true],
      ['Kung Pao Chicken', 'Main', 260, false],
    ],
  },
  {
    cuisine: ['North Indian'],
    color: [210, 115, 40],
    names: ['Punjabi Tadka', 'Delhi Darbar', 'Tandoori Nights'],
    menu: [
      ['Butter Chicken', 'Main', 320, false],
      ['Paneer Tikka', 'Starters', 260, true],
      ['Dal Makhani', 'Main', 200, true],
      ['Garlic Naan', 'Bread', 60, true],
      ['Chicken Biryani', 'Rice', 280, false],
      ['Rogan Josh', 'Main', 340, false],
    ],
  },
  {
    cuisine: ['South Indian'],
    color: [80, 145, 90],
    names: ['Dosa Corner', 'Chennai Express', 'Idli House'],
    menu: [
      ['Masala Dosa', 'Main', 120, true],
      ['Idli Sambar', 'Main', 90, true],
      ['Medu Vada', 'Starters', 70, true],
      ['Uttapam', 'Main', 130, true],
      ['Filter Coffee', 'Beverages', 50, true],
      ['Curd Rice', 'Rice', 100, true],
    ],
  },
  {
    cuisine: ['Fast Food'],
    color: [225, 180, 40],
    names: ['Burger Junction', 'Fry High', 'Quick Bite Corner'],
    menu: [
      ['Classic Burger', 'Burgers', 150, false],
      ['Cheese Fries', 'Sides', 110, true],
      ['Chicken Nuggets', 'Sides', 180, false],
      ['Veg Wrap', 'Wraps', 130, true],
      ['Cold Coffee', 'Beverages', 90, true],
      ['Onion Rings', 'Sides', 100, true],
    ],
  },
  {
    cuisine: ['Cafe', 'Bakery'],
    color: [140, 100, 70],
    names: ['Brew & Bake', 'Cafe Mocha', 'The Bake House'],
    menu: [
      ['Cappuccino', 'Beverages', 140, true],
      ['Croissant', 'Bakery', 90, true],
      ['Chocolate Muffin', 'Bakery', 100, true],
      ['Cheesecake', 'Dessert', 180, true],
      ['Grilled Sandwich', 'Main', 150, true],
      ['Cold Brew', 'Beverages', 160, true],
    ],
  },
  {
    cuisine: ['Mexican'],
    color: [55, 145, 135],
    names: ['Taco Fiesta', 'El Sombrero'],
    menu: [
      ['Chicken Tacos', 'Tacos', 220, false],
      ['Veg Burrito', 'Burritos', 200, true],
      ['Nachos', 'Starters', 180, true],
      ['Quesadilla', 'Main', 210, false],
      ['Churros', 'Dessert', 120, true],
    ],
  },
  {
    cuisine: ['Japanese'],
    color: [195, 95, 135],
    names: ['Sushi Zen', 'Tokyo Table'],
    menu: [
      ['California Roll', 'Sushi', 320, false],
      ['Salmon Nigiri', 'Sushi', 280, false],
      ['Miso Soup', 'Soup', 90, true],
      ['Chicken Ramen', 'Main', 260, false],
      ['Vegetable Tempura', 'Starters', 240, true],
    ],
  },
  {
    cuisine: ['Biryani'],
    color: [195, 135, 20],
    names: ['Biryani House', 'Hyderabadi Biryani Point', "Nawab's Kitchen"],
    menu: [
      ['Chicken Biryani', 'Biryani', 260, false],
      ['Mutton Biryani', 'Biryani', 340, false],
      ['Veg Biryani', 'Biryani', 200, true],
      ['Raita', 'Sides', 40, true],
      ['Chicken 65', 'Starters', 220, false],
    ],
  },
  {
    cuisine: ['Desserts'],
    color: [165, 95, 175],
    names: ['Sweet Treats', 'IceCream Factory'],
    menu: [
      ['Chocolate Brownie', 'Dessert', 120, true],
      ['Vanilla Ice Cream', 'Dessert', 80, true],
      ['Kulfi', 'Dessert', 90, true],
      ['Gulab Jamun', 'Dessert', 70, true],
      ['Fruit Salad', 'Dessert', 100, true],
    ],
  },
];

// ─── Minimal PNG encoder (solid vertical gradient) - no dependencies ───

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function makeGradientPng(width, height, [r, g, b]) {
  const lighten = (c) => Math.min(255, Math.round(c + (255 - c) * 0.45));
  const top = [lighten(r), lighten(g), lighten(b)];

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type: RGB
  const ihdr = pngChunk('IHDR', ihdrData);

  const rowBytes = width * 3;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    const rr = Math.round(top[0] + (r - top[0]) * t);
    const gg = Math.round(top[1] + (g - top[1]) * t);
    const bb = Math.round(top[2] + (b - top[2]) * t);
    const rowStart = y * (rowBytes + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      raw[px] = rr;
      raw[px + 1] = gg;
      raw[px + 2] = bb;
    }
  }
  const idat = pngChunk('IDAT', zlib.deflateSync(raw));
  const iend = pngChunk('IEND', Buffer.alloc(0));
  return Buffer.concat([signature, ihdr, idat, iend]);
}

// ─── Helpers ────────────────────────────────────────────────────────

function pick(arr, i) {
  return arr[i % arr.length];
}

function randomPincode() {
  return String(100000 + Math.floor(Math.random() * 899999));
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

async function getOrCreateOwnerToken(email, name) {
  try {
    const data = await api(USER_SERVICE_URL, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password: PASSWORD, role: 'restaurant_owner' }),
    });
    return data.accessToken;
  } catch {
    const data = await api(USER_SERVICE_URL, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    return data.accessToken;
  }
}

async function uploadImage(baseUrl, path, token, buffer, filename) {
  const formData = new FormData();
  formData.append('image', new Blob([buffer], { type: 'image/png' }), filename);
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(`upload ${path} -> ${res.status}: ${body.error || res.statusText}`);
  }
}

// ─── Main ───────────────────────────────────────────────────────────

async function main() {
  let restaurantCount = 0;
  let ownerIndex = 0;

  for (const template of CUISINES) {
    for (let n = 0; n < template.names.length; n++) {
      ownerIndex += 1;
      const city = pick(CITIES, restaurantCount);
      const name = template.names[n];
      const email = `seedowner${ownerIndex}@quickbite.local`;

      console.log(`\n[${ownerIndex}] ${name} (${template.cuisine.join('/')}) - ${city}`);

      const token = await getOrCreateOwnerToken(email, `${name} Owner`);
      const authHeader = { Authorization: `Bearer ${token}` };

      const existing = await api(RESTAURANT_SERVICE_URL, '/api/v1/restaurants/mine', { headers: authHeader });
      if (existing.length > 0) {
        console.log('  already has a restaurant, skipping (re-run is idempotent)');
        restaurantCount += 1;
        continue;
      }

      const restaurant = await api(RESTAURANT_SERVICE_URL, '/api/v1/restaurants', {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          name,
          cuisine: template.cuisine,
          address: {
            street: `${10 + n * 7} ${pick(STREETS, ownerIndex)}`,
            city,
            pincode: randomPincode(),
            ...scatterAround(city, ownerIndex),
          },
          deliveryFee: [0, 20, 30, 40][ownerIndex % 4],
          minOrderAmount: [0, 100, 150][ownerIndex % 3],
          avgPreparationTime: 20 + (ownerIndex % 5) * 5,
        }),
      });

      // Prefer real food photography; fall back to a generated gradient so
      // seeding still works with no network access.
      const coverCuisine = template.cuisine[0];
      let cover = { buffer: makeGradientPng(480, 320, template.color), filename: 'cover.png' };
      try {
        const pool = await poolForCuisine(coverCuisine);
        const choice = pickFrom(pool, restaurant._id);
        if (choice) cover = { buffer: await downloadImage(choice.thumb), filename: 'cover.jpg' };
      } catch {
        // keep the generated fallback
      }
      await uploadImage(
        RESTAURANT_SERVICE_URL,
        `/api/v1/restaurants/${restaurant._id}/image`,
        token,
        cover.buffer,
        cover.filename
      );
      console.log('  created + cover photo uploaded');

      for (let i = 0; i < template.menu.length; i++) {
        const [itemName, category, price, isVeg] = template.menu[i];
        const item = await api(RESTAURANT_SERVICE_URL, `/api/v1/menus/${restaurant._id}`, {
          method: 'POST',
          headers: authHeader,
          body: JSON.stringify({ name: itemName, category, price, isVeg }),
        });
        let photo = { buffer: makeGradientPng(200, 200, template.color), filename: 'item.png' };
        try {
          const pool = await poolForDish(itemName, coverCuisine);
          const choice = pickFrom(pool, item._id);
          if (choice) photo = { buffer: await downloadImage(choice.thumb), filename: 'item.jpg' };
        } catch {
          // keep the generated fallback
        }
        await uploadImage(
          RESTAURANT_SERVICE_URL,
          `/api/v1/menus/${restaurant._id}/${item._id}/image`,
          token,
          photo.buffer,
          photo.filename
        );
      }
      console.log(`  added ${template.menu.length} menu items`);

      restaurantCount += 1;
    }
  }

  console.log(`\nDone - ${restaurantCount} restaurants seeded across ${CITIES.length} cities.`);
}

main().catch((err) => {
  console.error('\nSeed failed:', err.message);
  process.exit(1);
});
