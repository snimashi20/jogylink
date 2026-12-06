import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env';

const GOOD = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'a'.repeat(40),
};

describe('loadEnv', () => {
  it('accepts a minimal valid environment and applies defaults', () => {
    const env = loadEnv(GOOD);
    expect(env.PORT).toBe(8003);
    expect(env.NODE_ENV).toBe('development');
    expect(env.JWT_EXPIRES_IN_SECONDS).toBe(12 * 60 * 60);
    expect(env.LOGIN_MAX_ATTEMPTS).toBe(5);
    expect(env.LOGIN_LOCKOUT_SECONDS).toBe(15 * 60);
  });

  it('reads numbers from strings (process.env values are always strings)', () => {
    const env = loadEnv({ ...GOOD, PORT: '8080', LOGIN_MAX_ATTEMPTS: '3' });
    expect(env.PORT).toBe(8080);
    expect(env.LOGIN_MAX_ATTEMPTS).toBe(3);
  });

  it('refuses to start without a database url', () => {
    expect(() => loadEnv({ JWT_SECRET: GOOD.JWT_SECRET })).toThrow(/DATABASE_URL/);
  });

  it('refuses a missing, short or placeholder JWT secret', () => {
    expect(() => loadEnv({ DATABASE_URL: GOOD.DATABASE_URL })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ ...GOOD, JWT_SECRET: 'short' })).toThrow(/at least 32/);
    expect(() => loadEnv({ ...GOOD, JWT_SECRET: 'change-me'.padEnd(40, 'x') })).toThrow(
      /placeholder/,
    );
  });

  it('refuses a token lifetime under one minute', () => {
    expect(() => loadEnv({ ...GOOD, JWT_EXPIRES_IN_SECONDS: '5' })).toThrow(
      /JWT_EXPIRES_IN_SECONDS/,
    );
  });
});

describe('PayHere configuration', () => {
  const PAYHERE = {
    PAYHERE_MERCHANT_ID: '1221149',
    PAYHERE_MERCHANT_SECRET: 'a-merchant-secret',
    PAYHERE_NOTIFY_URL: 'https://api.jogyfoods.lk/api/payments/payhere/notify',
    PAYHERE_RETURN_URL: 'https://jogyfoods.lk/order/thank-you',
    PAYHERE_CANCEL_URL: 'https://jogyfoods.lk/order/cancelled',
  };

  it('is optional, so development and tests start without a gateway', () => {
    const env = loadEnv(GOOD);
    expect(env.PAYHERE_MERCHANT_ID).toBeUndefined();
    expect(env.PAYHERE_MODE).toBe('sandbox');
  });

  it('accepts all five together', () => {
    const env = loadEnv({ ...GOOD, ...PAYHERE });
    expect(env.PAYHERE_MERCHANT_ID).toBe('1221149');
    expect(env.PAYHERE_NOTIFY_URL).toBe(PAYHERE.PAYHERE_NOTIFY_URL);
  });

  /*
   * The point of validating them as a group. A half-configured gateway starts happily and then
   * fails on a real customer's payment, with "Unauthorized payment request" from PayHere and
   * nothing useful in our own logs. Failing at start-up turns that into a deployment error.
   */
  it('refuses a half-configured gateway at start-up, naming what is missing', () => {
    const { PAYHERE_MERCHANT_SECRET: _omitted, ...partial } = PAYHERE;
    expect(() => loadEnv({ ...GOOD, ...partial })).toThrow(/PAYHERE_MERCHANT_SECRET/);
    expect(() => loadEnv({ ...GOOD, ...partial })).toThrow(/partly configured/);
  });

  it('refuses a notify url that is not a url', () => {
    expect(() => loadEnv({ ...GOOD, ...PAYHERE, PAYHERE_NOTIFY_URL: 'localhost:3001' })).toThrow(
      /PAYHERE_NOTIFY_URL/,
    );
  });

  it('refuses a mode that is neither sandbox nor live', () => {
    expect(() => loadEnv({ ...GOOD, PAYHERE_MODE: 'staging' })).toThrow(/PAYHERE_MODE/);
  });
});
