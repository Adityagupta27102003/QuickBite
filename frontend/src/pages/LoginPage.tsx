import { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, UtensilsCrossed } from 'lucide-react';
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
  // Set by the reset page, so the change is confirmed where it gets used.
  const passwordChanged = (useLocation().state as { passwordChanged?: boolean } | null)?.passwordChanged;

  const mutation = useMutation({
    mutationFn: () => login(email, password),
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
            <h1 className="text-xl font-bold">Welcome back</h1>
          </div>

          {passwordChanged && (
            <p className="mb-4 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              Your password has been changed. Log in with the new one.
            </p>
          )}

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
            <div className="-mt-2 text-right">
              <Link to="/forgot-password" className="text-sm font-medium text-brand-600 hover:underline">
                Forgot password?
              </Link>
            </div>

            {mutation.isError && (
              <ErrorBanner message={mutation.error instanceof ApiError ? mutation.error.message : 'Login failed'} />
            )}

            <Button type="submit" className="w-full" loading={mutation.isPending}>
              Log in
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-ink-500">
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
