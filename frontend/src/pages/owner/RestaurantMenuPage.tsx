import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Soup, ArrowLeft } from 'lucide-react';
import { getMenu, addMenuItem, deleteMenuItem, updateMenuItem, uploadMenuItemImage } from '../../api/restaurants';
import {
  Button,
  Input,
  Field,
  Card,
  PageLoader,
  EmptyState,
  ErrorBanner,
  ImageUpload,
  Select,
} from '../../components/ui';
import { ApiError, assetUrl } from '../../api/client';

export function RestaurantMenuPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { data: menu, isLoading } = useQuery({ queryKey: ['menu', id], queryFn: () => getMenu(id) });

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState('');
  const [isVeg, setIsVeg] = useState('true');

  const addMutation = useMutation({
    mutationFn: () => addMenuItem(id, { name, price: Number(price), category, isVeg: isVeg === 'true' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['menu', id] });
      setName('');
      setPrice('');
      setCategory('');
    },
  });

  const toggleAvailability = useMutation({
    mutationFn: ({ itemId, isAvailable }: { itemId: string; isAvailable: boolean }) =>
      updateMenuItem(id, itemId, { isAvailable }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['menu', id] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (itemId: string) => deleteMenuItem(id, itemId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['menu', id] }),
  });

  const uploadMutation = useMutation({
    mutationFn: ({ itemId, file }: { itemId: string; file: File }) => uploadMenuItemImage(id, itemId, file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['menu', id] }),
  });

  return (
    <div className="space-y-6">
      <Link
        to="/owner/restaurants"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-500 transition-colors hover:text-ink-800"
      >
        <ArrowLeft className="h-4 w-4" />
        My Restaurants
      </Link>

      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">Manage menu</h1>
        <p className="mt-0.5 text-sm text-ink-500">{menu?.length ?? 0} items on this menu</p>
      </div>

      {/* ─── Add item ─── */}
      <Card className="p-5">
        <h2 className="mb-4 font-bold text-ink-900">Add a menu item</h2>
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault();
            addMutation.mutate();
          }}
        >
          <Field label="Name">
            <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Paneer Tikka" />
          </Field>
          <Field label="Category">
            <Input required value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Starters" />
          </Field>
          <Field label="Price">
            <Input
              required
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="260"
            />
          </Field>
          <Field label="Type">
            <Select value={isVeg} onChange={(e) => setIsVeg(e.target.value)}>
              <option value="true">Vegetarian</option>
              <option value="false">Non-veg</option>
            </Select>
          </Field>
          <div className="flex items-end">
            <Button type="submit" className="w-full" loading={addMutation.isPending}>
              <Plus className="h-4 w-4" />
              Add item
            </Button>
          </div>
        </form>
        {addMutation.isError && (
          <div className="mt-3">
            <ErrorBanner
              message={addMutation.error instanceof ApiError ? addMutation.error.message : 'Could not add item'}
            />
          </div>
        )}
      </Card>

      {/* ─── Existing items ─── */}
      {isLoading && <PageLoader />}
      {menu && menu.length === 0 && (
        <EmptyState title="No menu items yet" subtitle="Add your first dish above" icon={Soup} />
      )}

      <div className="space-y-3">
        {menu?.map((item) => (
          <Card key={item._id} className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex min-w-0 items-center gap-4">
              <ImageUpload
                size={52}
                imageUrl={assetUrl(item.imageUrl)}
                uploading={uploadMutation.isPending && uploadMutation.variables?.itemId === item._id}
                onUpload={(file) => uploadMutation.mutate({ itemId: item._id, file })}
              />
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-bold text-ink-900">
                  <span
                    className={`inline-block h-3 w-3 shrink-0 rounded-sm border-2 ${
                      item.isVeg ? 'border-green-600' : 'border-red-600'
                    }`}
                  >
                    <span
                      className={`block h-full w-full scale-50 rounded-full ${
                        item.isVeg ? 'bg-green-600' : 'bg-red-600'
                      }`}
                    />
                  </span>
                  <span className="truncate">{item.name}</span>
                </p>
                <p className="text-sm text-ink-500">
                  {item.category} · ₹{item.price}
                  {!item.isAvailable && <span className="ml-2 font-semibold text-red-600">Unavailable</span>}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                loading={toggleAvailability.isPending && toggleAvailability.variables?.itemId === item._id}
                onClick={() => toggleAvailability.mutate({ itemId: item._id, isAvailable: !item.isAvailable })}
              >
                {item.isAvailable ? 'Mark unavailable' : 'Mark available'}
              </Button>
              <button
                className="rounded-lg p-2 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                onClick={() => deleteMutation.mutate(item._id)}
                aria-label={`Delete ${item.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
