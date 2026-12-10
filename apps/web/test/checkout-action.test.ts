import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { placeOrder } from '../app/(shop)/checkout/actions';
import { CHECKOUT_LIMIT, clearCheckoutLimit, waitInWords } from '../lib/checkout-limit';

const requestHeaders = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (name: string) => requestHeaders.get(name) ?? null }),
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
  requestHeaders.clear();
  clearCheckoutLimit();
});
afterEach(() => vi.unstubAllGlobals());

describe('placeOrder (W5 server action)', () => {
  it('posts the order without any price and returns the tracking token', async () => {
    const fetchMock = mockApi(201, created);
    const result = await placeOrder(valid);
    expect(result).toEqual({
      ok: true,
      trackingToken: created.trackingToken,
      orderNumber: created.orderNumber,
    });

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
    if (!result.ok) expect(result.message).toMatch(/Check your details/);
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

  it('explains a rate limit (429): short waits say wait, long ones say call us', async () => {
    mockApi(429, { retryAfterSeconds: 30 });
    const short = await placeOrder(valid);
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.message).toMatch(/wait a minute/);

    mockApi(429, { retryAfterSeconds: 3600 });
    const long = await placeOrder(valid);
    if (!long.ok) expect(long.message).toMatch(/call or WhatsApp us/);
  });

  it('treats a 429 with a null body as a short wait, not a failure', async () => {
    mockApi(429, null);
    const result = await placeOrder(valid);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/wait a minute/);
  });

  it('offers phone and WhatsApp for a long wait, even when the API sends its own wording', async () => {
    mockApi(429, {
      retryAfterSeconds: 2700,
      message: 'Too many requests. Please try again in about 45 minutes.',
    });
    const result = await placeOrder(valid);
    if (!result.ok) expect(result.message).toMatch(/call or WhatsApp us/);
  });

  it("shows the API's own 429 wording when it sends one", async () => {
    mockApi(429, { retryAfterSeconds: 599, message: 'Please try again in about 10 minutes.' });
    const result = await placeOrder(valid);
    if (!result.ok) expect(result.message).toBe('Please try again in about 10 minutes.');
  });

  it('limits one visitor to 5 orders in 10 minutes, without touching other visitors', async () => {
    const fetchMock = mockApi(201, created);
    requestHeaders.set('x-forwarded-for', '203.0.113.9');
    for (let i = 0; i < CHECKOUT_LIMIT.limit; i++) expect((await placeOrder(valid)).ok).toBe(true);

    const sixth = await placeOrder(valid);
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) expect(sixth.message).toMatch(/Too many checkout attempts.*about 10 minutes/);
    expect(fetchMock).toHaveBeenCalledTimes(CHECKOUT_LIMIT.limit); // the API was never asked

    requestHeaders.set('x-forwarded-for', '198.51.100.4');
    expect((await placeOrder(valid)).ok).toBe(true);
  });

  it('does not count orders the shop turned down, so fixing the cart and retrying still works', async () => {
    requestHeaders.set('x-forwarded-for', '203.0.113.9');
    mockApi(400, { message: 'Product not available' });
    for (let i = 0; i < CHECKOUT_LIMIT.limit + 2; i++) {
      const r = await placeOrder(valid);
      if (!r.ok) expect(r.message).not.toMatch(/Too many checkout attempts/);
    }
    mockApi(201, created);
    expect((await placeOrder(valid)).ok).toBe(true);
  });

  it("counts the API's own 429s, so a visitor it is already limiting is not sent on", async () => {
    requestHeaders.set('x-forwarded-for', '203.0.113.9');
    mockApi(429, { retryAfterSeconds: 30 });
    for (let i = 0; i < CHECKOUT_LIMIT.limit; i++) await placeOrder(valid);
    const fetchMock = mockApi(201, created);
    const next = await placeOrder(valid);
    expect(next.ok).toBe(false);
    if (!next.ok) expect(next.message).toMatch(/Too many checkout attempts/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keys on the address the proxy added, not one the visitor typed in front of it', async () => {
    mockApi(201, created);
    for (let i = 0; i <= CHECKOUT_LIMIT.limit; i++) {
      requestHeaders.set('x-forwarded-for', `10.0.0.${i}, 203.0.113.9`);
      await placeOrder(valid);
    }
    const last = await placeOrder(valid);
    expect(last.ok).toBe(false);
  });

  it('ignores an x-real-ip the visitor changes on every request', async () => {
    mockApi(201, created);
    for (let i = 0; i <= CHECKOUT_LIMIT.limit; i++) {
      requestHeaders.set('x-real-ip', `198.51.100.${i}`);
      requestHeaders.set('x-forwarded-for', '203.0.113.9');
      await placeOrder(valid);
    }
    const next = await placeOrder(valid);
    expect(next.ok).toBe(false);
  });

  it('reads the END of a chained x-vercel-forwarded-for, not a front a visitor typed', async () => {
    mockApi(201, created);
    for (let i = 0; i <= CHECKOUT_LIMIT.limit; i++) {
      requestHeaders.set('x-vercel-forwarded-for', `10.0.0.${i}, 203.0.113.9`);
      await placeOrder(valid);
    }
    expect((await placeOrder(valid)).ok).toBe(false);
  });

  it("prefers Vercel's own header, which a visitor cannot set", async () => {
    mockApi(201, created);
    for (let i = 0; i <= CHECKOUT_LIMIT.limit; i++) {
      requestHeaders.set('x-vercel-forwarded-for', '203.0.113.9');
      requestHeaders.set('x-forwarded-for', `10.0.0.${i}`);
      await placeOrder(valid);
    }
    expect((await placeOrder(valid)).ok).toBe(false);
  });
});

describe('waitInWords', () => {
  it('says the real wait', () => {
    expect(waitInWords(30)).toBe('a minute');
    expect(waitInWords(90)).toBe('about 2 minutes');
    expect(waitInWords(600)).toBe('about 10 minutes');
  });
});
