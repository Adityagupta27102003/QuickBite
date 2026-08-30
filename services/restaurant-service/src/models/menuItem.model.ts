import { Schema, model, Document, Types } from 'mongoose';

export interface ICustomizationOption {
  label: string;
  priceDelta: number;
}

export interface ICustomizationGroup {
  name: string;
  required: boolean;
  multiple: boolean;
  options: ICustomizationOption[];
}

export interface IMenuItem extends Document {
  restaurantId: Types.ObjectId;
  name: string;
  description?: string;
  price: number;
  category: string;
  isVeg: boolean;
  isAvailable: boolean;
  imageUrl?: string;
  customizations: ICustomizationGroup[];
  createdAt: Date;
  updatedAt: Date;
}

const CustomizationOptionSchema = new Schema<ICustomizationOption>(
  {
    label: { type: String, required: true },
    priceDelta: { type: Number, default: 0 },
  },
  { _id: false }
);

const CustomizationGroupSchema = new Schema<ICustomizationGroup>(
  {
    name: { type: String, required: true },
    required: { type: Boolean, default: false },
    multiple: { type: Boolean, default: false },
    options: { type: [CustomizationOptionSchema], default: [] },
  },
  { _id: false }
);

const MenuItemSchema = new Schema<IMenuItem>(
  {
    restaurantId: { type: Schema.Types.ObjectId, required: true, index: true, ref: 'Restaurant' },
    name: { type: String, required: true, trim: true },
    description: String,
    price: { type: Number, required: true },
    category: { type: String, required: true },
    isVeg: { type: Boolean, default: true },
    isAvailable: { type: Boolean, default: true },
    imageUrl: String,
    customizations: { type: [CustomizationGroupSchema], default: [] },
  },
  { timestamps: true }
);

export default model<IMenuItem>('MenuItem', MenuItemSchema);
