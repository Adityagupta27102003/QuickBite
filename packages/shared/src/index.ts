import type { LatLng } from './geo';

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
  DELIVERY_LOCATION: 'delivery.location',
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
  /**
   * Set on order.picked_up: who is carrying the order. Consumers that show or
   * relay the delivery (tracking, notifications) would otherwise have to ask
   * order-service who the driver is.
   */
  driverId?: string;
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

/**
 * One position report for an in-flight delivery, published by tracking-service
 * on every fix - real or simulated. notification-service relays it to the
 * customer's socket; unlike a NotificationEvent it is never stored, because a
 * position is only interesting while it is current.
 */
export interface DeliveryLocationEvent {
  orderId: string;
  /** The customer waiting for this order - who the position may be shown to. */
  userId: string;
  driverId: string;
  position: DriverPosition;
  /** Minutes until arrival, or null when the destination is unknown. */
  etaMinutes: number | null;
  timestamp: string;
}

/** What a customer is told about the driver carrying their order. */
export interface DriverContact {
  name: string;
  /** Null when the driver never gave one. */
  phone: string | null;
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

/** Where a position came from, so the UI never implies a simulation is real. */
export type PositionSource = 'gps' | 'simulated';

export interface DriverPosition {
  lat: number;
  lng: number;
  /** Degrees clockwise from north, when the device or the route gives one. */
  heading: number | null;
  speedKph: number | null;
  accuracyM: number | null;
  source: PositionSource;
  recordedAt: string;
}

/** A named point on the map - where the food starts and where it is going. */
export interface TrackingWaypoint {
  lat: number;
  lng: number;
  label: string;
  /**
   * True when the point is the city centre standing in for an address that
   * has no coordinates of its own, so the UI can say the map is approximate
   * instead of pointing confidently at the wrong door.
   */
  approximate: boolean;
}

export interface TrackingRoute {
  points: LatLng[];
  distanceKm: number;
  /** How the route was produced, so a real routing API is visibly different. */
  provider: string;
}

/**
 * Everything the order page needs to draw the delivery. Assembled per request
 * rather than stored: the only durable part is the driver's latest position.
 */
export interface DeliveryTracking {
  orderId: string;
  status: OrderStatus;
  /** True while a driver is carrying the order and may be reporting position. */
  trackable: boolean;
  origin: TrackingWaypoint | null;
  destination: TrackingWaypoint | null;
  route: TrackingRoute | null;
  driver: DriverPosition | null;
  /** Recent fixes, oldest first, for the trail behind the marker. */
  trail: LatLng[];
  /** True when the last fix is too old to be trusted as "where they are now". */
  stale: boolean;
  etaMinutes: number | null;
  distanceRemainingKm: number | null;
  /** True when a simulated courier is currently driving this order. */
  simulated: boolean;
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

// ─── Geography ────────────────────────────────────────────────────

export {
  CITY_COORDINATES,
  cityKey,
  coordinatesFor,
  haversineKm,
  distanceKm,
  interpolate,
  bearing,
  isValidLatLng,
} from './geo';
export type { LatLng } from './geo';

// ─── Startup ──────────────────────────────────────────────────────

export { retryForever } from './retry';
export type { RetryOptions } from './retry';
export { runMigrations, validateMigrations, MigrationError, MIGRATION_LOCK_KEY } from './migrate';
export type { Migration, MigrationPool } from './migrate';
