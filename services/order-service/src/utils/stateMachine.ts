import { OrderStatus, UserRole } from '@quickbite/shared';

const TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, UserRole[]>>> = {
  [OrderStatus.PENDING]: {
    [OrderStatus.CONFIRMED]: [UserRole.RESTAURANT_OWNER],
    [OrderStatus.CANCELLED]: [UserRole.RESTAURANT_OWNER, UserRole.CUSTOMER],
  },
  [OrderStatus.CONFIRMED]: {
    [OrderStatus.PREPARING]: [UserRole.RESTAURANT_OWNER],
    [OrderStatus.CANCELLED]: [UserRole.RESTAURANT_OWNER],
  },
  [OrderStatus.PREPARING]: {
    [OrderStatus.READY]: [UserRole.RESTAURANT_OWNER],
  },
  [OrderStatus.READY]: {
    [OrderStatus.PICKED_UP]: [UserRole.DRIVER],
  },
  [OrderStatus.PICKED_UP]: {
    [OrderStatus.DELIVERED]: [UserRole.DRIVER],
  },
  [OrderStatus.DELIVERED]: {},
  [OrderStatus.CANCELLED]: {},
};

export function getAllowedRoles(from: OrderStatus, to: OrderStatus): UserRole[] | undefined {
  return TRANSITIONS[from]?.[to];
}
