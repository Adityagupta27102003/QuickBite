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

/** The payment state mirrored onto an order row, owned by order-service. */
export enum PaymentStatus {
  PENDING = 'pending',
  PAID = 'paid',
  FAILED = 'failed',
  REFUNDED = 'refunded',
}

export enum PaymentMethod {
  COD = 'cod',
  CARD = 'card',
  UPI = 'upi',
}

/**
 * The full lifecycle of a payment record, owned by payment-service. Richer than
 * PaymentStatus because it distinguishes states the order does not care about
 * (a retryable failure versus an expired one, cash not yet collected).
 */
export enum PaymentRecordStatus {
  /** Card/UPI order placed; waiting for the customer to pay. */
  AWAITING_PAYMENT = 'awaiting_payment',
  /** A charge is in flight. Held briefly so a double submit cannot charge twice. */
  PROCESSING = 'processing',
  /** Money taken - by the gateway, or in cash at the door. */
  CAPTURED = 'captured',
  /** The last attempt was declined. Retryable until the payment expires. */
  FAILED = 'failed',
  /** Never paid within the payment window; the order is cancelled. */
  EXPIRED = 'expired',
  /** Captured, then the order was cancelled and the money returned. */
  REFUNDED = 'refunded',
  /** Cash on delivery, not yet collected. */
  COD_PENDING = 'cod_pending',
  /** Cancelled before any money moved, so there is nothing to refund. */
  CANCELLED = 'cancelled',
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
  PAYMENT_SUCCEEDED: 'payment.succeeded',
  PAYMENT_FAILED: 'payment.failed',
  PAYMENT_REFUNDED: 'payment.refunded',
  PAYMENT_EXPIRED: 'payment.expired',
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
  /** payment-service needs this to decide between awaiting payment and cash on delivery. */
  paymentMethod: PaymentMethod;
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

/**
 * Published by payment-service for every payment outcome and consumed by
 * order-service, which mirrors it onto the order. The amount always comes from
 * the order.placed event, never from a client request.
 */
export interface PaymentEvent {
  paymentId: string;
  orderId: string;
  userId: string;
  restaurantId: string;
  amount: number;
  method: PaymentMethod;
  /** Present on payment.failed. */
  reason?: string;
  timestamp: string;
}

export interface NotificationEvent {
  userId: string;
  type: 'order_update' | 'payment' | 'promo' | 'system';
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
