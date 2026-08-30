import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, ChefHat } from 'lucide-react';
import { getMyRestaurants, uploadRestaurantImage } from '../../api/restaurants';
import { assetUrl } from '../../api/client';
import { Card, Button, Spinner, EmptyState, ImageUpload } from '../../components/ui';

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

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">My Restaurants</h1>
        <Link to="/owner/restaurants/new">
          <Button>
            <Plus className="h-4 w-4" />
            New restaurant
          </Button>
        </Link>
      </div>

      {(!data || data.length === 0) && (
        <EmptyState title="You don't have any restaurants yet" icon={ChefHat} />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {data?.map((r) => (
          <Card key={r._id} className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-semibold">{r.name}</h3>
                <p className="text-sm text-neutral-500">{r.address.city}</p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  r.isOpen ? 'bg-green-100 text-green-700' : 'bg-neutral-100 text-neutral-500'
                }`}
              >
                {r.isOpen ? 'Open' : 'Closed'}
              </span>
            </div>

            <div className="mt-3">
              <ImageUpload
                imageUrl={assetUrl(r.images[0])}
                uploading={uploadMutation.isPending && uploadMutation.variables?.id === r._id}
                onUpload={(file) => uploadMutation.mutate({ id: r._id, file })}
              />
            </div>

            <div className="mt-3 flex gap-2">
              <Link to={`/owner/restaurants/${r._id}/menu`}>
                <Button variant="secondary">Manage menu</Button>
              </Link>
              <Link to={`/owner/restaurants/${r._id}/orders`}>
                <Button variant="secondary">Orders</Button>
              </Link>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
