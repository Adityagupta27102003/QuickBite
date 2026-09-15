import { describe, it, expect } from 'vitest';
import { OrderStatus, UserRole } from '@quickbite/shared';
import { getAllowedRoles } from '../src/utils/stateMachine';

/**
 * The state machine is the authorization boundary for an order's whole
 * lifecycle: it decides both which transitions exist and who may make them.
 * A permission accidentally widened here would let a customer mark their own
 * order delivered, so every (from, to) pair is asserted against an explicit
 * table rather than spot-checked.
 */

const ALL_STATUSES = Object.values(OrderStatus);

/** The complete intended policy, written out independently of the implementation. */
const EXPECTED: Record<string, Partial<Record<string, UserRole[]>>> = {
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

describe('order state machine', () => {
  it('covers every status in the enum', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...ALL_STATUSES].sort());
  });

  // The exhaustive sweep: 7 x 7 pairs, each either an expected transition with
  // an exact role set, or no transition at all.
  for (const from of ALL_STATUSES) {
    for (const to of ALL_STATUSES) {
      const expected = EXPECTED[from][to];
      const label = expected
        ? `allows ${from} -> ${to} for exactly [${expected.join(', ')}]`
        : `forbids ${from} -> ${to}`;

      it(label, () => {
        const actual = getAllowedRoles(from, to);
        if (expected) {
          expect(actual).toBeDefined();
          expect([...actual!].sort()).toEqual([...expected].sort());
        } else {
          expect(actual).toBeUndefined();
        }
      });
    }
  }
});

describe('state machine invariants', () => {
  it('treats delivered and cancelled as terminal', () => {
    for (const terminal of [OrderStatus.DELIVERED, OrderStatus.CANCELLED]) {
      for (const to of ALL_STATUSES) {
        expect(getAllowedRoles(terminal, to)).toBeUndefined();
      }
    }
  });

  it('never lets a status transition to itself', () => {
    for (const status of ALL_STATUSES) {
      expect(getAllowedRoles(status, status)).toBeUndefined();
    }
  });

  it('never lets an order move backwards through the happy path', () => {
    const forward = [
      OrderStatus.PENDING,
      OrderStatus.CONFIRMED,
      OrderStatus.PREPARING,
      OrderStatus.READY,
      OrderStatus.PICKED_UP,
      OrderStatus.DELIVERED,
    ];
    for (let later = 1; later < forward.length; later++) {
      for (let earlier = 0; earlier < later; earlier++) {
        expect(getAllowedRoles(forward[later], forward[earlier])).toBeUndefined();
      }
    }
  });

  it('lets a customer cancel only while the order is still pending', () => {
    const cancellableByCustomer = ALL_STATUSES.filter((from) =>
      getAllowedRoles(from, OrderStatus.CANCELLED)?.includes(UserRole.CUSTOMER)
    );
    expect(cancellableByCustomer).toEqual([OrderStatus.PENDING]);
  });

  it('never gives a customer any transition other than cancelling', () => {
    for (const from of ALL_STATUSES) {
      for (const to of ALL_STATUSES) {
        const roles = getAllowedRoles(from, to);
        if (roles?.includes(UserRole.CUSTOMER)) {
          expect(to).toBe(OrderStatus.CANCELLED);
        }
      }
    }
  });

  it('gives the driver only pickup and delivery', () => {
    const driverTransitions: string[] = [];
    for (const from of ALL_STATUSES) {
      for (const to of ALL_STATUSES) {
        if (getAllowedRoles(from, to)?.includes(UserRole.DRIVER)) {
          driverTransitions.push(`${from}->${to}`);
        }
      }
    }
    expect(driverTransitions.sort()).toEqual(['picked_up->delivered', 'ready->picked_up']);
  });

  // A driver must not be able to cancel an order they have already claimed.
  it('never lets a driver cancel', () => {
    for (const from of ALL_STATUSES) {
      expect(getAllowedRoles(from, OrderStatus.CANCELLED) ?? []).not.toContain(UserRole.DRIVER);
    }
  });

  it('returns undefined for a status outside the enum', () => {
    expect(getAllowedRoles('not_a_status' as OrderStatus, OrderStatus.CONFIRMED)).toBeUndefined();
  });
});
