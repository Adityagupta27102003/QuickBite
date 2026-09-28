import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { UtensilsCrossed } from 'lucide-react';
import { UserRole } from '@quickbite/shared';
import { register } from '../api/auth';
import { useAuthStore } from '../store/authStore';
import { ApiError } from '../api/client';
import { Button, Input, Field, Card, Select, ErrorBanner } from '../components/ui';
import { AuthHeroPanel } from '../components/illustrations';

export function RegisterPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>(UserRole.CUSTOMER);
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const isDriver = role === UserRole.DRIVER;

  const mutation = useMutation({
    mutationFn: () => register({ name, email, password, role, phone: phone.trim() || undefined }),
    onSuccess: (data) => {
      setSession(data.user, data.accessToken, data.refreshToken);
      navigate('/');
    },
  });

  return (
    <div className="flex min-h-screen bg-ink-50">
      <AuthHeroPanel />
      <div className="flex w-full items-center justify-center px-4 sm:w-1/2">
        <Card className="w-full max-w-sm p-6">
          <div className="mb-6 flex flex-col items-center gap-2">
            <UtensilsCrossed className="h-8 w-8 text-brand-600" />
            <h1 className="text-xl font-bold">Create your account</h1>
          </div>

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
            <Field label="Email">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Field label="I am a">
              <Select value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
                <option value={UserRole.CUSTOMER}>Customer</option>
                <option value={UserRole.RESTAURANT_OWNER}>Restaurant Owner</option>
                <option value={UserRole.DRIVER}>Driver</option>
              </Select>
            </Field>
            <Field
              label={isDriver ? 'Mobile number' : 'Mobile number (optional)'}
              hint={isDriver ? 'Shown to the customer while you are delivering their order.' : undefined}
            >
              <Input
                type="tel"
                autoComplete="tel"
                required={isDriver}
                maxLength={20}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </Field>

            {mutation.isError && (
              <ErrorBanner
                message={mutation.error instanceof ApiError ? mutation.error.message : 'Registration failed'}
              />
            )}

            <Button type="submit" className="w-full" loading={mutation.isPending}>
              Sign up
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-ink-500">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-brand-600 hover:underline">
              Log in
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
