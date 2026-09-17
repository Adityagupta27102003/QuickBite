import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import Restaurant from '../models/restaurant.model';
import MenuItem from '../models/menuItem.model';
import redis from '../config/redis';
import { successResponse, errorResponse } from '@quickbite/shared';
import { AuthRequest } from '../middleware/auth.middleware';
import { getOwnedRestaurant } from '../utils/ownership';
import {
  LIST_TTL,
  DETAIL_TTL,
  detailCacheKey,
  getListVersion,
  bumpListVersion,
} from '../utils/cache';
import { cityKey, cityMatcher, coordinatesFor } from '../utils/cities';

// ─── Validation Schemas ───────────────────────────────────────────

const AddressSchema = z.object({
  street: z.string().min(1),
  city: z.string().min(1),
  state: z.string().optional(),
  pincode: z.string().min(1),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const CreateRestaurantSchema = z.object({
  name: z.string().min(2).max(150),
  description: z.string().max(1000).optional(),
  cuisine: z.array(z.string()).optional().default([]),
  address: AddressSchema,
  phone: z.string().optional(),
  email: z.string().email().optional(),
  deliveryFee: z.number().min(0).optional().default(0),
  minOrderAmount: z.number().min(0).optional().default(0),
  avgPreparationTime: z.number().min(1).optional().default(30),
  images: z.array(z.string()).optional().default([]),
});

const UpdateRestaurantSchema = CreateRestaurantSchema.partial().extend({
  isOpen: z.boolean().optional(),
});

const ListQuerySchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

// ─── Controllers ──────────────────────────────────────────────────

export async function listRestaurants(req: AuthRequest, res: Response) {
  try {
    const parsed = ListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }
    const { city, cuisine, q, page, limit } = parsed.data;

    const version = await getListVersion();
    const cacheKey = `restaurants:list:v${version}:${JSON.stringify({ city, cuisine, q, page, limit })}`;

    const cached = await redis.get(cacheKey);
    if (cached) return res.json(JSON.parse(cached));

    const filter: Record<string, unknown> = { isOpen: true };
    if (city) filter['address.city'] = cityMatcher(city);
    if (cuisine) filter.cuisine = { $in: cuisine.split(',').map((c) => c.trim()) };
    if (q) filter.$text = { $search: q };

    const skip = (page - 1) * limit;
    const [restaurants, total] = await Promise.all([
      Restaurant.find(filter).sort({ rating: -1, createdAt: -1 }).skip(skip).limit(limit),
      Restaurant.countDocuments(filter),
    ]);

    const payload = successResponse({
      data: restaurants,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });

    await redis.setex(cacheKey, LIST_TTL, JSON.stringify(payload));
    return res.json(payload);
  } catch (err) {
    console.error('listRestaurants error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

/**
 * The cities that currently have restaurants, for the location picker. Cities
 * are grouped case-insensitively - "Pune" and "pune " are the same place to a
 * customer and to order-service's delivery check.
 */
export async function listCities(_req: AuthRequest, res: Response) {
  try {
    const version = await getListVersion();
    const cacheKey = `restaurants:cities:v${version}`;
    const cached = await redis.get(cacheKey);
    if (cached) return res.json(JSON.parse(cached));

    const groups = await Restaurant.aggregate<{ _id: string; name: string; restaurantCount: number; openCount: number }>([
      {
        $group: {
          _id: { $toLower: { $trim: { input: '$address.city' } } },
          name: { $first: { $trim: { input: '$address.city' } } },
          restaurantCount: { $sum: 1 },
          openCount: { $sum: { $cond: ['$isOpen', 1, 0] } },
        },
      },
      { $sort: { name: 1 } },
    ]);

    const cities = groups.map((g) => {
      const coordinates = coordinatesFor(g._id);
      return {
        key: cityKey(g._id),
        name: g.name,
        restaurantCount: g.restaurantCount,
        openCount: g.openCount,
        lat: coordinates?.lat ?? null,
        lng: coordinates?.lng ?? null,
      };
    });

    const payload = successResponse(cities);
    await redis.setex(cacheKey, LIST_TTL, JSON.stringify(payload));
    return res.json(payload);
  } catch (err) {
    console.error('listCities error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getRestaurant(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json(errorResponse('Restaurant not found'));
    }

    const cacheKey = detailCacheKey(id);
    const cached = await redis.get(cacheKey);
    if (cached) return res.json(JSON.parse(cached));

    const restaurant = await Restaurant.findById(id);
    if (!restaurant) return res.status(404).json(errorResponse('Restaurant not found'));

    const payload = successResponse(restaurant);
    await redis.setex(cacheKey, DETAIL_TTL, JSON.stringify(payload));
    return res.json(payload);
  } catch (err) {
    console.error('getRestaurant error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getMyRestaurants(req: AuthRequest, res: Response) {
  try {
    const restaurants = await Restaurant.find({ ownerId: req.user!.userId }).sort({ createdAt: -1 });
    return res.json(successResponse(restaurants));
  } catch (err) {
    console.error('getMyRestaurants error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function createRestaurant(req: AuthRequest, res: Response) {
  try {
    const parsed = CreateRestaurantSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }

    const restaurant = await Restaurant.create({
      ...parsed.data,
      ownerId: req.user!.userId,
    });

    await bumpListVersion();
    return res.status(201).json(successResponse(restaurant, 'Restaurant created'));
  } catch (err) {
    console.error('createRestaurant error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function updateRestaurant(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    const owned = await getOwnedRestaurant(id, req.user!.userId);
    if (!owned.ok) return res.status(owned.status).json(errorResponse(owned.message));

    const parsed = UpdateRestaurantSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }

    Object.assign(owned.restaurant, parsed.data);
    await owned.restaurant.save();

    await Promise.all([redis.del(detailCacheKey(id)), bumpListVersion()]);
    return res.json(successResponse(owned.restaurant, 'Restaurant updated'));
  } catch (err) {
    console.error('updateRestaurant error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function deleteRestaurant(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    const owned = await getOwnedRestaurant(id, req.user!.userId);
    if (!owned.ok) return res.status(owned.status).json(errorResponse(owned.message));

    await Promise.all([
      Restaurant.deleteOne({ _id: id }),
      MenuItem.deleteMany({ restaurantId: id }),
      redis.del(detailCacheKey(id)),
      redis.del(`menu:${id}`),
      bumpListVersion(),
    ]);

    return res.json(successResponse(null, 'Restaurant deleted'));
  } catch (err) {
    console.error('deleteRestaurant error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function uploadRestaurantImage(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    const owned = await getOwnedRestaurant(id, req.user!.userId);
    if (!owned.ok) return res.status(owned.status).json(errorResponse(owned.message));

    if (!req.file) return res.status(400).json(errorResponse('No image file provided'));

    owned.restaurant.images = [`/uploads/${req.file.filename}`];
    await owned.restaurant.save();

    await Promise.all([redis.del(detailCacheKey(id)), bumpListVersion()]);
    return res.json(successResponse(owned.restaurant, 'Image uploaded'));
  } catch (err) {
    console.error('uploadRestaurantImage error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
