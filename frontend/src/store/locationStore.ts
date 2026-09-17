import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type CitySource = 'gps' | 'manual' | 'address';

interface LocationState {
  /** The city the customer is ordering in; browsing is scoped to it. */
  city: string | null;
  /** How the city was chosen, so an explicit choice is never overwritten by a guess. */
  source: CitySource | null;
  setCity: (city: string, source: CitySource) => void;
  clear: () => void;
}

export const useLocationStore = create<LocationState>()(
  persist(
    (set) => ({
      city: null,
      source: null,
      setCity: (city, source) => set({ city, source }),
      clear: () => set({ city: null, source: null }),
    }),
    { name: 'quickbite-location' }
  )
);
