import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, ChefHat, UtensilsCrossed, ClipboardList, MapPin } from 'lucide-react';
import { getMyRestaurants, uploadRestaurantImage, updateRestaurant } from '../../api/restaurants';
import { assetUrl } from '../../api/client';
import { Card, Button, PageLoader, EmptyState, ImageUpload } from '../../components/ui';
import { Stars } from '../../components/StarRating';

export function MyRestaurantsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['restaurants', 'mine'], queryFn: getMyRestaurants });

  const uploadMutation = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => uploadRestaurantImage(id, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurants', 'mine'] });
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
    },
  });

  const toggleOpen = useMutation({
    mutationFn: ({ id, isOpen }: { id: string; isOpen: boolean }) => updateRestaurant(id, { isOpen }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurants', 'mine'] });
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
    },
  });

  if (isLoading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">My Restaurants</h1>
          <p className="mt-0.5 text-sm text-ink-500">
            {data?.length ?? 0} restaurant{data?.length === 1 ? '' : 's'} · manage menus and orders
          </p>
        </div>
        <Link to="/owner/restaurants/new">
          <Button>
            <Plus className="h-4 w-4" />
            New restaurant
          </Button>
        </Link>
      </div>

      {(!data || data.length === 0) && (
        <EmptyState
          title="You don't have any restaurants yet"
          subtitle="Create one to start taking orders"
          icon={ChefHat}
          action={
            <Link to="/owner/restaurants/new">
              <Button>Create your first restaurant</Button>
            </Link>
          }
        />
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        {data?.map((r) => (
          <Card key={r._id} className="overflow-hidden">
            <div className="relative h-36 bg-ink-100">
              {r.images[0] ? (
                <img src={assetUrl(r.images[0])} alt={r.name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-50 to-brand-100">
                  <UtensilsCrossed className="h-8 w-8 text-brand-300" />
                </div>
              )}
              <button
                onClick={() => toggleOpen.mutate({ id: r._id, isOpen: !r.isOpen })}
                disabled={toggleOpen.isPending && toggleOpen.variables?.id === r._id}
                title={r.isOpen ? 'Stop taking orders' : 'Start taking orders'}
                className={`absolute right-3 top-3 rounded-full px-3 py-1 text-xs font-bold shadow-sm transition-all hover:scale-105 disabled:opacity-60 ${
                  r.isOpen ? 'bg-green-500 text-white' : 'bg-white text-ink-500'
                }`}
              >
                {toggleOpen.isPending && toggleOpen.variables?.id === r._id
                  ? '…'
                  : r.isOpen
                    ? 'Open'
                    : 'Closed'}
              </button>
            </div>

            <div className="space-y-4 p-4">
              <div>
                <h3 className="font-bold text-ink-900">{r.name}</h3>
                <p className="mt-0.5 flex items-center gap-1 text-sm text-ink-500">
                  <MapPin className="h-3.5 w-3.5" />
                  {r.address.city}
                </p>
                <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-500">
                  <Stars value={r.rating} size={14} />
                  {r.ratingCount > 0 ? (
                    <span>
                      {r.rating.toFixed(1)} · {r.ratingCount} review{r.ratingCount === 1 ? '' : 's'}
                    </span>
                  ) : (
                    <span>No reviews yet</span>
                  )}
                </p>
              </div>

              <ImageUpload
                size={44}
                imageUrl={assetUrl(r.images[0])}
                uploading={uploadMutation.isPending && uploadMutation.variables?.id === r._id}
                onUpload={(file) => uploadMutation.mutate({ id: r._id, file })}
              />

              <div className="flex gap-2 border-t border-ink-100 pt-3">
                <Link to={`/owner/restaurants/${r._id}/menu`} className="flex-1">
                  <Button variant="outline" size="sm" className="w-full">
                    <UtensilsCrossed className="h-4 w-4" />
                    Menu
                  </Button>
                </Link>
                <Link to={`/owner/restaurants/${r._id}/orders`} className="flex-1">
                  <Button variant="outline" size="sm" className="w-full">
                    <ClipboardList className="h-4 w-4" />
                    Orders
                  </Button>
                </Link>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
