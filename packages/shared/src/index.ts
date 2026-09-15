// ─── Enums ────────────────────────────────────────────────────────

export enum UserRole {
  CUSTOMER = 'customer',
  RESTAURANT_OWNER = 'restaurant_owner',
  DRIVER = 'driver',
}

export enum OrderStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  PREPARING = 'preparing',
  READY = 'ready',
  PICKED_UP = 'picked_up',
  DELIVERED = 'delivered',
  CANCELLED = 'cancelled',
}

export enum PaymentStatus {
  PENDING = 'pending',
  PAID = 'paid',
  FAILED = 'failed',
  REFUNDED = 'refunded',
}

// ─── Kafka Topics ─────────────────────────────────────────────────

export const KAFKA_TOPICS = {
  ORDER_PLACED: 'order.placed',
  ORDER_CONFIRMED: 'order.confirmed',
  ORDER_PREPARING: 'order.preparing',
  ORDER_READY: 'order.ready',
  ORDER_PICKED_UP: 'order.picked_up',
  ORDER_DELIVERED: 'order.delivered',
  ORDER_CANCELLED: 'order.cancelled',
  NOTIFICATION_SEND: 'notification.send',
  REVIEW_SUBMITTED: 'review.submitted',
} as const;

// ─── Kafka Event Payloads ─────────────────────────────────────────

export interface OrderPlacedEvent {
  orderId: string;
  userId: string;
  restaurantId: string;
  items: {
    menuItemId: string;
    name: string;
    quantity: number;
    price: number;
  }[];
  totalAmount: number;
  deliveryAddress: Address;
  timestamp: string;
}

export interface OrderStatusChangedEvent {
  orderId: string;
  userId: string;
  restaurantId: string;
  status: OrderStatus;
  timestamp: string;
}

/**
 * Published by order-service when a customer reviews a delivered order, and
 * consumed by restaurant-service to fold the score into the restaurant's
 * running average. Keeps the review's source of truth (order-service, which
 * can verify the order was actually delivered) separate from the aggregate.
 */
export interface ReviewSubmittedEvent {
  reviewId: string;
  orderId: string;
  restaurantId: string;
  userId: string;
  rating: number;
  timestamp: string;
}

export interface NotificationEvent {
  userId: string;
  type: 'order_update' | 'promo' | 'system';
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

// ─── Common Types ─────────────────────────────────────────────────

export interface Address {
  street: string;
  city: string;
  state?: string;
  pincode: string;
  lat?: number;
  lng?: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ─── API Response Wrapper ─────────────────────────────────────────

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export function successResponse<T>(data: T, message?: string): ApiResponse<T> {
  return { success: true, data, message };
}

export function errorResponse(error: string): ApiResponse {
  return { success: false, error };
}

// ─── JWT Payload ──────────────────────────────────────────────────

export interface JwtPayload {
  userId: string;
  email: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

// ─── Environment Validation ───────────────────────────────────────

export {
  EnvError,
  MIN_SECRET_LENGTH,
  requireEnv,
  requireSecret,
  secretFingerprint,
  assertSecrets,
} from './env';
