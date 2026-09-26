import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LatLng } from '@quickbite/shared';
import { createRestaurant } from '../../api/restaurants';
import { Button, Input, Field, Card, ErrorBanner } from '../../components/ui';
import { PointPicker } from '../../components/PointPicker';
import { ApiError } from '../../api/client';

export function CreateRestaurantPage() {
  const [name, setName] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  // The start of every delivery route from this restaurant. Without it a
  // customer's map begins at the city centre instead of the kitchen.
  const [point, setPoint] = useState<LatLng | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () =>
      createRestaurant({
        name,
        cuisine: cuisine
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        address: { street, city, pincode, ...(point ?? {}) },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurants', 'mine'] });
      navigate('/owner/restaurants');
    },
  });

  return (
    <Card className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-xl font-bold">New restaurant</h1>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <Field label="Name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Cuisine (comma separated)">
          <Input
            required
            placeholder="Italian, Fast Food"
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
          />
        </Field>
        <Field label="Street">
          <Input required value={street} onChange={(e) => setStreet(e.target.value)} />
        </Field>
        <Field label="City">
          <Input required value={city} onChange={(e) => setCity(e.target.value)} />
        </Field>
        <Field label="Pincode">
          <Input required value={pincode} onChange={(e) => setPincode(e.target.value)} />
        </Field>

        <PointPicker
          value={point}
          onChange={setPoint}
          city={city}
          label="Pin the restaurant on the map"
          hint="Optional, but it is where every delivery from here starts on the customer's map."
        />

        {mutation.isError && (
          <ErrorBanner
            message={mutation.error instanceof ApiError ? mutation.error.message : 'Could not create restaurant'}
          />
        )}

        <Button type="submit" className="w-full" loading={mutation.isPending}>
          Create restaurant
        </Button>
      </form>
    </Card>
  );
}
