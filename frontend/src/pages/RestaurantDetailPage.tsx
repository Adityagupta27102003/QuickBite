import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Star, Clock, Plus, Soup, Bike, MapPin, ShoppingBag, MapPinOff } from 'lucide-react';
import { useLocationStore } from '../store/locationStore';
import { useSwitchCity } from '../components/LocationPicker';
import { sameCity } from '../utils/geo';
import { getRestaurant, getMenu } from '../api/restaurants';
import { useCartStore } from '../store/cartStore';
import { Button, PageLoader, EmptyState, Chip } from '../components/ui';
import { FoodPlaceholder, RestaurantHeroPlaceholder } from '../components/illustrations';
import { RestaurantReviews } from '../components/RestaurantReviews';
import { assetUrl } from '../api/client';
import { MenuItem } from '../types';
import { useState } from 'react';

function MenuItemRow({
  item,
  disabled,
  onAdd,
}: {
  item: MenuItem;
  disabled: boolean;
  onAdd: () => void;
}) {
  return (
    <div className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-card transition-shadow hover:shadow-card-hover">
      {item.imageUrl ? (
        <img
          src={assetUrl(item.imageUrl)}
          alt={item.name}
          loading="lazy"
          className="h-20 w-20 shrink-0 rounded-xl object-cover"
        />
      ) : (
        <FoodPlaceholder className="h-20 w-20 shrink-0 rounded-xl" />
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block h-3 w-3 shrink-0 rounded-sm border-2 ${
              item.isVeg ? 'border-green-600' : 'border-red-600'
            }`}
            title={item.isVeg ? 'Vegetarian' : 'Non-vegetarian'}
          >
            <span
              className={`block h-full w-full scale-50 rounded-full ${
                item.isVeg ? 'bg-green-600' : 'bg-red-600'
              }`}
            />
          </span>
          <h3 className="truncate font-bold text-ink-900">{item.name}</h3>
        </div>
        {item.description && <p className="mt-0.5 line-clamp-2 text-sm text-ink-500">{item.description}</p>}
        <p className="mt-1.5 font-bold text-ink-900">₹{item.price}</p>
        {!item.isAvailable && (
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-red-600">Unavailable</p>
        )}
      </div>

      <Button variant="outline" size="sm" disabled={disabled} onClick={onAdd} className="shrink-0">
        <Plus className="h-4 w-4" />
        Add
      </Button>
    </div>
  );
}

export function RestaurantDetailPage() {
  const { id = '' } = useParams();
  const addItem = useCartStore((s) => s.addItem);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const city = useLocationStore((s) => s.city);
  const { switchTo, wouldClearCart } = useSwitchCity();

  const { data: restaurant, isLoading: loadingRestaurant } = useQuery({
    queryKey: ['restaurant', id],
    queryFn: () => getRestaurant(id),
  });
  const { data: menu, isLoading: loadingMenu } = useQuery({
    queryKey: ['menu', id],
    queryFn: () => getMenu(id),
  });

  if (loadingRestaurant || loadingMenu) return <PageLoader />;
  if (!restaurant) return <EmptyState title="Restaurant not found" />;

  const grouped = (menu ?? []).reduce<Record<string, MenuItem[]>>((acc, item) => {
    (acc[item.category] ??= []).push(item);
    return acc;
  }, {});
  const categories = Object.keys(grouped);
  const shownCategories = activeCategory ? [activeCategory] : categories;
  const cover = restaurant.images[0];
  // A deep link or an old tab can land here from another city. The page stays
  // readable, but ordering is blocked: the restaurant cannot deliver there.
  const outOfArea = !!city && !sameCity(restaurant.address.city, city);

  return (
    <div className="space-y-8">
      {/* ─── Hero banner ─── */}
      <section className="relative overflow-hidden rounded-3xl">
        <div className="relative h-52 sm:h-72">
          {cover ? (
            <img src={assetUrl(cover)} alt={restaurant.name} className="h-full w-full object-cover" />
          ) : (
            <RestaurantHeroPlaceholder className="h-full w-full" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-ink-900/90 via-ink-900/35 to-transparent" />
        </div>

        <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            {restaurant.cuisine.map((c) => (
              <span
                key={c}
                className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold text-white backdrop-blur"
              >
                {c}
              </span>
            ))}
            {!restaurant.isOpen && (
              <span className="rounded-full bg-red-500 px-2.5 py-0.5 text-xs font-bold text-white">Closed now</span>
            )}
          </div>

          <h1 className="mt-2 text-2xl font-extrabold text-white sm:text-4xl">{restaurant.name}</h1>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm font-medium text-white/90">
            <span className="inline-flex items-center gap-1.5">
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
              {restaurant.ratingCount > 0 ? restaurant.rating.toFixed(1) : 'New'}
              {restaurant.ratingCount > 0 && (
                <span className="text-white/70">({restaurant.ratingCount})</span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" />
              {restaurant.avgPreparationTime} min
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Bike className="h-4 w-4" />
              {restaurant.deliveryFee === 0 ? 'Free delivery' : `₹${restaurant.deliveryFee} delivery`}
            </span>
            {restaurant.minOrderAmount > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <ShoppingBag className="h-4 w-4" />
                Min ₹{restaurant.minOrderAmount}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-4 w-4" />
              {restaurant.address.street}, {restaurant.address.city}
            </span>
          </div>
        </div>
      </section>

      {outOfArea && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center"
        >
          <MapPinOff className="h-5 w-5 shrink-0 text-amber-600" />
          <p className="flex-1 text-sm text-amber-900">
            <strong>{restaurant.name}</strong> is in {restaurant.address.city} and can't deliver to {city}.
            Switch city to order from it.
          </p>
          <Button size="sm" variant="outline" onClick={() => switchTo(restaurant.address.city, 'manual')}>
            {wouldClearCart(restaurant.address.city)
              ? `Switch to ${restaurant.address.city} (empties cart)`
              : `Switch to ${restaurant.address.city}`}
          </Button>
        </div>
      )}

      {/* ─── Category filter ─── */}
      {categories.length > 1 && (
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          <Chip active={activeCategory === null} onClick={() => setActiveCategory(null)}>
            Full menu
          </Chip>
          {categories.map((c) => (
            <Chip key={c} active={activeCategory === c} onClick={() => setActiveCategory(c)}>
              {c}
            </Chip>
          ))}
        </div>
      )}

      {/* ─── Menu ─── */}
      {categories.length === 0 && <EmptyState title="No menu items yet" icon={Soup} />}

      {shownCategories.map((category) => (
        <section key={category}>
          <h2 className="mb-3 flex items-baseline gap-2 text-lg font-bold text-ink-900">
            {category}
            <span className="text-sm font-medium text-ink-400">{grouped[category].length}</span>
          </h2>
          <div className="space-y-3">
            {grouped[category].map((item) => (
              <MenuItemRow
                key={item._id}
                item={item}
                disabled={!item.isAvailable || !restaurant.isOpen || outOfArea}
                onAdd={() =>
                  addItem(restaurant._id, restaurant.name, {
                    menuItemId: item._id,
                    name: item.name,
                    price: item.price,
                    imageUrl: item.imageUrl,
                  })
                }
              />
            ))}
          </div>
        </section>
      ))}

      {/* ─── Reviews ─── */}
      <div className="border-t border-ink-100 pt-8">
        <RestaurantReviews restaurantId={restaurant._id} />
      </div>
    </div>
  );
}
