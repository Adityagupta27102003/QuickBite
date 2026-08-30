import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Soup } from 'lucide-react';
import { getMenu, addMenuItem, deleteMenuItem, updateMenuItem, uploadMenuItemImage } from '../../api/restaurants';
import { Button, Input, Field, Card, Spinner, EmptyState, ErrorBanner, ImageUpload } from '../../components/ui';
import { ApiError, assetUrl } from '../../api/client';

export function RestaurantMenuPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { data: menu, isLoading } = useQuery({ queryKey: ['menu', id], queryFn: () => getMenu(id) });

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState('');

  const addMutation = useMutation({
    mutationFn: () => addMenuItem(id, { name, price: Number(price), category }),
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
      <h1 className="text-xl font-bold">Manage menu</h1>

      <Card className="p-5">
        <h2 className="mb-3 font-semibold">Add menu item</h2>
        <form
          className="grid gap-3 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            addMutation.mutate();
          }}
        >
          <Field label="Name">
            <Input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Category">
            <Input required value={category} onChange={(e) => setCategory(e.target.value)} />
          </Field>
          <Field label="Price">
            <Input
              required
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <Button type="submit" className="w-full" loading={addMutation.isPending}>
              <Plus className="h-4 w-4" />
              Add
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

      {isLoading && (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      )}
      {menu && menu.length === 0 && <EmptyState title="No menu items yet" icon={Soup} />}

      <div className="space-y-2">
        {menu?.map((item) => (
          <Card key={item._id} className="flex items-center justify-between gap-4 p-4">
            <div className="flex items-center gap-3">
              <ImageUpload
                imageUrl={assetUrl(item.imageUrl)}
                size={44}
                uploading={uploadMutation.isPending && uploadMutation.variables?.itemId === item._id}
                onUpload={(file) => uploadMutation.mutate({ itemId: item._id, file })}
              />
              <div>
                <p className="font-medium">{item.name}</p>
                <p className="text-sm text-neutral-500">
                  {item.category} · ₹{item.price}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => toggleAvailability.mutate({ itemId: item._id, isAvailable: !item.isAvailable })}
              >
                {item.isAvailable ? 'Mark unavailable' : 'Mark available'}
              </Button>
              <button className="text-neutral-400 hover:text-red-500" onClick={() => deleteMutation.mutate(item._id)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
