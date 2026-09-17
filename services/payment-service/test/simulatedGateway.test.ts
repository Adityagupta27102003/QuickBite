import { describe, it, expect } from 'vitest';
import { PaymentMethod } from '@quickbite/shared';
import {
  InvalidInstrumentError,
  TEST_INSTRUMENTS,
  charge,
  maskVpa,
  passesLuhn,
  validateInstrument,
} from '../src/gateway/simulatedGateway';

const NOW = new Date('2026-09-17T12:00:00Z');

function card(number: string, overrides: Partial<{ expiry: string; cvv: string }> = {}) {
  return {
    method: PaymentMethod.CARD as const,
    card: { number, expiry: '12/30', cvv: '123', ...overrides },
  };
}

function upi(vpa: string) {
  return { method: PaymentMethod.UPI as const, upi: { vpa } };
}

describe('passesLuhn', () => {
  it.each(['4111111111111111', '5555555555554444', '4000000000000002', '4242424242424242', '79927398713'])(
    'accepts the valid number %s',
    (n) => expect(passesLuhn(n)).toBe(true)
  );

  it.each(['4111111111111112', '1234567812345678', '79927398710', ''])('rejects %j', (n) =>
    expect(passesLuhn(n)).toBe(false)
  );
});

describe('card validation', () => {
  it('accepts a test card, keeping only brand and last four', () => {
    const result = validateInstrument(card('4111 1111 1111 1111'), NOW);

    expect(result).toEqual({ method: PaymentMethod.CARD, key: '4111111111111111', brand: 'Visa', last4: '1111' });
    // CVV and expiry never survive validation.
    expect(JSON.stringify(result)).not.toContain('123');
    expect(JSON.stringify(result)).not.toContain('12/30');
  });

  it('tolerates dashes and spaces in the number', () => {
    expect(validateInstrument(card('5555-5555-5555-4444'), NOW)).toMatchObject({ brand: 'Mastercard', last4: '4444' });
  });

  // The core safety property: a syntactically real card that is not a
  // published test card is refused, never "charged".
  it('refuses a real, Luhn-valid card that is not a test card', () => {
    expect(() => validateInstrument(card('4242 4242 4242 4242'), NOW)).toThrow(/Test mode only accepts/);
    expect(() => validateInstrument(card('4242 4242 4242 4242'), NOW)).toThrow(InvalidInstrumentError);
  });

  it.each([
    ['a failed checksum', '4111 1111 1111 1112', /Card number is invalid/],
    ['too few digits', '4111 1111', /Card number is invalid/],
    ['letters', '4111 abcd 1111 1111', /Card number is invalid/],
    ['an empty number', '', /Card number is invalid/],
  ])('rejects %s', (_label, number, message) => {
    expect(() => validateInstrument(card(number), NOW)).toThrow(message);
  });

  it.each([
    ['a missing slash', '1230', /MM\/YY/],
    ['month 13', '13/30', /between 01 and 12/],
    ['month 00', '00/30', /between 01 and 12/],
    ['an expired card', '08/26', /expired/],
    ['a card expired years ago', '01/20', /expired/],
  ])('rejects an expiry with %s', (_label, expiry, message) => {
    expect(() => validateInstrument(card('4111111111111111', { expiry }), NOW)).toThrow(message);
  });

  // A card is good through the last day of its expiry month.
  it('accepts a card expiring this month', () => {
    expect(() => validateInstrument(card('4111111111111111', { expiry: '09/26' }), NOW)).not.toThrow();
  });

  it.each(['12', '12345', 'abc', ''])('rejects the CVV %j', (cvv) => {
    expect(() => validateInstrument(card('4111111111111111', { cvv }), NOW)).toThrow(/CVV/);
  });

  it('accepts a four-digit CVV', () => {
    expect(() => validateInstrument(card('4111111111111111', { cvv: '1234' }), NOW)).not.toThrow();
  });
});

describe('UPI validation', () => {
  it('accepts a test UPI id, masking it', () => {
    expect(validateInstrument(upi('success@quickbite'))).toEqual({
      method: PaymentMethod.UPI,
      key: 'success@quickbite',
      vpaMasked: 'su*****@quickbite',
    });
  });

  it('normalises case and surrounding whitespace', () => {
    expect(validateInstrument(upi('  SUCCESS@QuickBite '))).toMatchObject({ key: 'success@quickbite' });
  });

  it('refuses a well-formed UPI id that is not a test id', () => {
    expect(() => validateInstrument(upi('someone@okaxis'))).toThrow(/Test mode only accepts/);
  });

  it.each(['no-at-sign', '@bank', 'a@b', 'name@', 'name @bank', 'na<me>@bank'])('rejects the malformed id %j', (vpa) => {
    expect(() => validateInstrument(upi(vpa))).toThrow(/UPI ID is invalid/);
  });
});

describe('charge', () => {
  it('captures a succeeding card with a provider reference', async () => {
    const result = await charge(validateInstrument(card('4111111111111111'), NOW), 220);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.providerRef).toMatch(/^pay_sim_[0-9a-f]{18}$/);
      expect(result).toMatchObject({ cardBrand: 'Visa', cardLast4: '1111' });
    }
  });

  it('declines with a customer-facing reason and a machine code', async () => {
    const result = await charge(validateInstrument(card('4000000000009995'), NOW), 220);

    expect(result).toMatchObject({ ok: false, declineCode: 'insufficient_funds', cardLast4: '9995' });
    if (!result.ok) expect(result.reason).toMatch(/insufficient funds/i);
  });

  it('issues a distinct reference per charge', async () => {
    const instrument = validateInstrument(card('4111111111111111'), NOW);
    const refs = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const r = await charge(instrument, 100);
      if (r.ok) refs.add(r.providerRef);
    }
    expect(refs.size).toBe(20);
  });

  // The published instrument list is what the checkout page shows; if an entry
  // said "succeeds" but declined, the test data itself would be lying.
  it.each(TEST_INSTRUMENTS)('behaves as advertised for $label', async (instrument) => {
    const input =
      instrument.method === PaymentMethod.CARD ? card(instrument.value) : upi(instrument.value);

    const result = await charge(validateInstrument(input, NOW), 100);

    expect(result.ok).toBe(instrument.outcome === 'success');
  });
});

describe('maskVpa', () => {
  it('keeps the first two characters and the bank', () => {
    expect(maskVpa('success@quickbite')).toBe('su*****@quickbite');
  });

  it('masks at least three characters even for a short handle', () => {
    expect(maskVpa('ab@bank')).toBe('ab***@bank');
  });
});
