import { describe, expect, it } from 'vitest';
import {
  payHereAmount,
  payHerePaymentStatus,
  payHereStatusCode,
  splitCustomerName,
  type PayHereNotification,
} from '@jogylink/shared';
import {
  checkoutHash,
  notificationSignature,
  verifyNotificationSignature,
} from '../src/payments/payhere.signature';

/*
 * The expected digests below were computed OUTSIDE this code, from PayHere's documented formula
 * written out by hand:
 *
 *   to_upper_case(md5(merchant_id + order_id + amount + currency + to_upper_case(md5(secret))))
 *
 * That matters. A test that calls our own function to work out what it should return proves only
 * that the function is consistent with itself, and the one thing worth knowing about a signature
 * is whether it agrees with the other party. These are fixed strings: if the implementation drifts
 * the test fails, and if PayHere's documentation is ever read differently the fixtures are the
 * thing to argue about.
 *
 * The merchant id and secret are invented for this test. The secret is not a real credential.
 */
const MERCHANT_ID = '1221149';
const MERCHANT_SECRET = 'MzI0NTY3ODkwMTIzNDU2Nzg5';
const ORDER_ID = 'WO-2026-00042';
const AMOUNT = '1350.00';

const EXPECTED_CHECKOUT_HASH = '6CA425ABE62FFD9D24C914027592AD3A';
const EXPECTED_MD5SIG: Record<string, string> = {
  '2': 'F9F02A7C21CBE73DDA41AC0D17637D3D',
  '0': 'FD8A76A33D88607E91179CEB37B42E42',
  '-1': '530DFD62E1ADEE66AF4B3FC927F25EDA',
  '-2': 'CB417DA7CED94FF4040F9830C87CD58B',
  '-3': '9114960E91EF9D5F3C57C94CCBD7A2E0',
};

const notification = (over: Partial<PayHereNotification> = {}): PayHereNotification => ({
  merchant_id: MERCHANT_ID,
  order_id: ORDER_ID,
  payment_id: '320027123456',
  payhere_amount: AMOUNT,
  payhere_currency: 'LKR',
  status_code: '2',
  md5sig: EXPECTED_MD5SIG['2']!,
  ...over,
});

describe('checkoutHash', () => {
  it('matches the digest from PayHere’s documented formula', () => {
    expect(
      checkoutHash({
        merchantId: MERCHANT_ID,
        merchantSecret: MERCHANT_SECRET,
        orderId: ORDER_ID,
        amount: AMOUNT,
        currency: 'LKR',
      }),
    ).toBe(EXPECTED_CHECKOUT_HASH);
  });

  it('is 32 uppercase hex characters, which is what the form field must carry', () => {
    expect(EXPECTED_CHECKOUT_HASH).toMatch(/^[0-9A-F]{32}$/);
  });

  /*
   * This is the property the whole checkout flow rests on. The form travels through the
   * customer's browser, so they can edit the amount before it is posted; the hash is what makes
   * that pointless, because they cannot recompute it without the merchant secret.
   */
  it('changes when the amount changes, so an edited form cannot be re-signed', () => {
    const base = { merchantId: MERCHANT_ID, merchantSecret: MERCHANT_SECRET, orderId: ORDER_ID };
    const honest = checkoutHash({ ...base, amount: '1350.00', currency: 'LKR' });
    const edited = checkoutHash({ ...base, amount: '1.00', currency: 'LKR' });
    expect(edited).not.toBe(honest);
  });

  it('changes with the secret, so a wrong deployment secret cannot pass', () => {
    expect(
      checkoutHash({
        merchantId: MERCHANT_ID,
        merchantSecret: 'a-different-secret',
        orderId: ORDER_ID,
        amount: AMOUNT,
        currency: 'LKR',
      }),
    ).not.toBe(EXPECTED_CHECKOUT_HASH);
  });
});

describe('notificationSignature', () => {
  for (const [statusCode, expected] of Object.entries(EXPECTED_MD5SIG)) {
    it(`matches the documented digest for status_code ${statusCode}`, () => {
      expect(
        notificationSignature(notification({ status_code: statusCode }), MERCHANT_SECRET),
      ).toBe(expected);
    });
  }

  it('signs status_code, so a failure cannot be replayed as a success', () => {
    const failed = notification({ status_code: '-2', md5sig: EXPECTED_MD5SIG['-2']! });
    const forged = { ...failed, status_code: '2' };
    expect(verifyNotificationSignature(forged, MERCHANT_SECRET)).toBe(false);
  });
});

describe('verifyNotificationSignature', () => {
  it('accepts a notification PayHere really sent', () => {
    expect(verifyNotificationSignature(notification(), MERCHANT_SECRET)).toBe(true);
  });

  it('accepts a lowercase md5sig', () => {
    // Our own digest is uppercase; a gateway or a proxy that lowercases it has not forged it.
    const lower = notification({ md5sig: EXPECTED_MD5SIG['2']!.toLowerCase() });
    expect(verifyNotificationSignature(lower, MERCHANT_SECRET)).toBe(true);
  });

  it('rejects a tampered amount', () => {
    expect(
      verifyNotificationSignature(notification({ payhere_amount: '1.00' }), MERCHANT_SECRET),
    ).toBe(false);
  });

  it('rejects a tampered order_id', () => {
    expect(
      verifyNotificationSignature(notification({ order_id: 'WO-2026-00099' }), MERCHANT_SECRET),
    ).toBe(false);
  });

  it('rejects the wrong merchant secret', () => {
    expect(verifyNotificationSignature(notification(), 'not-the-secret')).toBe(false);
  });

  it('rejects an empty and a short md5sig without throwing', () => {
    // timingSafeEqual throws on a length mismatch, so the length is checked first.
    expect(verifyNotificationSignature(notification({ md5sig: 'x' }), MERCHANT_SECRET)).toBe(false);
    expect(verifyNotificationSignature(notification({ md5sig: ' ' }), MERCHANT_SECRET)).toBe(false);
  });
});

describe('payHereAmount', () => {
  it('always writes two decimals, because the hash is over this exact text', () => {
    expect(payHereAmount(135_000)).toBe('1350.00');
    expect(payHereAmount(100)).toBe('1.00');
    expect(payHereAmount(5)).toBe('0.05');
    expect(payHereAmount(0)).toBe('0.00');
  });

  it('writes no thousands separator, which would break the digest', () => {
    expect(payHereAmount(123_456_789)).toBe('1234567.89');
  });
});

describe('payHereStatusCode', () => {
  it('reads PayHere’s five codes', () => {
    expect(payHereStatusCode('2')).toBe(2);
    expect(payHereStatusCode('0')).toBe(0);
    expect(payHereStatusCode('-1')).toBe(-1);
    expect(payHereStatusCode('-2')).toBe(-2);
    expect(payHereStatusCode('-3')).toBe(-3);
    expect(payHereStatusCode(' 2 ')).toBe(2);
  });

  it('refuses anything else rather than guessing', () => {
    expect(payHereStatusCode('1')).toBeNull();
    expect(payHereStatusCode('')).toBeNull();
    expect(payHereStatusCode('2.5')).toBeNull();
    expect(payHereStatusCode('two')).toBeNull();
  });
});

describe('payHerePaymentStatus', () => {
  it('calls a successful payment authorised, not settled', () => {
    // The gateway taking the money and the money reaching the bank are days apart.
    expect(payHerePaymentStatus(2)).toBe('authorised');
  });

  it('maps pending, cancelled and failed', () => {
    expect(payHerePaymentStatus(0)).toBe('pending');
    expect(payHerePaymentStatus(-1)).toBe('failed');
    expect(payHerePaymentStatus(-2)).toBe('failed');
  });

  it('has no status for a chargeback, and says so instead of choosing one', () => {
    expect(payHerePaymentStatus(-3)).toBeNull();
  });
});

describe('splitCustomerName', () => {
  it('takes the last word as the surname', () => {
    expect(splitCustomerName('Nimal Perera')).toEqual({ firstName: 'Nimal', lastName: 'Perera' });
    expect(splitCustomerName('A. B. Perera')).toEqual({ firstName: 'A. B.', lastName: 'Perera' });
  });

  it('sends a dash for a one-word name, because PayHere requires both', () => {
    expect(splitCustomerName('Nimal')).toEqual({ firstName: 'Nimal', lastName: '-' });
  });

  it('survives extra spaces and an empty name', () => {
    expect(splitCustomerName('  Nimal   Perera  ')).toEqual({
      firstName: 'Nimal',
      lastName: 'Perera',
    });
    expect(splitCustomerName('   ')).toEqual({ firstName: '-', lastName: '-' });
  });
});
