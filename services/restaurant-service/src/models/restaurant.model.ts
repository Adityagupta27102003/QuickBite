import { Schema, model, Document } from 'mongoose';

export interface IRestaurant extends Document {
  name: string;
  description?: string;
  ownerId: string;
  cuisine: string[];
  address: {
    street: string;
    city: string;
    state?: string;
    pincode: string;
    lat?: number;
    lng?: number;
  };
  phone?: string;
  email?: string;
  isOpen: boolean;
  rating: number;
  ratingCount: number;
  deliveryFee: number;
  minOrderAmount: number;
  avgPreparationTime: number;
  images: string[];
  createdAt: Date;
  updatedAt: Date;
}

const RestaurantSchema = new Schema<IRestaurant>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String },
    ownerId: { type: String, required: true, index: true },
    cuisine: { type: [String], default: [] },
    address: {
      street: { type: String, required: true },
      city: { type: String, required: true },
      state: String,
      pincode: { type: String, required: true },
      lat: Number,
      lng: Number,
    },
    phone: String,
    email: String,
    isOpen: { type: Boolean, default: true },
    rating: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    deliveryFee: { type: Number, default: 0 },
    minOrderAmount: { type: Number, default: 0 },
    avgPreparationTime: { type: Number, default: 30 },
    images: { type: [String], default: [] },
  },
  { timestamps: true }
);

RestaurantSchema.index({ name: 'text', cuisine: 'text' });
RestaurantSchema.index({ 'address.city': 1 });

export default model<IRestaurant>('Restaurant', RestaurantSchema);
