import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { KeyRound, MailCheck } from 'lucide-react';
import { forgotPassword } from '../api/auth';
import { ApiError } from '../api/client';
import { Button, Input, Field, Card, ErrorBanner } from '../components/ui';
import { AuthHeroPanel } from '../components/illustrations';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');

  const mutation = useMutation({ mutationFn: () => forgotPassword(email) });

  return (
    <div className="flex min-h-screen bg-ink-50">
      <AuthHeroPanel />
      <div className="flex w-full items-center justify-center px-4 sm:w-1/2">
        <Card className="w-full max-w-sm p-6">
          {mutation.isSuccess ? (
            <div className="flex flex-col items-center gap-3 text-center">
              <MailCheck className="h-8 w-8 text-emerald-600" />
              <h1 className="text-xl font-bold">Check your email</h1>
              {/* Worded to be true whether or not the address has an account. */}
              <p className="text-sm text-ink-600">
                If an account exists for <span className="font-semibold">{email}</span>, we have sent it a
                link to reset the password. The link works for 30 minutes.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-6 flex flex-col items-center gap-2 text-center">
                <KeyRound className="h-8 w-8 text-brand-600" />
                <h1 className="text-xl font-bold">Forgot your password?</h1>
                <p className="text-sm text-ink-500">Enter your email and we'll send you a reset link.</p>
              </div>

              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  mutation.mutate();
                }}
              >
                <Field label="Email">
                  <Input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>

                {mutation.isError && (
                  <ErrorBanner
                    message={mutation.error instanceof ApiError ? mutation.error.message : 'Something went wrong'}
                  />
                )}

                <Button type="submit" className="w-full" loading={mutation.isPending}>
                  Send reset link
                </Button>
              </form>
            </>
          )}

          <p className="mt-4 text-center text-sm text-ink-500">
            <Link to="/login" className="font-medium text-brand-600 hover:underline">
              Back to log in
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
