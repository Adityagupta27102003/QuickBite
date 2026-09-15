import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { MapPin, Plus, Star, Trash2, User, Check } from 'lucide-react';
import { UserRole } from '@quickbite/shared';
import { getProfile, updateProfile } from '../api/auth';
import { getAddresses, addAddress, setDefaultAddress, deleteAddress } from '../api/addresses';
import { useAuthStore } from '../store/authStore';
import { ApiError } from '../api/client';
import {
  Button,
  Card,
  ErrorBanner,
  Field,
  Input,
  PageLoader,
  Select,
  SectionHeader,
  Spinner,
} from '../components/ui';

const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.CUSTOMER]: 'Customer',
  [UserRole.RESTAURANT_OWNER]: 'Restaurant partner',
  [UserRole.DRIVER]: 'Delivery partner',
};

function ProfileDetails() {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const { data: profile, isLoading } = useQuery({ queryKey: ['profile'], queryFn: getProfile });

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const mutation = useMutation({
    mutationFn: () => updateProfile({ name: name.trim(), phone: phone.trim() || undefined }),
    onSuccess: () => {
      // The header reads the name from the auth store, so keep it in step with
      // what the server now holds.
      setUser({ name: name.trim() });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      setEditing(false);
    },
  });

  if (isLoading) return <PageLoader />;
  if (!profile) return null;

  function startEditing() {
    setName(profile!.name);
    setPhone(profile!.phone ?? '');
    setEditing(true);
  }

  return (
    <Card className="p-6">
      <div className="flex items-start gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-xl font-extrabold text-brand-700">
          {profile.name.charAt(0).toUpperCase()}
        </span>

        {editing ? (
          <div className="min-w-0 flex-1 space-y-4">
            <Field label="Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Phone" hint="Used by your delivery partner to reach you">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
            </Field>

            {mutation.isError && (
              <ErrorBanner
                message={mutation.error instanceof ApiError ? mutation.error.message : 'Could not save changes'}
              />
            )}

            <div className="flex gap-2">
              <Button
                size="sm"
                loading={mutation.isPending}
                disabled={name.trim().length < 2}
                onClick={() => mutation.mutate()}
              >
                Save changes
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-extrabold text-ink-900">{profile.name}</h2>
            <p className="truncate text-sm text-ink-500">{profile.email}</p>
            <p className="mt-1 text-sm text-ink-500">{profile.phone || 'No phone number added'}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-ink-100 px-2.5 py-1 text-ink-700">{ROLE_LABELS[profile.role]}</span>
              <span className="text-ink-400">
                Member since {new Date(profile.created_at).toLocaleDateString()}
              </span>
            </div>
          </div>
        )}

        {!editing && (
          <Button size="sm" variant="outline" onClick={startEditing}>
            Edit
          </Button>
        )}
      </div>
    </Card>
  );
}

function AddressBook() {
  const queryClient = useQueryClient();
  const { data: addresses, isLoading } = useQuery({ queryKey: ['addresses'], queryFn: getAddresses });

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ label: 'home', street: '', city: '', state: '', pincode: '' });

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ['addresses'] });
  }

  const create = useMutation({
    mutationFn: () =>
      addAddress({
        label: form.label,
        street: form.street.trim(),
        city: form.city.trim(),
        state: form.state.trim() || undefined,
        pincode: form.pincode.trim(),
        // The first address saved becomes the default, so checkout has
        // something pre-selected without the user having to think about it.
        is_default: (addresses?.length ?? 0) === 0,
      }),
    onSuccess: () => {
      refresh();
      setForm({ label: 'home', street: '', city: '', state: '', pincode: '' });
      setAdding(false);
    },
  });

  const makeDefault = useMutation({ mutationFn: setDefaultAddress, onSuccess: refresh });
  const remove = useMutation({ mutationFn: deleteAddress, onSuccess: refresh });

  const formValid = form.street.trim() && form.city.trim() && form.pincode.trim();

  return (
    <section>
      <SectionHeader
        title="Saved addresses"
        subtitle="Pick one at checkout instead of typing it again"
        action={
          !adding && (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" />
              Add address
            </Button>
          )
        }
      />

      {adding && (
        <Card className="mb-4 space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Label">
              <Select value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })}>
                <option value="home">Home</option>
                <option value="work">Work</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Street address">
              <Input
                value={form.street}
                onChange={(e) => setForm({ ...form, street: e.target.value })}
                placeholder="Flat 402, 12 MG Road"
              />
            </Field>
            <Field label="City">
              <Input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Pune"
              />
            </Field>
            <Field label="Pincode">
              <Input
                value={form.pincode}
                onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                placeholder="411001"
              />
            </Field>
          </div>

          {create.isError && (
            <ErrorBanner
              message={create.error instanceof ApiError ? create.error.message : 'Could not save address'}
            />
          )}

          <div className="flex gap-2">
            <Button size="sm" loading={create.isPending} disabled={!formValid} onClick={() => create.mutate()}>
              Save address
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      )}

      {isLoading && (
        <div className="flex justify-center py-8">
          <Spinner className="h-6 w-6" />
        </div>
      )}

      {!isLoading && (addresses?.length ?? 0) === 0 && !adding && (
        <Card className="flex items-center gap-3 p-5 text-sm text-ink-500">
          <MapPin className="h-5 w-5 shrink-0 text-ink-300" />
          No saved addresses yet.
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {addresses?.map((a) => (
          <Card key={a.id} className="flex flex-col gap-3 p-5">
            <div>
              <p className="flex items-center gap-2 text-sm font-bold capitalize text-ink-900">
                {a.label}
                {a.is_default && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-brand-700">
                    <Check className="h-3 w-3" />
                    Default
                  </span>
                )}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-600">
                {a.street}
                <br />
                {a.city}
                {a.state ? `, ${a.state}` : ''} {a.pincode}
              </p>
            </div>

            <div className="mt-auto flex gap-2 border-t border-ink-100 pt-3">
              {!a.is_default && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={makeDefault.isPending && makeDefault.variables === a.id}
                  onClick={() => makeDefault.mutate(a.id)}
                >
                  <Star className="h-3.5 w-3.5" />
                  Set default
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto text-red-600 hover:bg-red-50"
                loading={remove.isPending && remove.variables === a.id}
                onClick={() => remove.mutate(a.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}

export function ProfilePage() {
  const role = useAuthStore((s) => s.user?.role);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="flex items-center gap-2">
        <User className="h-5 w-5 text-brand-600" />
        <h1 className="text-2xl font-extrabold text-ink-900">Your account</h1>
      </div>

      <ProfileDetails />

      {/* Only customers order, so only they need an address book. */}
      {role === UserRole.CUSTOMER && <AddressBook />}
    </div>
  );
}
