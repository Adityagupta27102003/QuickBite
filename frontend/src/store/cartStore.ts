import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface CartItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  /** Kept on the cart item so the cart can show thumbnails without re-fetching the menu. */
  imageUrl?: string;
}

interface CartState {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  addItem: (restaurantId: string, restaurantName: string, item: Omit<CartItem, 'quantity'>) => void;
  removeItem: (menuItemId: string) => void;
  updateQuantity: (menuItemId: string, quantity: number) => void;
  clear: () => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      restaurantId: null,
      restaurantName: null,
      items: [],
      addItem: (restaurantId, restaurantName, item) => {
        const state = get();
        // Items from a different restaurant can't share an order, so switching restaurants resets the cart.
        if (state.restaurantId && state.restaurantId !== restaurantId) {
          set({ restaurantId, restaurantName, items: [{ ...item, quantity: 1 }] });
          return;
        }
        const existing = state.items.find((i) => i.menuItemId === item.menuItemId);
        if (existing) {
          set({
            restaurantId,
            restaurantName,
            items: state.items.map((i) =>
              i.menuItemId === item.menuItemId ? { ...i, quantity: i.quantity + 1 } : i
            ),
          });
        } else {
          set({ restaurantId, restaurantName, items: [...state.items, { ...item, quantity: 1 }] });
        }
      },
      removeItem: (menuItemId) =>
        set((state) => ({ items: state.items.filter((i) => i.menuItemId !== menuItemId) })),
      updateQuantity: (menuItemId, quantity) =>
        set((state) => ({
          items:
            quantity <= 0
              ? state.items.filter((i) => i.menuItemId !== menuItemId)
              : state.items.map((i) => (i.menuItemId === menuItemId ? { ...i, quantity } : i)),
        })),
      clear: () => set({ restaurantId: null, restaurantName: null, items: [] }),
    }),
    { name: 'quickbite-cart' }
  )
);
