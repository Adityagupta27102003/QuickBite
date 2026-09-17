import { randomBytes } from 'crypto';
import { PaymentMethod } from '@quickbite/shared';

/**
 * A stand-in for a real payment gateway (Razorpay, Stripe), used until real
 * API keys are configured.
 *
 * It behaves like a gateway's test mode: specific published test instruments
 * succeed or decline deterministically, so every branch of the payment flow can
 * be exercised on purpose. Anything that is not a listed test instrument is
 * rejected before any state changes - so a real card number typed in by mistake
 * is never "charged", stored, or logged. Only the last four digits and brand of
 * a test card are ever kept.
 */

export const PROVIDER = 'simulated';

export interface TestInstrument {
  method: PaymentMethod.CARD | PaymentMethod.UPI;
  /** Card number or UPI id, as the customer would type it. */
  value: string;
  label: string;
  outcome: 'success' | 'declined';
}

interface CardSpec {
  brand: string;
  outcome: 'success' | 'declined';
  reason?: string;
  declineCode?: string;
}

const TEST_CARDS: Record<string, CardSpec> = {
  '4111111111111111': { brand: 'Visa', outcome: 'success' },
  '5555555555554444': { brand: 'Mastercard', outcome: 'success' },
  '4000000000000002': {
    brand: 'Visa',
    outcome: 'declined',
    reason: 'Your card was declined by the issuing bank.',
    declineCode: 'card_declined',
  },
  '4000000000009995': {
    brand: 'Visa',
    outcome: 'declined',
    reason: 'Your card has insufficient funds.',
    declineCode: 'insufficient_funds',
  },
};

const TEST_VPAS: Record<string, { outcome: 'success' | 'declined'; reason?: string; declineCode?: string }> = {
  'success@quickbite': { outcome: 'success' },
  'failure@quickbite': {
    outcome: 'declined',
    reason: 'The UPI request was declined.',
    declineCode: 'upi_declined',
  },
};

/** Published so the checkout page can show them; the backend stays the source of truth. */
export const TEST_INSTRUMENTS: TestInstrument[] = [
  { method: PaymentMethod.CARD, value: '4111 1111 1111 1111', label: 'Visa - succeeds', outcome: 'success' },
  { method: PaymentMethod.CARD, value: '5555 5555 5555 4444', label: 'Mastercard - succeeds', outcome: 'success' },
  { method: PaymentMethod.CARD, value: '4000 0000 0000 0002', label: 'Declined by bank', outcome: 'declined' },
  { method: PaymentMethod.CARD, value: '4000 0000 0000 9995', label: 'Insufficient funds', outcome: 'declined' },
  { method: PaymentMethod.UPI, value: 'success@quickbite', label: 'UPI - succeeds', outcome: 'success' },
  { method: PaymentMethod.UPI, value: 'failure@quickbite', label: 'UPI - declined', outcome: 'declined' },
];

/**
 * Input that is malformed or not a test instrument. Raised before the payment
 * is locked, so it never consumes one of the customer's attempts.
 */
export class InvalidInstrumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidInstrumentError';
  }
}

export type CardInput = { number: string; expiry: string; cvv: string; name?: string };
export type UpiInput = { vpa: string };

/**
 * What survives validation: never the CVV or expiry. `key` holds the digits
 * only to look up the test outcome - and validation has already rejected
 * everything but the published test numbers, so it is never a real card.
 * Nothing but `brand` and `last4` is ever written to the database.
 */
export type ValidatedInstrument =
  | { method: PaymentMethod.CARD; key: string; brand: string; last4: string }
  | { method: PaymentMethod.UPI; key: string; vpaMasked: string };

export type ChargeResult =
  | {
      ok: true;
      providerRef: string;
      cardBrand?: string;
      cardLast4?: string;
      upiVpaMasked?: string;
    }
  | {
      ok: false;
      reason: string;
      declineCode: string;
      cardBrand?: string;
      cardLast4?: string;
      upiVpaMasked?: string;
    };

/** Standard mod-10 check every real card number satisfies. */
export function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return digits.length > 0 && sum % 10 === 0;
}

export function maskVpa(vpa: string): string {
  const [handle, bank] = vpa.split('@');
  const visible = handle.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(3, handle.length - 2))}@${bank}`;
}

function validateCard(card: CardInput, now: Date): ValidatedInstrument {
  const digits = card.number.replace(/[\s-]/g, '');
  if (!/^\d{12,19}$/.test(digits) || !passesLuhn(digits)) {
    throw new InvalidInstrumentError('Card number is invalid.');
  }

  const expiry = /^(\d{2})\s*\/\s*(\d{2})$/.exec(card.expiry.trim());
  if (!expiry) throw new InvalidInstrumentError('Expiry must be in MM/YY format.');
  const month = Number(expiry[1]);
  const year = 2000 + Number(expiry[2]);
  if (month < 1 || month > 12) throw new InvalidInstrumentError('Expiry month must be between 01 and 12.');
  // A card is valid through the last day of its expiry month.
  const endOfExpiryMonth = new Date(Date.UTC(year, month, 1));
  if (endOfExpiryMonth <= now) throw new InvalidInstrumentError('This card has expired.');

  if (!/^\d{3,4}$/.test(card.cvv)) throw new InvalidInstrumentError('CVV must be 3 or 4 digits.');

  const spec = TEST_CARDS[digits];
  if (!spec) {
    // A syntactically real card that is not a test card. Refuse it outright
    // rather than pretend to charge it.
    throw new InvalidInstrumentError(
      'Test mode only accepts the test cards listed on this page. No payment was attempted.'
    );
  }

  return { method: PaymentMethod.CARD, key: digits, brand: spec.brand, last4: digits.slice(-4) };
}

function validateUpi(upi: UpiInput): ValidatedInstrument {
  const vpa = upi.vpa.trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,}@[a-z]{2,}$/.test(vpa)) {
    throw new InvalidInstrumentError('UPI ID is invalid. It should look like name@bank.');
  }
  if (!TEST_VPAS[vpa]) {
    throw new InvalidInstrumentError(
      'Test mode only accepts the test UPI IDs listed on this page. No payment was attempted.'
    );
  }
  return { method: PaymentMethod.UPI, key: vpa, vpaMasked: maskVpa(vpa) };
}

export function validateInstrument(
  input: { method: PaymentMethod.CARD; card: CardInput } | { method: PaymentMethod.UPI; upi: UpiInput },
  now: Date = new Date()
): ValidatedInstrument {
  return input.method === PaymentMethod.CARD ? validateCard(input.card, now) : validateUpi(input.upi);
}

/**
 * Charges a validated instrument. The amount is accepted for parity with a real
 * gateway's API; the simulator's outcome depends only on the instrument.
 */
export async function charge(instrument: ValidatedInstrument, _amount: number): Promise<ChargeResult> {
  const providerRef = `pay_sim_${randomBytes(9).toString('hex')}`;

  if (instrument.method === PaymentMethod.CARD) {
    const spec = TEST_CARDS[instrument.key];
    const identity = { cardBrand: instrument.brand, cardLast4: instrument.last4 };
    return spec.outcome === 'success'
      ? { ok: true, providerRef, ...identity }
      : { ok: false, reason: spec.reason!, declineCode: spec.declineCode!, ...identity };
  }

  const spec = TEST_VPAS[instrument.key];
  return spec.outcome === 'success'
    ? { ok: true, providerRef, upiVpaMasked: instrument.vpaMasked }
    : {
        ok: false,
        reason: spec.reason!,
        declineCode: spec.declineCode!,
        upiVpaMasked: instrument.vpaMasked,
      };
}

/** Refunds are instant in the simulator. A real gateway would return a pending refund id. */
export async function refund(_providerRef: string | null, _amount: number): Promise<{ refundRef: string }> {
  return { refundRef: `rfnd_sim_${randomBytes(9).toString('hex')}` };
}
