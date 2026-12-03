import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { placeOrder } from '../app/(shop)/checkout/actions';
import { CHECKOUT_LIMIT, resetCheckoutLimits } from '../lib/checkout-limit';

let forwardedFor = '203.0.113.7';
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': `${forwardedFor}, 10.0.0.1` }),
}));

const PRODUCT = '11111111-1111-4111-8111-111111111111';
const valid = {
  customerName: 'Nimali Perera',
  phone: '0771234567',
  email: null,
  addressLine: '12 Temple Road',
  city: 'Horana',
  note: null,
  paymentMethod: 'cod',
  items: [{ productId: PRODUCT, quantity: 2 }],
};
const created = {
  orderNumber: 'WO-2026-00001',
  status: 'new',
  paymentMethod: 'cod',
  paymentStatus: 'awaiting_collection',
  total: 680,
  subtotal: 330,
  deliveryCharge: 350,
  courierName: null,
  trackingNumber: null,
  courierTrackingUrl: null,
  updatedAt: '2026-12-03T10:00:00.000Z',
  trackingToken: 'a'.repeat(43),
  lines: [
    { productId: PRODUCT, productName: 'Kalu Dodol', quantity: 2, unitPrice: 165, lineTotal: 330 },
  ],
};

function mockApi(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  resetCheckoutLimits();
  forwardedFor = '203.0.113.7';
});
afterEach(() => vi.unstubAllGlobals());

describe('placeOrder (W5 server action)', () => {
  it('posts the order without any price and returns the tracking token', async () => {
    const fetchMock = mockApi(201, created);
    const result = await placeOrder(valid);
    expect(result).toEqual({ ok: true, trackingToken: created.trackingToken });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/web-orders$/);
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(String(init.body)).not.toMatch(/price/i);
  });

  it('returns field errors without calling the API', async () => {
    const fetchMock = mockApi(201, created);
    const result = await placeOrder({ ...valid, phone: '123', customerName: '' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors.phone).toMatch(/Sri Lankan mobile/);
      expect(result.fieldErrors.customerName).toBeTruthy();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explains an unavailable product (API 400)', async () => {
    mockApi(400, { message: 'Product is not available' });
    const result = await placeOrder(valid);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/no longer available/);
  });

  it('explains a server that cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('down'))),
    );
    const result = await placeOrder(valid);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/could not reach/);
  });

  it('limits one customer to a few orders in ten minutes, but not other customers', async () => {
    mockApi(201, created);
    for (let i = 0; i < CHECKOUT_LIMIT; i++) expect((await placeOrder(valid)).ok).toBe(true);
    const blocked = await placeOrder(valid);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toMatch(/Please wait 10 minutes/);

    forwardedFor = '198.51.100.9';
    expect((await placeOrder(valid)).ok).toBe(true);
  });

  it('explains when the API itself is busy (429)', async () => {
    mockApi(429, { message: 'Too many requests' });
    const result = await placeOrder(valid);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/a lot of orders right now/);
  });
});
