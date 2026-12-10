// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetAll,
  listOrders,
  MAX_SAVED_ORDERS,
  MY_DETAILS_KEY,
  MY_ORDERS_KEY,
  readDetails,
  rememberOrder,
  saveDetails,
} from '../lib/my-orders';

const token = (n: number) => `${'t'.repeat(40)}${String(n).padStart(3, '0')}`;
const details = {
  customerName: 'Nimal Perera',
  phone: '0771234567',
  email: '',
  addressLine: '12 Galle Road',
  city: 'Galle',
};

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('W8 my-orders storage', () => {
  it('remembers orders newest first, once each, under jogylink.myOrders', () => {
    rememberOrder(
      { trackingToken: token(1), orderNumber: 'WO-2026-00001' },
      new Date('2026-12-01'),
    );
    rememberOrder(
      { trackingToken: token(2), orderNumber: 'WO-2026-00002' },
      new Date('2026-12-02'),
    );
    rememberOrder(
      { trackingToken: token(1), orderNumber: 'WO-2026-00001' },
      new Date('2026-12-03'),
    );

    expect(listOrders()).toEqual([
      {
        trackingToken: token(1),
        orderNumber: 'WO-2026-00001',
        placedAt: '2026-12-03T00:00:00.000Z',
      },
      {
        trackingToken: token(2),
        orderNumber: 'WO-2026-00002',
        placedAt: '2026-12-02T00:00:00.000Z',
      },
    ]);
    expect(JSON.parse(window.localStorage.getItem(MY_ORDERS_KEY)!)).toHaveLength(2);
  });

  it(`keeps only the newest ${MAX_SAVED_ORDERS}`, () => {
    for (let n = 1; n <= MAX_SAVED_ORDERS + 5; n++) {
      rememberOrder({ trackingToken: token(n), orderNumber: `WO-2026-${n}` });
    }
    const saved = listOrders();
    expect(saved).toHaveLength(MAX_SAVED_ORDERS);
    expect(saved[0]!.trackingToken).toBe(token(MAX_SAVED_ORDERS + 5));
  });

  it('ignores a broken or hand-edited list, and an invalid token', () => {
    window.localStorage.setItem(MY_ORDERS_KEY, '{not json');
    expect(listOrders()).toEqual([]);
    window.localStorage.setItem(
      MY_ORDERS_KEY,
      JSON.stringify([{ trackingToken: 'short', orderNumber: 'x', placedAt: 'x' }, 42]),
    );
    expect(listOrders()).toEqual([]);
    rememberOrder({ trackingToken: 'not a token', orderNumber: 'WO-1' });
    expect(listOrders()).toEqual([]);
  });

  it('never throws when storage is blocked (private browsing)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => rememberOrder({ trackingToken: token(1), orderNumber: 'WO-1' })).not.toThrow();
    expect(listOrders()).toEqual([]);
    expect(() => saveDetails(details)).not.toThrow();
    expect(readDetails()).toBeNull();
    expect(() => forgetAll()).not.toThrow();
  });

  it('saves only the five delivery fields, and forgetAll clears orders and details', () => {
    saveDetails({ ...details, note: 'ring twice' } as typeof details);
    expect(readDetails()).toEqual(details);
    expect(window.localStorage.getItem(MY_DETAILS_KEY)).not.toContain('ring twice');

    rememberOrder({ trackingToken: token(1), orderNumber: 'WO-1' });
    forgetAll();
    expect(listOrders()).toEqual([]);
    expect(readDetails()).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });
});
