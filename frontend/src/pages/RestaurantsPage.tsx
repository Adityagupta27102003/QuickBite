import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, Star, Clock, UtensilsCrossed } from 'lucide-react';
import { listRestaurants } from '../api/restaurants';
import { Input, Card, Spinner, EmptyState, ErrorBanner } from '../components/ui';
import { ApiError, assetUrl } from '../api/client';

export function RestaurantsPage() {
  const [city, setCity] = useState('');
  const [q, setQ] = useState('');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['restaurants', { city, q }],
    queryFn: () => listRestaurants({ city: city || undefined, q: q || undefined }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <Input
            className="pl-9"
            placeholder="Search restaurants or cuisines"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Input className="sm:w-48" placeholder="City" value={city} onChange={(e) => setCity(e.target.value)} />
      </div>

      {isLoading && (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      )}
      {isError && (
        <ErrorBanner message={error instanceof ApiError ? error.message : 'Failed to load restaurants'} />
      )}
      {data && data.data.length === 0 && (
        <EmptyState title="No restaurants found" subtitle="Try a different search or city" />
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.data.map((r) => (
          <Link key={r._id} to={`/restaurants/${r._id}`}>
            <Card className="h-full overflow-hidden transition-shadow hover:shadow-md">
              <div className="h-32 w-full bg-neutral-100">
                {r.images[0] ? (
                  <img src={assetUrl(r.images[0])} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-neutral-300">
                    <UtensilsCrossed className="h-8 w-8" />
                  </div>
                )}
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-neutral-900">{r.name}</h3>
                  {!r.isOpen && (
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500">Closed</span>
                  )}
                </div>
                <p className="mt-1 text-sm text-neutral-500">{r.cuisine.join(', ')}</p>
                <p className="text-sm text-neutral-400">{r.address.city}</p>
                <div className="mt-3 flex items-center gap-4 text-sm text-neutral-600">
                  <span className="flex items-center gap-1">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {r.rating.toFixed(1)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {r.avgPreparationTime} min
                  </span>
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
