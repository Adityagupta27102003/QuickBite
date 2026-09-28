import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { resetPassword } from '../api/auth';
import { ApiError } from '../api/client';
import { Button, Input, Field, Card, ErrorBanner } from '../components/ui';
import { AuthHeroPanel } from '../components/illustrations';

/**
 * The token arrives in the URL fragment (/reset-password#token=...), which the
 * browser never sends to a server. It is read once and then removed from the
 * address bar so it does not linger in history or get copied along with a
 * shared URL.
 */
export function readResetToken(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('token');
}

export function ResetPasswordPage() {
  const [token] = useState(() => {
    const found = readResetToken(window.location.hash);
    if (found) window.history.replaceState(null, '', window.location.pathname);
    return found;
  });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const navigate = useNavigate();

  const mismatch = confirm.length > 0 && password !== confirm;

  const mutation = useMutation({
    mutationFn: () => resetPassword(token!, password),
    onSuccess: () => navigate('/login', { replace: true, state: { passwordChanged: true } }),
  });

  return (
    <div className="flex min-h-screen bg-ink-50">
      <AuthHeroPanel />
      <div className="flex w-full items-center justify-center px-4 sm:w-1/2">
        <Card className="w-full max-w-sm p-6">
          <div className="mb-6 flex flex-col items-center gap-2">
            <KeyRound className="h-8 w-8 text-brand-600" />
            <h1 className="text-xl font-bold">Choose a new password</h1>
          </div>

          {!token ? (
            <div className="space-y-4 text-center">
              <ErrorBanner message="This reset link is incomplete. Open the link from your email again, or request a new one." />
              <Link to="/forgot-password" className="text-sm font-medium text-brand-600 hover:underline">
                Request a new link
              </Link>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!mismatch) mutation.mutate();
              }}
            >
              <Field label="New password" hint="At least 8 characters.">
                <Input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <Field label="Confirm new password">
                <Input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </Field>

              {mismatch && <ErrorBanner message="The two passwords do not match." />}
              {mutation.isError && (
                <ErrorBanner
                  message={mutation.error instanceof ApiError ? mutation.error.message : 'Could not reset password'}
                />
              )}

              <Button type="submit" className="w-full" disabled={mismatch} loading={mutation.isPending}>
                Change password
              </Button>

              {mutation.isError && (
                <p className="text-center text-sm">
                  <Link to="/forgot-password" className="font-medium text-brand-600 hover:underline">
                    Request a new link
                  </Link>
                </p>
              )}
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
