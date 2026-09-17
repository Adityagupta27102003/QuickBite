import { FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  FlaskConical,
  Loader2,
  Lock,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { PaymentMethod, PaymentRecordStatus } from '@quickbite/shared';
import { getOrder } from '../api/orders';
import { getPaymentForOrder, getTestInstruments, payForOrder, PayInput } from '../api/payments';
import { ApiError } from '../api/client';
import { useCountdown, formatCountdown } from '../hooks/useCountdown';
import { describePayment, isPayable } from '../components/PaymentStatus';
import { Button, Card, EmptyState, ErrorBanner, Field, Input, PageLoader } from '../components/ui';
import { Payment } from '../types';

/** "4111111111111111" -> "4111 1111 1111 1111", capped at 19 digits. */
function formatCardNumber(value: string): string {
  return value
    .replace(/\D/g, '')
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** Inserts the slash as the customer types: "1230" -> "12/30". */
function formatExpiry(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

/** An expiry a few years out, so "use this test card" never fills in a dead card. */
function futureExpiry(): string {
  return `12/${String((new Date().getFullYear() + 3) % 100).padStart(2, '0')}`;
}

function ResultPanel({
  icon,
  tone,
  title,
  message,
  orderId,
}: {
  icon: React.ReactNode;
  tone: string;
  title: string;
  message: string;
  orderId: string;
}) {
  return (
    <Card className="mx-auto max-w-lg p-8 text-center">
      <span className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${tone}`}>{icon}</span>
      <h1 className="mt-4 text-2xl font-extrabold text-ink-900">{title}</h1>
      <p className="mt-2 text-sm text-ink-500">{message}</p>
      <Link to={`/orders/${orderId}`} className="mt-6 inline-block">
        <Button>View order</Button>
      </Link>
    </Card>
  );
}

export function PaymentPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();

  const { data: order } = useQuery({ queryKey: ['orders', id], queryFn: () => getOrder(id) });

  // The payment record is created from the order.placed event, so straight
  // after checkout it can take a moment to exist. Keep asking on a 404.
  const {
    data: payment,
    isLoading,
    error: loadError,
  } = useQuery({
    queryKey: ['payments', id],
    queryFn: () => getPaymentForOrder(id),
    retry: (count, err) => err instanceof ApiError && err.status === 404 && count < 20,
    retryDelay: 600,
    // While a charge is confirming, poll rather than wait for the socket.
    refetchInterval: (query) => (query.state.data?.status === PaymentRecordStatus.PROCESSING ? 1500 : false),
  });

  const { data: instruments } = useQuery({
    queryKey: ['payments', 'test-instruments'],
    queryFn: getTestInstruments,
    staleTime: Infinity,
  });

  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [name, setName] = useState('');
  const [vpa, setVpa] = useState('');

  const remainingMs = useCountdown(payment?.expiresAt);

  const pay = useMutation({
    mutationFn: (input: PayInput) => payForOrder(id, input),
    onSuccess: (updated) => {
      queryClient.setQueryData(['payments', id], updated);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => {
      // A decline comes back with the updated payment (attempts, reason).
      if (err instanceof ApiError && err.data) {
        queryClient.setQueryData(['payments', id], err.data as Payment);
      } else {
        queryClient.invalidateQueries({ queryKey: ['payments', id] });
      }
    },
    onSettled: () => {
      // The CVV must never outlive the attempt it was typed for.
      setCvv('');
    },
  });

  if (isLoading) return <PageLoader />;
  if (!payment) {
    return (
      <EmptyState
        title="We couldn't find this payment"
        subtitle={loadError instanceof ApiError ? loadError.message : 'Try opening the order again.'}
        icon={XCircle}
        action={
          <Link to={`/orders/${id}`}>
            <Button>View order</Button>
          </Link>
        }
      />
    );
  }

  const amount = `₹${payment.amount}`;

  switch (payment.status) {
    case PaymentRecordStatus.CAPTURED:
      return (
        <ResultPanel
          orderId={id}
          tone="bg-green-100 text-green-600"
          icon={<CheckCircle2 className="h-8 w-8" />}
          title="Payment successful"
          message={`${amount} paid with ${describePayment(payment)}. The restaurant has your order.`}
        />
      );
    case PaymentRecordStatus.COD_PENDING:
      return (
        <ResultPanel
          orderId={id}
          tone="bg-ink-100 text-ink-600"
          icon={<CreditCard className="h-7 w-7" />}
          title="Cash on delivery"
          message={`Nothing to pay now - hand ${amount} to your delivery partner.`}
        />
      );
    case PaymentRecordStatus.EXPIRED:
      return (
        <ResultPanel
          orderId={id}
          tone="bg-ink-100 text-ink-600"
          icon={<Clock className="h-7 w-7" />}
          title="Payment window closed"
          message="This order wasn't paid in time, so it was cancelled. You have not been charged."
        />
      );
    case PaymentRecordStatus.REFUNDED:
      return (
        <ResultPanel
          orderId={id}
          tone="bg-purple-100 text-purple-600"
          icon={<CheckCircle2 className="h-7 w-7" />}
          title="Refunded"
          message={`This order was cancelled and ${amount} was refunded to ${describePayment(payment)}.`}
        />
      );
    case PaymentRecordStatus.CANCELLED:
      return (
        <ResultPanel
          orderId={id}
          tone="bg-ink-100 text-ink-600"
          icon={<XCircle className="h-7 w-7" />}
          title="Order cancelled"
          message="This order was cancelled before it was paid. You have not been charged."
        />
      );
    case PaymentRecordStatus.PROCESSING:
      return (
        <ResultPanel
          orderId={id}
          tone="bg-blue-100 text-blue-600"
          icon={<Loader2 className="h-7 w-7 animate-spin" />}
          title="Confirming your payment…"
          message="This usually takes a few seconds. Please don't pay again."
        />
      );
  }

  const isCard = payment.method === PaymentMethod.CARD;
  const windowClosed = remainingMs === 0;
  const canPay = isPayable(payment) && !windowClosed;
  const available = instruments?.filter((i) => i.method === payment.method) ?? [];

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canPay) return;
    pay.mutate(
      isCard
        ? { method: PaymentMethod.CARD, card: { number: cardNumber, expiry, cvv, name: name || undefined } }
        : { method: PaymentMethod.UPI, upi: { vpa } }
    );
  }

  function fillInstrument(value: string) {
    if (isCard) {
      setCardNumber(formatCardNumber(value));
      setExpiry(futureExpiry());
      setCvv('123');
    } else {
      setVpa(value);
    }
  }

  // A decline shows its reason; any other error (409 state change, 400 input)
  // shows the server's message.
  const errorMessage =
    pay.error instanceof ApiError
      ? pay.error.message
      : pay.error
        ? 'Something went wrong. You have not been charged.'
        : payment.status === PaymentRecordStatus.FAILED
          ? payment.failureReason
          : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link
        to={`/orders/${id}`}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-500 transition-colors hover:text-ink-800"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to order
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">Complete your payment</h1>
          <p className="mt-0.5 text-sm text-ink-500">Order #{id.slice(0, 8)}</p>
        </div>
        {!windowClosed ? (
          <span
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-700 ring-1 ring-inset ring-amber-200"
            aria-live="polite"
          >
            <Clock className="h-4 w-4" />
            Pay within {formatCountdown(remainingMs)}
          </span>
        ) : (
          <span className="rounded-full bg-ink-100 px-3 py-1.5 text-sm font-bold text-ink-600">Time's up</span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <form onSubmit={submit} className="space-y-4 lg:col-span-3" noValidate>
          {payment.testMode && (
            <Card className="border border-dashed border-brand-300 bg-brand-50/60 p-4">
              <p className="flex items-center gap-2 text-sm font-bold text-brand-800">
                <FlaskConical className="h-4 w-4" />
                Test mode - no real money moves
              </p>
              <p className="mt-1 text-xs text-brand-900/70">
                Only these test {isCard ? 'cards' : 'UPI IDs'} are accepted. A real {isCard ? 'card' : 'UPI ID'} is
                refused before anything happens.
              </p>
              <ul className="mt-3 space-y-1.5">
                {available.map((instrument) => (
                  <li key={instrument.value} className="flex items-center gap-3 text-sm">
                    <code className="rounded bg-white px-2 py-0.5 font-mono text-xs text-ink-800">{instrument.value}</code>
                    <span className={`text-xs ${instrument.outcome === 'success' ? 'text-green-700' : 'text-red-700'}`}>
                      {instrument.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => fillInstrument(instrument.value)}
                      className="ml-auto text-xs font-bold text-brand-700 hover:text-brand-900"
                    >
                      Use
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-bold text-ink-900">
              {isCard ? <CreditCard className="h-5 w-5 text-brand-600" /> : <Smartphone className="h-5 w-5 text-brand-600" />}
              {isCard ? 'Card details' : 'UPI'}
            </h2>

            {isCard ? (
              <>
                <Field label="Card number">
                  <Input
                    inputMode="numeric"
                    autoComplete="cc-number"
                    placeholder="1234 5678 9012 3456"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                    disabled={!canPay}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Expiry">
                    <Input
                      inputMode="numeric"
                      autoComplete="cc-exp"
                      placeholder="MM/YY"
                      value={expiry}
                      onChange={(e) => setExpiry(formatExpiry(e.target.value))}
                      disabled={!canPay}
                    />
                  </Field>
                  <Field label="CVV">
                    <Input
                      type="password"
                      inputMode="numeric"
                      autoComplete="cc-csc"
                      placeholder="123"
                      maxLength={4}
                      value={cvv}
                      onChange={(e) => setCvv(e.target.value.replace(/\D/g, ''))}
                      disabled={!canPay}
                    />
                  </Field>
                </div>
                <Field label="Name on card" hint="Optional">
                  <Input
                    autoComplete="cc-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={!canPay}
                  />
                </Field>
              </>
            ) : (
              <Field label="UPI ID">
                <Input
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="name@bank"
                  value={vpa}
                  onChange={(e) => setVpa(e.target.value.trim())}
                  disabled={!canPay}
                />
              </Field>
            )}

            {errorMessage && (
              <div className="space-y-1">
                <ErrorBanner message={errorMessage} />
                {payment.status === PaymentRecordStatus.FAILED && (
                  <p className="text-xs text-ink-500">
                    {payment.attemptsRemaining > 0
                      ? `${payment.attemptsRemaining} attempt${payment.attemptsRemaining === 1 ? '' : 's'} left.`
                      : 'No attempts left for this order.'}
                  </p>
                )}
              </div>
            )}

            {windowClosed && (
              <p className="text-sm text-ink-500">
                The payment window has closed. This order will be cancelled and you won't be charged.
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={pay.isPending}
              disabled={
                !canPay || (isCard ? !cardNumber || !expiry || cvv.length < 3 : !vpa)
              }
            >
              <Lock className="h-4 w-4" />
              Pay {amount}
            </Button>
          </Card>
        </form>

        <Card className="h-fit p-5 lg:col-span-2">
          <h2 className="font-bold text-ink-900">Order summary</h2>
          <div className="mt-3 divide-y divide-ink-100 text-sm">
            {order?.items.map((item) => (
              <div key={item.id} className="flex justify-between py-2">
                <span className="text-ink-700">
                  {item.quantity}× {item.name}
                </span>
                <span className="font-semibold text-ink-900">₹{(item.price * item.quantity).toFixed(2)}</span>
              </div>
            ))}
            {order && (
              <div className="flex justify-between py-2 text-ink-600">
                <span>Delivery fee</span>
                <span>{order.delivery_fee === 0 ? 'Free' : `₹${order.delivery_fee}`}</span>
              </div>
            )}
          </div>
          <div className="mt-2 flex justify-between border-t border-ink-200 pt-3 text-base font-extrabold text-ink-900">
            <span>Total</span>
            <span>{amount}</span>
          </div>
        </Card>
      </div>
    </div>
  );
}
