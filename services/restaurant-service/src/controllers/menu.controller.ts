import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import MenuItem from '../models/menuItem.model';
import redis from '../config/redis';
import { successResponse, errorResponse } from '@quickbite/shared';
import { AuthRequest } from '../middleware/auth.middleware';
import { getOwnedRestaurant } from '../utils/ownership';

// ─── Validation Schemas ───────────────────────────────────────────

const CustomizationOptionSchema = z.object({
  label: z.string().min(1),
  priceDelta: z.number().optional().default(0),
});

const CustomizationGroupSchema = z.object({
  name: z.string().min(1),
  required: z.boolean().optional().default(false),
  multiple: z.boolean().optional().default(false),
  options: z.array(CustomizationOptionSchema).optional().default([]),
});

const CreateMenuItemSchema = z.object({
  name: z.string().min(1).max(150),
  description: z.string().max(1000).optional(),
  price: z.number().positive(),
  category: z.string().min(1),
  isVeg: z.boolean().optional().default(true),
  isAvailable: z.boolean().optional().default(true),
  imageUrl: z.string().optional(),
  customizations: z.array(CustomizationGroupSchema).optional().default([]),
});

const UpdateMenuItemSchema = CreateMenuItemSchema.partial();

// ─── Cache helpers ────────────────────────────────────────────────

const MENU_TTL = 120;

function menuCacheKey(restaurantId: string): string {
  return `menu:${restaurantId}`;
}

// ─── Controllers ──────────────────────────────────────────────────

export async function getMenu(req: AuthRequest, res: Response) {
  try {
    const { restaurantId } = req.params;
    if (!mongoose.isValidObjectId(restaurantId)) {
      return res.status(404).json(errorResponse('Restaurant not found'));
    }

    const cacheKey = menuCacheKey(restaurantId);
    const cached = await redis.get(cacheKey);
    if (cached) return res.json(JSON.parse(cached));

    const items = await MenuItem.find({ restaurantId, isAvailable: true }).sort({
      category: 1,
      name: 1,
    });

    const payload = successResponse(items);
    await redis.setex(cacheKey, MENU_TTL, JSON.stringify(payload));
    return res.json(payload);
  } catch (err) {
    console.error('getMenu error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function addMenuItem(req: AuthRequest, res: Response) {
  try {
    const { restaurantId } = req.params;
    const owned = await getOwnedRestaurant(restaurantId, req.user!.userId);
    if (!owned.ok) return res.status(owned.status).json(errorResponse(owned.message));

    const parsed = CreateMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }

    const item = await MenuItem.create({ ...parsed.data, restaurantId });

    await redis.del(menuCacheKey(restaurantId));
    return res.status(201).json(successResponse(item, 'Menu item added'));
  } catch (err) {
    console.error('addMenuItem error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function updateMenuItem(req: AuthRequest, res: Response) {
  try {
    const { restaurantId, itemId } = req.params;
    const owned = await getOwnedRestaurant(restaurantId, req.user!.userId);
    if (!owned.ok) return res.status(owned.status).json(errorResponse(owned.message));

    if (!mongoose.isValidObjectId(itemId)) {
      return res.status(404).json(errorResponse('Menu item not found'));
    }

    const parsed = UpdateMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }

    const item = await MenuItem.findOne({ _id: itemId, restaurantId });
    if (!item) return res.status(404).json(errorResponse('Menu item not found'));

    Object.assign(item, parsed.data);
    await item.save();

    await redis.del(menuCacheKey(restaurantId));
    return res.json(successResponse(item, 'Menu item updated'));
  } catch (err) {
    console.error('updateMenuItem error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function deleteMenuItem(req: AuthRequest, res: Response) {
  try {
    const { restaurantId, itemId } = req.params;
    const owned = await getOwnedRestaurant(restaurantId, req.user!.userId);
    if (!owned.ok) return res.status(owned.status).json(errorResponse(owned.message));

    if (!mongoose.isValidObjectId(itemId)) {
      return res.status(404).json(errorResponse('Menu item not found'));
    }

    const result = await MenuItem.deleteOne({ _id: itemId, restaurantId });
    if (result.deletedCount === 0) {
      return res.status(404).json(errorResponse('Menu item not found'));
    }

    await redis.del(menuCacheKey(restaurantId));
    return res.json(successResponse(null, 'Menu item deleted'));
  } catch (err) {
    console.error('deleteMenuItem error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function uploadMenuItemImage(req: AuthRequest, res: Response) {
  try {
    const { restaurantId, itemId } = req.params;
    const owned = await getOwnedRestaurant(restaurantId, req.user!.userId);
    if (!owned.ok) return res.status(owned.status).json(errorResponse(owned.message));

    if (!mongoose.isValidObjectId(itemId)) {
      return res.status(404).json(errorResponse('Menu item not found'));
    }
    const item = await MenuItem.findOne({ _id: itemId, restaurantId });
    if (!item) return res.status(404).json(errorResponse('Menu item not found'));

    if (!req.file) return res.status(400).json(errorResponse('No image file provided'));

    item.imageUrl = `/uploads/${req.file.filename}`;
    await item.save();

    await redis.del(menuCacheKey(restaurantId));
    return res.json(successResponse(item, 'Image uploaded'));
  } catch (err) {
    console.error('uploadMenuItemImage error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
