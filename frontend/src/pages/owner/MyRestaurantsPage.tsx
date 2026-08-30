import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { getMyRestaurants } from '../../api/restaurants';
import { Card, Button, Spinner, EmptyState } from '../../components/ui';

export function MyRestaurantsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['restaurants', 'mine'], queryFn: getMyRestaurants });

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

      {(!data || data.length === 0) && <EmptyState title="You don't have any restaurants yet" />}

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
