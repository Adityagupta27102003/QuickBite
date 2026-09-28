import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';
import bcrypt from 'bcryptjs';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/redis', () => ({ default: { set: vi.fn(), del: vi.fn() } }));
vi.mock('../src/utils/mailer', () => ({ sendMail: vi.fn() }));

const { query, getClient } = await import('../src/config/db');
const redis = (await import('../src/config/redis')).default;
const { sendMail } = await import('../src/utils/mailer');
const { forgotPassword, resetPassword, hashToken, FORGOT_PASSWORD_MESSAGE, RESET_TTL_MINUTES } =
  await import('../src/controllers/passwordReset.controller');

function mockResponse() {
  let statusCode = 200;
  let payload: any;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(data: unknown) {
      payload = data;
      return this;
    },
  } as unknown as Response;
  return { res, status: () => statusCode, body: () => payload };
}

const req = (body: unknown) => ({ body }) as any;

const ALICE = { id: '6f1c7b52-7d2c-4b8a-9d51-0d6f5c1e2a01', name: 'Alice', email: 'alice@test.com' };
const TOKEN = 'a'.repeat(43);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(redis.set).mockResolvedValue('OK' as never);
  vi.mocked(redis.del).mockResolvedValue(1 as never);
  vi.mocked(sendMail).mockResolvedValue(undefined);
  process.env.APP_BASE_URL = 'https://quickbite.example/';
});

describe('forgotPassword', () => {
  it('emails a link carrying a fresh token and stores only its hash', async () => {
    vi.mocked(query).mockImplementation(async (text: string) =>
      (text.startsWith('SELECT') ? [ALICE] : []) as never
    );
    const { res, status, body } = mockResponse();

    await forgotPassword(req({ email: ALICE.email }), res);

    expect(status()).toBe(200);
    expect(body().message).toBe(FORGOT_PASSWORD_MESSAGE);

    const mail = vi.mocked(sendMail).mock.calls[0][0];
    expect(mail.to).toBe(ALICE.email);
    const token = mail.text.match(/#token=([A-Za-z0-9_-]+)/)![1];
    expect(mail.text).toContain(`https://quickbite.example/reset-password#token=${token}`);

    const insert = vi.mocked(query).mock.calls.find(([text]) => text.includes('INSERT'))!;
    expect(insert[1]).toEqual([ALICE.id, hashToken(token), RESET_TTL_MINUTES]);
    // The raw token is never what goes into the database.
    expect(insert[1]).not.toContain(token);
  });

  it('replaces any earlier link that has not been used yet', async () => {
    vi.mocked(query).mockImplementation(async (text: string) =>
      (text.startsWith('SELECT') ? [ALICE] : []) as never
    );

    await forgotPassword(req({ email: ALICE.email }), mockResponse().res);

    const statements = vi.mocked(query).mock.calls.map(([text]) => text.trim().split(/\s+/)[0]);
    expect(statements).toEqual(['SELECT', 'DELETE', 'INSERT']);
  });

  // Account enumeration: an attacker must not learn who has an account.
  it('answers an unknown email exactly as it answers a known one, and sends nothing', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const { res, status, body } = mockResponse();

    await forgotPassword(req({ email: 'nobody@test.com' }), res);

    expect(status()).toBe(200);
    expect(body().message).toBe(FORGOT_PASSWORD_MESSAGE);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends at most one email per address per cooldown, without saying so', async () => {
    vi.mocked(redis.set).mockResolvedValue(null as never);
    const { res, body } = mockResponse();

    await forgotPassword(req({ email: ALICE.email }), res);

    expect(body().message).toBe(FORGOT_PASSWORD_MESSAGE);
    expect(query).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('does not keep the caller waiting on a slow or failing mail server', async () => {
    vi.mocked(query).mockImplementation(async (text: string) =>
      (text.startsWith('SELECT') ? [ALICE] : []) as never
    );
    vi.mocked(sendMail).mockReturnValue(new Promise(() => {}));
    const { res, status } = mockResponse();

    await forgotPassword(req({ email: ALICE.email }), res);

    expect(status()).toBe(200);
  });

  it('rejects something that is not an email', async () => {
    const { res, status } = mockResponse();
    await forgotPassword(req({ email: 'not-an-email' }), res);
    expect(status()).toBe(400);
  });
});

describe('resetPassword', () => {
  function arrangeClient(claimedRows: Array<{ user_id: string }>) {
    const statements: string[] = [];
    const client = {
      query: vi.fn(async (text: string, _params?: unknown[]) => {
        statements.push(text.trim().split(/\s+/).slice(0, 2).join(' '));
        if (text.includes('UPDATE password_reset_tokens')) return { rows: claimedRows };
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    vi.mocked(getClient).mockResolvedValue(client as never);
    return { client, statements };
  }

  it('changes the password, uses up the link, and signs the account out', async () => {
    const { client, statements } = arrangeClient([{ user_id: ALICE.id }]);
    const { res, status } = mockResponse();

    await resetPassword(req({ token: TOKEN, password: 'new-password-1' }), res);

    expect(status()).toBe(200);
    expect(statements).toEqual([
      'BEGIN',
      'UPDATE password_reset_tokens',
      'UPDATE users',
      'DELETE FROM',
      'COMMIT',
    ]);
    const claim = client.query.mock.calls.find(([text]) => text.includes('UPDATE password_reset_tokens'))!;
    expect(claim[1]).toEqual([hashToken(TOKEN)]);

    const [, params] = client.query.mock.calls.find(([text]) => text.includes('UPDATE users'))!;
    const [storedHash, userId] = params!;
    expect(userId).toBe(ALICE.id);
    expect(await bcrypt.compare('new-password-1', storedHash as string)).toBe(true);

    expect(redis.del).toHaveBeenCalledWith(`refresh:${ALICE.id}`);
    expect(client.release).toHaveBeenCalled();
  });

  // Covers a used, an expired, and a made-up token alike: the claim's WHERE
  // clause matches none of them, so none gets a row back.
  it('refuses a link that is used, expired or unknown, and changes nothing', async () => {
    const { statements } = arrangeClient([]);
    const { res, status, body } = mockResponse();

    await resetPassword(req({ token: TOKEN, password: 'new-password-1' }), res);

    expect(status()).toBe(400);
    expect(body().error).toMatch(/invalid or has expired/);
    expect(statements).not.toContain('UPDATE users');
    expect(statements).toContain('ROLLBACK');
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('only claims a link that is unused and unexpired', async () => {
    const { client } = arrangeClient([{ user_id: ALICE.id }]);

    await resetPassword(req({ token: TOKEN, password: 'new-password-1' }), mockResponse().res);

    const [claimSql] = client.query.mock.calls.find(([text]) => text.includes('UPDATE password_reset_tokens'))!;
    expect(claimSql).toMatch(/used_at IS NULL/);
    expect(claimSql).toMatch(/expires_at > NOW\(\)/);
  });

  it('rolls back if anything fails part way', async () => {
    const { client, statements } = arrangeClient([{ user_id: ALICE.id }]);
    client.query.mockImplementation(async (text: string, _params?: unknown[]) => {
      statements.push(text.trim().split(/\s+/).slice(0, 2).join(' '));
      if (text.includes('UPDATE users')) throw new Error('connection lost');
      if (text.includes('UPDATE password_reset_tokens')) return { rows: [{ user_id: ALICE.id }] };
      return { rows: [] };
    });
    const { res, status } = mockResponse();

    await resetPassword(req({ token: TOKEN, password: 'new-password-1' }), res);

    expect(status()).toBe(500);
    expect(statements).toContain('ROLLBACK');
    expect(statements).not.toContain('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });

  it('rejects a password shorter than 8 characters before touching the database', async () => {
    const { res, status, body } = mockResponse();

    await resetPassword(req({ token: TOKEN, password: 'short' }), res);

    expect(status()).toBe(400);
    expect(body().error).toMatch(/at least 8/);
    expect(getClient).not.toHaveBeenCalled();
  });

  it('rejects a token that is obviously malformed', async () => {
    const { res, status } = mockResponse();
    await resetPassword(req({ token: 'abc', password: 'new-password-1' }), res);
    expect(status()).toBe(400);
  });
});
