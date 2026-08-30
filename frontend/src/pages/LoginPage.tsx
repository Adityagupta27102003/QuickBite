import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { UtensilsCrossed } from 'lucide-react';
import { login } from '../api/auth';
import { useAuthStore } from '../store/authStore';
import { ApiError } from '../api/client';
import { Button, Input, Field, Card, ErrorBanner } from '../components/ui';
import { AuthHeroPanel } from '../components/illustrations';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();

  const mutation = useMutation({
    mutationFn: () => login(email, password),
    onSuccess: (data) => {
      setSession(data.user, data.accessToken, data.refreshToken);
      navigate('/');
    },
  });

  return (
    <div className="flex min-h-screen bg-neutral-50">
      <AuthHeroPanel />
      <div className="flex w-full items-center justify-center px-4 sm:w-1/2">
        <Card className="w-full max-w-sm p-6">
          <div className="mb-6 flex flex-col items-center gap-2">
            <UtensilsCrossed className="h-8 w-8 text-brand-600" />
            <h1 className="text-xl font-bold">Welcome back</h1>
          </div>

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              mutation.mutate();
            }}
          >
            <Field label="Email">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password">
              <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>

            {mutation.isError && (
              <ErrorBanner message={mutation.error instanceof ApiError ? mutation.error.message : 'Login failed'} />
            )}

            <Button type="submit" className="w-full" loading={mutation.isPending}>
              Log in
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-neutral-500">
            No account?{' '}
            <Link to="/register" className="font-medium text-brand-600 hover:underline">
              Sign up
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
