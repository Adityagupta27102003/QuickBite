import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { Search, Star, Clock, Bike, MapPin, SearchX } from 'lucide-react';
import { useLocationStore } from '../store/locationStore';
import { CityChooser } from '../components/LocationPicker';
import { listRestaurants } from '../api/restaurants';
import { Input, Spinner, EmptyState, ErrorBanner, Chip, Button } from '../components/ui';
import { FoodPlaceholder } from '../components/illustrations';
import { ApiError, assetUrl } from '../api/client';
import { Restaurant } from '../types';

const PAGE_SIZE = 12;

function RestaurantCard({ restaurant }: { restaurant: Restaurant }) {
  const cover = restaurant.images[0];
  return (
    <Link to={`/restaurants/${restaurant._id}`} className="group block">
      <article className="h-full overflow-hidden rounded-2xl bg-white shadow-card transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-card-hover">
        <div className="relative aspect-[16/10] overflow-hidden bg-ink-100">
          {cover ? (
            <img
              src={assetUrl(cover)}
              alt={restaurant.name}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <FoodPlaceholder className="h-full w-full" />
          )}

          {/* Rating pill floats over the photo, like the real delivery apps. */}
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-ink-800 shadow-sm backdrop-blur">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {restaurant.ratingCount > 0 ? restaurant.rating.toFixed(1) : 'New'}
            {restaurant.ratingCount > 0 && (
              <span className="font-medium text-ink-400">({restaurant.ratingCount})</span>
            )}
          </span>

          {!restaurant.isOpen && (
            <div className="absolute inset-0 flex items-center justify-center bg-ink-900/55 backdrop-blur-[1px]">
              <span className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-ink-900">Closed</span>
            </div>
          )}
        </div>

        <div className="p-4">
          <h3 className="truncate text-base font-bold text-ink-900">{restaurant.name}</h3>
          <p className="mt-0.5 truncate text-sm text-ink-500">{restaurant.cuisine.join(' · ')}</p>

          <div className="mt-3 flex items-center gap-3 border-t border-ink-100 pt-3 text-xs font-medium text-ink-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {restaurant.avgPreparationTime} min
            </span>
            <span className="inline-flex items-center gap-1">
              <Bike className="h-3.5 w-3.5" />
              {restaurant.deliveryFee === 0 ? 'Free' : `₹${restaurant.deliveryFee}`}
            </span>
            <span className="ml-auto inline-flex items-center gap-1 truncate">
              <MapPin className="h-3.5 w-3.5" />
              {restaurant.address.city}
            </span>
          </div>
        </div>
      </article>
    </Link>
  );
}

export function RestaurantsPage() {
  // Browsing is scoped to the customer's city: restaurants elsewhere cannot
  // deliver to them, so showing those would only offer orders that fail.
  const city = useLocationStore((s) => s.city);
  const [q, setQ] = useState('');
  const [cuisine, setCuisine] = useState<string | null>(null);

  // A cuisine chosen in one city may not exist in the next, and its chip would
  // be gone - leaving a filter with no way to clear it.
  useEffect(() => setCuisine(null), [city]);

  // Separate, long-cached query purely to build the chip list, so the chips
  // stay stable while the (filtered, paginated) results change underneath.
  // Scoped to the city too, so there is never a chip that leads nowhere.
  const { data: chipSource } = useQuery({
    queryKey: ['restaurants', 'cuisine-options', city],
    queryFn: () => listRestaurants({ city: city!, limit: 50 }),
    enabled: !!city,
    staleTime: 5 * 60 * 1000,
  });

  const cuisines = useMemo(() => {
    const set = new Set<string>();
    (chipSource?.data ?? []).forEach((r) => r.cuisine.forEach((c) => set.add(c)));
    return Array.from(set).sort();
  }, [chipSource]);

  // Filtering happens server-side so it composes correctly with pagination -
  // filtering only the already-loaded pages would silently hide matches.
  const { data, isLoading, isError, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['restaurants', { city, q, cuisine }],
    initialPageParam: 1,
    enabled: !!city,
    queryFn: ({ pageParam }) =>
      listRestaurants({
        city: city!,
        q: q || undefined,
        cuisine: cuisine || undefined,
        page: pageParam,
        limit: PAGE_SIZE,
      }),
    getNextPageParam: (lastPage) => (lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined),
  });

  const restaurants = data?.pages.flatMap((p) => p.data) ?? [];
  const total = data?.pages[0]?.total ?? 0;

  if (!city) {
    return (
      <div className="mx-auto max-w-xl space-y-6 py-4">
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
            <MapPin className="h-7 w-7" />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold text-ink-900">Where are you ordering from?</h1>
          <p className="mt-1 text-sm text-ink-500">
            Restaurants only deliver within their own city, so we'll show you the ones that can reach you.
          </p>
        </div>
        <div className="rounded-2xl bg-white p-6 shadow-card">
          <CityChooser />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* ─── Hero ─── */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-brand-600 to-brand-800 px-6 py-10 sm:px-10 sm:py-14">
        <div
          className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-2xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-10 h-64 w-64 rounded-full bg-black/10 blur-2xl"
          aria-hidden
        />
        <div className="relative max-w-xl">
          <h1 className="text-3xl font-extrabold leading-tight text-white sm:text-4xl">
            Great food, delivered fast
          </h1>
          <p className="mt-2 text-sm text-white/80 sm:text-base">
            {total > 0 ? `${total} restaurant${total === 1 ? '' : 's'}` : 'Restaurants'} delivering in {city}.
          </p>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <Input
                className="border-transparent py-3 pl-10 shadow-sm"
                placeholder="Search restaurants or cuisines"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ─── Cuisine filters ─── */}
      {cuisines.length > 0 && (
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <Chip active={cuisine === null} onClick={() => setCuisine(null)}>
            All
          </Chip>
          {cuisines.map((c) => (
            <Chip key={c} active={cuisine === c} onClick={() => setCuisine(c)}>
              {c}
            </Chip>
          ))}
        </div>
      )}

      {/* ─── Results ─── */}
      {isLoading && (
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8" />
        </div>
      )}
      {isError && <ErrorBanner message={error instanceof ApiError ? error.message : 'Failed to load restaurants'} />}

      {!isLoading && restaurants.length === 0 && (
        <EmptyState
          title="No restaurants found"
          subtitle={
            cuisine
              ? `Nothing serving ${cuisine} in ${city} yet`
              : q
                ? `No matches in ${city}. Try a different search.`
                : `No restaurants deliver in ${city} yet. Try another city from the location menu.`
          }
          icon={SearchX}
        />
      )}

      {restaurants.length > 0 && (
        <>
          <div className="grid animate-fade-up gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((r) => (
              <RestaurantCard key={r._id} restaurant={r} />
            ))}
          </div>

          <div className="flex flex-col items-center gap-2 pt-2">
            <p className="text-sm text-ink-400">
              Showing {restaurants.length} of {total}
            </p>
            {hasNextPage && (
              <Button variant="outline" loading={isFetchingNextPage} onClick={() => fetchNextPage()}>
                Load more restaurants
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
