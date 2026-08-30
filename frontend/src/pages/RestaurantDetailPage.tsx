import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Star, Clock, Plus, Soup } from 'lucide-react';
import { getRestaurant, getMenu } from '../api/restaurants';
import { useCartStore } from '../store/cartStore';
import { Card, Button, Spinner, EmptyState } from '../components/ui';
import { FoodPlaceholder, RestaurantHeroPlaceholder } from '../components/illustrations';
import { assetUrl } from '../api/client';
import { MenuItem } from '../types';

export function RestaurantDetailPage() {
  const { id = '' } = useParams();
  const addItem = useCartStore((s) => s.addItem);

  const { data: restaurant, isLoading: loadingRestaurant } = useQuery({
    queryKey: ['restaurant', id],
    queryFn: () => getRestaurant(id),
  });
  const { data: menu, isLoading: loadingMenu } = useQuery({
    queryKey: ['menu', id],
    queryFn: () => getMenu(id),
  });

  if (loadingRestaurant || loadingMenu) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (!restaurant) return <EmptyState title="Restaurant not found" />;

  const grouped = (menu ?? []).reduce<Record<string, MenuItem[]>>((acc, item) => {
    (acc[item.category] ??= []).push(item);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {restaurant.images[0] ? (
        <img
          src={assetUrl(restaurant.images[0])}
          alt=""
          className="h-40 w-full rounded-xl object-cover sm:h-56"
        />
      ) : (
        <RestaurantHeroPlaceholder className="h-40 w-full rounded-xl sm:h-56" />
      )}
      <div>
        <h1 className="text-2xl font-bold">{restaurant.name}</h1>
        <p className="text-neutral-500">
          {restaurant.cuisine.join(', ')} · {restaurant.address.city}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-neutral-600">
          <span className="flex items-center gap-1">
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
            {restaurant.rating.toFixed(1)}
          </span>
          <span className="flex items-center gap-1">
            <Clock className="h-4 w-4" />
            {restaurant.avgPreparationTime} min
          </span>
          <span>Delivery fee ₹{restaurant.deliveryFee}</span>
          {restaurant.minOrderAmount > 0 && <span>Min order ₹{restaurant.minOrderAmount}</span>}
        </div>
        {!restaurant.isOpen && (
          <p className="mt-2 text-sm font-medium text-red-600">This restaurant is currently closed</p>
        )}
      </div>

      {Object.keys(grouped).length === 0 && <EmptyState title="No menu items yet" icon={Soup} />}

      {Object.entries(grouped).map(([category, items]) => (
        <div key={category}>
          <h2 className="mb-2 text-lg font-semibold">{category}</h2>
          <div className="space-y-2">
            {items.map((item) => (
              <Card key={item._id} className="flex items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3">
                  {item.imageUrl ? (
                    <img
                      src={assetUrl(item.imageUrl)}
                      alt=""
                      className="h-14 w-14 flex-shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <FoodPlaceholder className="h-14 w-14 flex-shrink-0 rounded-lg" />
                  )}
                  <div>
                    <p className="font-medium">
                      <span
                        className={`mr-2 inline-block h-2.5 w-2.5 rounded-sm ${item.isVeg ? 'bg-green-500' : 'bg-red-500'}`}
                      />
                      {item.name}
                    </p>
                    {item.description && <p className="text-sm text-neutral-500">{item.description}</p>}
                    <p className="mt-1 text-sm font-medium text-neutral-700">₹{item.price}</p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  disabled={!item.isAvailable || !restaurant.isOpen}
                  onClick={() =>
                    addItem(restaurant._id, restaurant.name, {
                      menuItemId: item._id,
                      name: item.name,
                      price: item.price,
                    })
                  }
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </Card>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
