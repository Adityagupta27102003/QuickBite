import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PaymentMethod, PaymentRecordStatus } from '@quickbite/shared';
import { CityChooser } from '../src/components/LocationPicker';
import { useLocationStore } from '../src/store/locationStore';
import { useCartStore } from '../src/store/cartStore';
import { describePayment, isPayable } from '../src/components/PaymentStatus';
import { Payment } from '../src/types';

vi.mock('../src/api/restaurants', () => ({
  getCities: vi.fn().mockResolvedValue([
    { key: 'mumbai', name: 'Mumbai', restaurantCount: 7, openCount: 7, lat: 19.076, lng: 72.8777 },
    { key: 'pune', name: 'Pune', restaurantCount: 7, openCount: 7, lat: 18.5204, lng: 73.8567 },
  ]),
}));

type GeoSuccess = (position: { coords: { latitude: number; longitude: number } }) => void;
type GeoFailure = (error: { code: number; PERMISSION_DENIED: number }) => void;

/** Replaces navigator.geolocation with one that answers the way a test wants. */
function mockGeolocation(answer: (ok: GeoSuccess, fail: GeoFailure) => void) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: vi.fn((ok: GeoSuccess, fail: GeoFailure) => answer(ok, fail)) },
  });
}

function renderChooser(onChosen = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CityChooser onChosen={onChosen} />
    </QueryClientProvider>
  );
  return onChosen;
}

beforeEach(() => {
  useLocationStore.setState({ city: null, source: null });
  useCartStore.setState({ restaurantId: null, restaurantName: null, items: [] });
});

afterEach(() => {
  // @ts-expect-error - remove the per-test stub
  delete navigator.geolocation;
});

describe('choosing a city', () => {
  it('lists the served cities with their restaurant counts', async () => {
    renderChooser();

    expect(await screen.findByRole('button', { name: /Pune/ })).toHaveTextContent('7 restaurants');
    expect(screen.getByRole('button', { name: /Mumbai/ })).toBeInTheDocument();
  });

  it('stores a manual choice and reports it', async () => {
    const onChosen = renderChooser();

    await userEvent.click(await screen.findByRole('button', { name: /Pune/ }));

    expect(useLocationStore.getState()).toMatchObject({ city: 'Pune', source: 'manual' });
    expect(onChosen).toHaveBeenCalled();
  });

  it('marks the current city', async () => {
    useLocationStore.setState({ city: 'Mumbai', source: 'manual' });
    renderChooser();

    expect(await screen.findByRole('button', { name: /Mumbai/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Pune/ })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('use my current location', () => {
  it('selects the city the customer is in', async () => {
    // Koregaon Park, Pune.
    mockGeolocation((ok) => ok({ coords: { latitude: 18.5362, longitude: 73.8939 } }));
    const onChosen = renderChooser();
    await screen.findByRole('button', { name: /Pune/ });

    await userEvent.click(screen.getByRole('button', { name: /Use my current location/ }));

    await waitFor(() => expect(useLocationStore.getState()).toMatchObject({ city: 'Pune', source: 'gps' }));
    expect(onChosen).toHaveBeenCalled();
  });

  // Between cities, guessing would show restaurants that cannot reach them.
  it('explains when the customer is outside every delivery area', async () => {
    // Lonavala, between Pune and Mumbai.
    mockGeolocation((ok) => ok({ coords: { latitude: 18.7546, longitude: 73.4062 } }));
    renderChooser();
    await screen.findByRole('button', { name: /Pune/ });

    await userEvent.click(screen.getByRole('button', { name: /Use my current location/ }));

    expect(await screen.findByRole('status')).toHaveTextContent(/don't deliver to your area/);
    expect(useLocationStore.getState().city).toBeNull();
  });

  it('falls back to the list when permission is denied', async () => {
    mockGeolocation((_ok, fail) => fail({ code: 1, PERMISSION_DENIED: 1 }));
    renderChooser();
    await screen.findByRole('button', { name: /Pune/ });

    await userEvent.click(screen.getByRole('button', { name: /Use my current location/ }));

    expect(await screen.findByText(/Location access is blocked/)).toBeInTheDocument();
    expect(useLocationStore.getState().city).toBeNull();
  });

  it('copes with a browser that has no geolocation', async () => {
    renderChooser();
    await screen.findByRole('button', { name: /Pune/ });

    await userEvent.click(screen.getByRole('button', { name: /Use my current location/ }));

    expect(await screen.findByText(/can't share your location/)).toBeInTheDocument();
  });
});

describe('switching city with a full cart', () => {
  function fillCartInPune() {
    useLocationStore.setState({ city: 'Pune', source: 'manual' });
    useCartStore.getState().addItem('rest-pune', 'Pizza Palace', {
      menuItemId: 'item-1',
      name: 'Margherita',
      price: 250,
    });
  }

  // The cart's restaurant cannot deliver to the new city, so switching has to
  // empty it - but never without saying so first.
  it('asks before emptying the cart', async () => {
    fillCartInPune();
    renderChooser();

    await userEvent.click(await screen.findByRole('button', { name: /Mumbai/ }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Pizza Palace/);
    expect(useLocationStore.getState().city).toBe('Pune');
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('switches and empties the cart once confirmed', async () => {
    fillCartInPune();
    const onChosen = renderChooser();

    await userEvent.click(await screen.findByRole('button', { name: /Mumbai/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Switch to Mumbai' }));

    expect(useLocationStore.getState().city).toBe('Mumbai');
    expect(useCartStore.getState().items).toHaveLength(0);
    expect(onChosen).toHaveBeenCalled();
  });

  it('keeps everything when the customer stays', async () => {
    fillCartInPune();
    renderChooser();

    await userEvent.click(await screen.findByRole('button', { name: /Mumbai/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Stay in Pune' }));

    expect(useLocationStore.getState().city).toBe('Pune');
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('does not ask when re-selecting the same city', async () => {
    fillCartInPune();
    renderChooser();

    await userEvent.click(await screen.findByRole('button', { name: /Pune/ }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(1);
  });
});

describe('payment display helpers', () => {
  const base: Payment = {
    id: 'p',
    orderId: 'o',
    amount: 220,
    currency: 'INR',
    method: PaymentMethod.CARD,
    status: PaymentRecordStatus.AWAITING_PAYMENT,
    cardBrand: null,
    cardLast4: null,
    upiVpaMasked: null,
    failureReason: null,
    attempts: 0,
    attemptsRemaining: 5,
    expiresAt: null,
    capturedAt: null,
    refundedAt: null,
    createdAt: '',
    testMode: true,
  };

  it.each([
    [{ method: PaymentMethod.CARD, cardBrand: 'Visa', cardLast4: '1111' }, 'Visa •••• 1111'],
    [{ method: PaymentMethod.CARD }, 'Card'],
    [{ method: PaymentMethod.UPI, upiVpaMasked: 'su*****@quickbite' }, 'UPI su*****@quickbite'],
    [{ method: PaymentMethod.COD }, 'Cash on delivery'],
  ])('describes %o as %s', (overrides, expected) => {
    expect(describePayment({ ...base, ...overrides })).toBe(expected);
  });

  it.each([
    [PaymentRecordStatus.AWAITING_PAYMENT, 5, true],
    [PaymentRecordStatus.FAILED, 3, true],
    [PaymentRecordStatus.FAILED, 0, false],
    [PaymentRecordStatus.CAPTURED, 5, false],
    [PaymentRecordStatus.EXPIRED, 5, false],
    [PaymentRecordStatus.COD_PENDING, 5, false],
  ])('a %s payment with %i attempts left is payable: %s', (status, attemptsRemaining, expected) => {
    expect(isPayable({ ...base, status, attemptsRemaining })).toBe(expected);
  });

  it('treats a missing payment as not payable', () => {
    expect(isPayable(undefined)).toBe(false);
  });
});
