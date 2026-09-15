import { describe, it, expect, beforeEach } from 'vitest';
import { useCartStore } from '../src/store/cartStore';

/**
 * The cart is the only place the frontend does arithmetic the user sees before
 * the server recomputes it, and it enforces the one-restaurant-per-order rule
 * the backend also relies on. Both are worth pinning down.
 */

const PIZZA = { menuItemId: 'item-1', name: 'Margherita Pizza', price: 250 };
const BREAD = { menuItemId: 'item-2', name: 'Garlic Bread', price: 120 };

const REST_A = ['rest-a', 'Pizza Palace'] as const;
const REST_B = ['rest-b', 'Bella Italia'] as const;

function cart() {
  return useCartStore.getState();
}

function total() {
  return cart().items.reduce((sum, i) => sum + i.price * i.quantity, 0);
}

beforeEach(() => {
  useCartStore.setState({ restaurantId: null, restaurantName: null, items: [] });
});

describe('adding items', () => {
  it('adds the first item at quantity 1 and records the restaurant', () => {
    cart().addItem(...REST_A, PIZZA);

    expect(cart().items).toHaveLength(1);
    expect(cart().items[0]).toMatchObject({ menuItemId: 'item-1', quantity: 1 });
    expect(cart().restaurantId).toBe('rest-a');
    expect(cart().restaurantName).toBe('Pizza Palace');
  });

  it('increments rather than duplicating when the same item is added again', () => {
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_A, PIZZA);

    expect(cart().items).toHaveLength(1);
    expect(cart().items[0].quantity).toBe(3);
    expect(total()).toBe(750);
  });

  it('keeps distinct items separate', () => {
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_A, BREAD);

    expect(cart().items).toHaveLength(2);
    expect(total()).toBe(370);
  });

  it('carries the thumbnail through so the cart need not refetch the menu', () => {
    cart().addItem(...REST_A, { ...PIZZA, imageUrl: '/uploads/pizza.jpg' });

    expect(cart().items[0].imageUrl).toBe('/uploads/pizza.jpg');
  });
});

describe('one restaurant per order', () => {
  // An order is placed against a single restaurantId, so a cart mixing two
  // restaurants could not be submitted at all.
  it('resets the cart when adding from a different restaurant', () => {
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_A, BREAD);

    cart().addItem(...REST_B, { menuItemId: 'item-9', name: 'Lasagne', price: 300 });

    expect(cart().items).toHaveLength(1);
    expect(cart().items[0].menuItemId).toBe('item-9');
    expect(cart().restaurantId).toBe('rest-b');
    expect(cart().restaurantName).toBe('Bella Italia');
    expect(total()).toBe(300);
  });

  it('does not reset when adding more from the same restaurant', () => {
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_A, BREAD);

    expect(cart().items).toHaveLength(2);
    expect(cart().restaurantId).toBe('rest-a');
  });

  // An item id can repeat across restaurants, so the reset must key off the
  // restaurant, not off whether the item looks familiar.
  it('resets even when the new restaurant reuses the same item id', () => {
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_B, { ...PIZZA, price: 999 });

    expect(cart().items).toHaveLength(1);
    expect(cart().items[0].price).toBe(999);
    expect(cart().restaurantId).toBe('rest-b');
  });
});

describe('changing quantities', () => {
  beforeEach(() => {
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_A, BREAD);
  });

  it('sets an explicit quantity', () => {
    cart().updateQuantity('item-1', 4);

    expect(cart().items.find((i) => i.menuItemId === 'item-1')?.quantity).toBe(4);
    expect(total()).toBe(4 * 250 + 120);
  });

  // The quantity stepper decrements to zero; that has to mean "remove" rather
  // than leaving a zero-quantity line in the order.
  it.each([0, -1, -100])('removes the item when the quantity becomes %i', (quantity) => {
    cart().updateQuantity('item-1', quantity);

    expect(cart().items.map((i) => i.menuItemId)).toEqual(['item-2']);
  });

  it('leaves other items alone', () => {
    cart().updateQuantity('item-1', 7);

    expect(cart().items.find((i) => i.menuItemId === 'item-2')?.quantity).toBe(1);
  });

  it('ignores an unknown item id', () => {
    cart().updateQuantity('not-in-cart', 5);

    expect(cart().items).toHaveLength(2);
    expect(total()).toBe(370);
  });
});

describe('removing and clearing', () => {
  beforeEach(() => {
    cart().addItem(...REST_A, PIZZA);
    cart().addItem(...REST_A, BREAD);
  });

  it('removes one item', () => {
    cart().removeItem('item-1');

    expect(cart().items.map((i) => i.menuItemId)).toEqual(['item-2']);
  });

  it('ignores removing something that is not there', () => {
    cart().removeItem('nope');

    expect(cart().items).toHaveLength(2);
  });

  // After checkout the restaurant has to be forgotten too, or the next add
  // from a different restaurant would wrongly look like a switch.
  it('clear empties the items and forgets the restaurant', () => {
    cart().clear();

    expect(cart().items).toEqual([]);
    expect(cart().restaurantId).toBeNull();
    expect(cart().restaurantName).toBeNull();
  });

  it('accepts an add from any restaurant after clearing', () => {
    cart().clear();
    cart().addItem(...REST_B, BREAD);

    expect(cart().items).toHaveLength(1);
    expect(cart().restaurantId).toBe('rest-b');
  });

  // Removing the last item by hand leaves restaurantId set. Adding from a
  // different restaurant then still has to start a clean cart, not append.
  it('still switches correctly after the last item is removed individually', () => {
    cart().removeItem('item-1');
    cart().removeItem('item-2');
    expect(cart().items).toEqual([]);

    cart().addItem(...REST_B, BREAD);

    expect(cart().items).toHaveLength(1);
    expect(cart().restaurantId).toBe('rest-b');
  });
});

describe('totals', () => {
  it('multiplies price by quantity across several lines', () => {
    cart().addItem(...REST_A, PIZZA);
    cart().updateQuantity('item-1', 3);
    cart().addItem(...REST_A, BREAD);
    cart().updateQuantity('item-2', 2);

    expect(total()).toBe(3 * 250 + 2 * 120);
  });

  it('handles a free item without breaking the total', () => {
    cart().addItem(...REST_A, { menuItemId: 'free-1', name: 'Complimentary Water', price: 0 });

    expect(total()).toBe(0);
    expect(cart().items).toHaveLength(1);
  });

  it('counts the header badge as the sum of quantities, not of lines', () => {
    cart().addItem(...REST_A, PIZZA);
    cart().updateQuantity('item-1', 5);
    cart().addItem(...REST_A, BREAD);

    const badge = cart().items.reduce((sum, i) => sum + i.quantity, 0);
    expect(badge).toBe(6);
  });

  // Prices come from the menu as rupees, and 0.1-style float error would show
  // up as a mismatch against the server's own total at checkout.
  it('keeps decimal prices accurate enough to match the server total', () => {
    cart().addItem(...REST_A, { menuItemId: 'd-1', name: 'Chai', price: 10.1 });
    cart().updateQuantity('d-1', 3);

    expect(total()).toBeCloseTo(30.3, 2);
  });
});
