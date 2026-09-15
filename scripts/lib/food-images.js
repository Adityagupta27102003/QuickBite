// Sources real food photography from TheMealDB (free, no API key) and caches
// the downloaded bytes on disk so repeated seeding doesn't re-download.
//
// Used by seed-demo-data.js and refresh-images.js to give restaurants and menu
// items actual dish photos instead of generated placeholder blocks.

const fs = require('fs');
const path = require('path');

const API = 'https://www.themealdb.com/api/json/v1/1';
const CACHE_DIR = path.join(__dirname, '..', '.image-cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

// Search terms that return appetising, on-theme photos per cuisine. Multiple
// terms per cuisine so restaurants of the same cuisine don't all look alike.
const CUISINE_TERMS = {
  Italian: ['pizza', 'pasta', 'lasagne'],
  Chinese: ['noodles', 'chow mein', 'szechuan'],
  'North Indian': ['curry', 'masala', 'rogan'],
  'South Indian': ['curry', 'rice', 'lentil'],
  'Fast Food': ['burger', 'fries', 'hot dog'],
  Cafe: ['cake', 'bread', 'pudding'],
  Bakery: ['cake', 'bread', 'tart'],
  Mexican: ['taco', 'chilli', 'burrito'],
  Japanese: ['sushi', 'ramen', 'teriyaki'],
  Biryani: ['biryani', 'rice', 'pilau'],
  Desserts: ['cake', 'pudding', 'pie'],
};

// Falls back to these when a dish/cuisine has no match.
const FALLBACK_TERMS = ['chicken', 'curry', 'soup', 'salad'];

const searchCache = new Map();

async function searchMeals(term) {
  if (searchCache.has(term)) return searchCache.get(term);
  try {
    const res = await fetch(`${API}/search.php?s=${encodeURIComponent(term)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const meals = (body.meals || []).filter((m) => m.strMealThumb);
    searchCache.set(term, meals);
    return meals;
  } catch {
    searchCache.set(term, []);
    return [];
  }
}

/** Collects a pool of {name, thumb} photos for a cuisine. */
async function poolForCuisine(cuisine) {
  const terms = CUISINE_TERMS[cuisine] || FALLBACK_TERMS;
  const pool = [];
  for (const term of terms) {
    const meals = await searchMeals(term);
    pool.push(...meals.map((m) => ({ name: m.strMeal, thumb: m.strMealThumb })));
  }
  if (pool.length === 0) {
    for (const term of FALLBACK_TERMS) {
      const meals = await searchMeals(term);
      pool.push(...meals.map((m) => ({ name: m.strMeal, thumb: m.strMealThumb })));
      if (pool.length > 0) break;
    }
  }
  return pool;
}

/**
 * Finds a photo matching a dish name (e.g. "Margherita Pizza" -> a pizza photo),
 * falling back to the cuisine pool when the dish name has no direct match.
 */
async function poolForDish(dishName, cuisine) {
  // Try the most specific word in the dish name first (usually the last word:
  // "Chicken Biryani" -> "biryani", "Masala Dosa" -> "dosa").
  const words = dishName.toLowerCase().replace(/[^a-z ]/g, '').split(' ').filter(Boolean);
  for (const word of [...words].reverse()) {
    if (word.length < 4) continue;
    const meals = await searchMeals(word);
    if (meals.length > 0) return meals.map((m) => ({ name: m.strMeal, thumb: m.strMealThumb }));
  }
  return poolForCuisine(cuisine);
}

/** Downloads an image URL, caching bytes on disk. Returns a Buffer. */
async function downloadImage(url) {
  const cacheKey = url.replace(/[^a-zA-Z0-9]/g, '_').slice(-120);
  const cachePath = path.join(CACHE_DIR, cacheKey);
  if (fs.existsSync(cachePath)) return fs.readFileSync(cachePath);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`image download failed: HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(cachePath, buffer);
  return buffer;
}

/** Deterministic pick so the same restaurant/dish keeps the same photo across runs. */
function pickFrom(pool, seed) {
  if (pool.length === 0) return null;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return pool[hash % pool.length];
}

module.exports = { poolForCuisine, poolForDish, downloadImage, pickFrom };
