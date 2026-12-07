import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { products, webOrders } from '@jogylink/db';
import {
  WEB_DELIVERY_CHARGE,
  WebOrderCreatedResponseSchema,
  WebOrderListResponseSchema,
  WebOrderResponseSchema,
  WebOrderTrackResponseSchema,
} from '@jogylink/shared';
import { ProductsService } from '../src/products/products.service';
import { LogSmsSender, SMS_SENDER } from '../src/sms/sms-sender';
import { PUBLIC_LIMITS, PublicRateLimiter } from '../src/web-orders/public-rate-limiter';
import { MAX_WEB_ORDERS_A_DAY } from '../src/web-orders/web-orders.service';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let owner: string;
let worker: string;
let kalu: { id: string }; // KD-250: wholesale Rs 150 -> retail Rs 165
let other: { id: string };

const checkout = (body: object) => t.http.post('/api/web-orders').send(body);
const track = (token: string) => t.http.get('/api/web-orders/track').query({ token });
const move = (id: string, body: object, token = owner) =>
  t.http.patch(`/api/web-orders/${id}/status`).set(bearer(token)).send(body);

function cart(items: { productId: string; quantity: number }[], extra: object = {}) {
  return {
    customerName: 'Nimali Perera',
    phone: '0771234567',
    addressLine: '12 Temple Road',
    city: 'Horana',
    paymentMethod: 'cod',
    items,
    ...extra,
  };
}

async function placeOrder() {
  const res = await checkout(cart([{ productId: kalu.id, quantity: 2 }]));
  expect(res.status).toBe(201);
  const list = await t.http.get('/api/web-orders').set(bearer(owner));
  const id = (list.body.items as { id: string; orderNumber: string }[]).find(
    (o) => o.orderNumber === res.body.orderNumber,
  )!.id;
  return { id, token: res.body.trackingToken as string };
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await t.ownerToken();
  worker = await t.workerToken();
  const all = await t.db.select().from(products);
  kalu = all.find((p) => p.sku === 'KD-250')!;
  other = all.find((p) => p.sku !== 'KD-250' && p.active)!;
});
afterAll(() => t.close());

describe('POST /api/web-orders (checkout, public)', () => {
  it('prices every line on the server at the RETAIL price and adds delivery', async () => {
    const res = await checkout(
      cart([
        { productId: kalu.id, quantity: 3 },
        { productId: other.id, quantity: 1 },
      ]),
    );
    expect(res.status).toBe(201);
    const body = WebOrderCreatedResponseSchema.parse(res.body);

    const kd = body.lines.find((l) => l.productId === kalu.id)!;
    expect(kd.unitPrice).toBe(165); // Rs 150 x 1.10
    expect(kd.lineTotal).toBe(495);
    const sum = body.lines.reduce((s, l) => s + l.lineTotal, 0);
    expect(body.subtotal).toBeCloseTo(sum, 2);
    expect(body.deliveryCharge).toBe(WEB_DELIVERY_CHARGE);
    expect(body.total).toBeCloseTo(sum + WEB_DELIVERY_CHARGE, 2);

    expect(body.status).toBe('new');
    expect(body.paymentStatus).toBe('awaiting_collection');
    expect(body.orderNumber).toMatch(/^WO-\d{4}-\d{5}$/);
    expect(body.trackingToken.length).toBeGreaterThanOrEqual(43);
  });

  it('ignores any price the client tries to send', async () => {
    const res = await checkout(
      cart([{ productId: kalu.id, quantity: 1, unitPrice: 1 } as never], { total: 1 }),
    );
    expect(res.status).toBe(201);
    expect(res.body.lines[0].unitPrice).toBe(165);
  });

  it('refuses a card order with no email (PayHere needs one for the receipt)', async () => {
    const res = await checkout(
      cart([{ productId: kalu.id, quantity: 1 }], { paymentMethod: 'card', email: null }),
    );
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/to pay by card/);
  });

  it('starts a card payment as pending', async () => {
    const res = await checkout(
      cart([{ productId: kalu.id, quantity: 1 }], {
        paymentMethod: 'card',
        email: 'nimali@example.com',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.paymentStatus).toBe('pending');
  });

  it('gives each order the next order number and its own token', async () => {
    const a = await checkout(cart([{ productId: kalu.id, quantity: 1 }]));
    const b = await checkout(cart([{ productId: kalu.id, quantity: 1 }]));
    const n = (s: string) => Number(s.slice(-5));
    expect(n(b.body.orderNumber)).toBe(n(a.body.orderNumber) + 1);
    expect(a.body.trackingToken).not.toBe(b.body.trackingToken);
  });

  it('rejects an inactive or unknown product', async () => {
    await t.db.update(products).set({ active: false }).where(eq(products.id, other.id));
    try {
      expect((await checkout(cart([{ productId: other.id, quantity: 1 }]))).status).toBe(400);
    } finally {
      await t.db.update(products).set({ active: true }).where(eq(products.id, other.id));
    }
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await checkout(cart([{ productId: unknown, quantity: 1 }]))).status).toBe(400);
  });

  it('rejects an invalid checkout (empty cart, bad phone)', async () => {
    expect((await checkout(cart([]))).status).toBe(400);
    const badPhone = cart([{ productId: kalu.id, quantity: 1 }], { phone: '12345' });
    expect((await checkout(badPhone)).status).toBe(400);
  });
});

describe('GET /api/web-orders/track (public, by token only)', () => {
  it('shows status and payment but no customer details', async () => {
    const { token } = await placeOrder();
    const res = await track(token);
    expect(res.status).toBe(200);
    WebOrderTrackResponseSchema.parse(res.body);
    expect(res.body).not.toHaveProperty('phone');
    expect(res.body).not.toHaveProperty('addressLine');
    expect(res.body).not.toHaveProperty('customerName');
  });

  it('returns 404 for an unknown token and 400 for a malformed one', async () => {
    expect((await track('x'.repeat(43))).status).toBe(404);
    expect((await track('short')).status).toBe(400);
  });

  it('cannot be looked up by order number', async () => {
    const res = await checkout(cart([{ productId: kalu.id, quantity: 1 }]));
    expect((await track(res.body.orderNumber)).status).toBe(400);
  });
});

describe('owner order screens (A8)', () => {
  it('list and detail are owner-only', async () => {
    expect((await t.http.get('/api/web-orders')).status).toBe(401);
    expect((await t.http.get('/api/web-orders').set(bearer(worker))).status).toBe(403);

    const list = await t.http.get('/api/web-orders').set(bearer(owner));
    expect(list.status).toBe(200);
    const body = WebOrderListResponseSchema.parse(list.body);
    expect(body.total).toBeGreaterThan(0);

    const detail = await t.http.get(`/api/web-orders/${body.items[0]!.id}`).set(bearer(owner));
    expect(detail.status).toBe(200);
    WebOrderResponseSchema.parse(detail.body);
  });

  it('filters by status', async () => {
    const res = await t.http
      .get('/api/web-orders')
      .query({ status: 'delivered' })
      .set(bearer(owner));
    expect(res.status).toBe(200);
    for (const o of res.body.items) expect(o.status).toBe('delivered');
  });
});

describe('PATCH /api/web-orders/:id/status (status engine)', () => {
  it('walks the happy path to delivered, and tracking shows the courier', async () => {
    const { id, token } = await placeOrder();
    expect((await move(id, { status: 'confirmed' })).status).toBe(200);
    expect((await move(id, { status: 'packed' })).status).toBe(200);
    const handed = await move(id, {
      status: 'handed_to_courier',
      courierName: 'Domex',
      trackingNumber: 'DX123456',
      courierTrackingUrl: 'https://example.com/track/DX123456',
    });
    expect(handed.status).toBe(200);
    expect((await move(id, { status: 'in_transit' })).status).toBe(200);
    expect((await move(id, { status: 'delivered' })).status).toBe(200);

    const tracked = await track(token);
    expect(tracked.body.status).toBe('delivered');
    expect(tracked.body.courierName).toBe('Domex');
    expect(tracked.body.trackingNumber).toBe('DX123456');
  });

  it('refuses a move the engine does not allow (409)', async () => {
    const { id } = await placeOrder();
    expect((await move(id, { status: 'delivered' })).status).toBe(409);
  });

  it('needs courier details to hand over, and a reason to cancel (400)', async () => {
    const { id } = await placeOrder();
    await move(id, { status: 'confirmed' });
    await move(id, { status: 'packed' });
    expect((await move(id, { status: 'handed_to_courier' })).status).toBe(400);
    expect((await move(id, { status: 'cancelled' })).status).toBe(400);
    expect((await move(id, { status: 'cancelled', reason: 'Customer asked' })).status).toBe(200);
  });

  it('a cancelled order is final', async () => {
    const { id } = await placeOrder();
    await move(id, { status: 'cancelled', reason: 'Duplicate order' });
    expect((await move(id, { status: 'confirmed' })).status).toBe(409);
  });

  it('is owner-only', async () => {
    const { id } = await placeOrder();
    expect((await move(id, { status: 'confirmed' }, worker)).status).toBe(403);
  });
});

describe('review fixes: order numbers under concurrency', () => {
  // NOTE: PGlite runs transactions one after another (an exclusive mutex around BEGIN … COMMIT),
  // so these eight checkouts do not truly overlap here, and the old retry-loop code would pass
  // too. This test pins the CONTRACT ("eight checkouts, eight numbers, zero 409s"); it is not
  // proof that the advisory lock works. That rests on pg_advisory_xact_lock under READ
  // COMMITTED on real Postgres (see nextOrderNumber).
  it('gives every simultaneous checkout its own number, with no "please try again"', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => checkout(cart([{ productId: kalu.id, quantity: 1 }]))),
    );
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(201));
    const numbers = results.map((r) => r.body.orderNumber as string);
    expect(new Set(numbers).size).toBe(8);
  });

  it('takes the order-number year from the database clock, in the business time zone', async () => {
    const res = await checkout(cart([{ productId: kalu.id, quantity: 1 }]));
    const list = await t.http.get('/api/web-orders').set(bearer(owner));
    const row = (list.body.items as { orderNumber: string; createdAt: string }[]).find(
      (o) => o.orderNumber === res.body.orderNumber,
    )!;
    // The order number carries the business (Colombo) year of created_at.
    const colomboYear = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
    }).format(new Date(row.createdAt));
    expect(row.orderNumber.slice(3, 7)).toBe(colomboYear);
  });
});

describe('review fixes: courier corrections and status reasons', () => {
  async function dispatched() {
    const { id, token } = await placeOrder();
    await move(id, { status: 'confirmed' });
    await move(id, { status: 'packed' });
    await move(id, { status: 'handed_to_courier', courierName: 'Domex', trackingNumber: 'DX12' });
    return { id, token };
  }
  const fixCourier = (id: string, body: object, token = owner) =>
    t.http.patch(`/api/web-orders/${id}/courier`).set(bearer(token)).send(body);

  it('refuses courier details sent with a move that would ignore them (400)', async () => {
    const { id } = await dispatched();
    expect((await move(id, { status: 'in_transit', trackingNumber: 'DX123' })).status).toBe(400);
  });

  it('corrects a mistyped tracking number after handover, shown on the tracking page', async () => {
    const { id, token } = await dispatched();
    const res = await fixCourier(id, { trackingNumber: 'DX123456' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('handed_to_courier');
    expect(res.body.courierName).toBe('Domex');
    expect((await track(token)).body.trackingNumber).toBe('DX123456');
  });

  it('refuses a correction before handover (409), and is owner-only', async () => {
    const { id } = await placeOrder();
    expect((await fixCourier(id, { trackingNumber: 'DX1' })).status).toBe(409);
    const { id: sent } = await dispatched();
    expect((await fixCourier(sent, { trackingNumber: 'DX1' }, worker)).status).toBe(403);
    expect((await fixCourier(sent, {})).status).toBe(400);
  });

  it('shows the reason, and clears it when the order moves on', async () => {
    const { id } = await dispatched();
    await move(id, { status: 'in_transit' });
    const failed = await move(id, { status: 'delivery_failed', reason: 'Nobody home' });
    expect(failed.body.statusReason).toBe('Nobody home');

    await move(id, { status: 'in_transit' });
    const delivered = await move(id, { status: 'delivered' });
    expect(delivered.body.statusReason).toBeNull();
  });

  it('keeps the failed-delivery reason when the parcel then comes back', async () => {
    const { id } = await dispatched();
    await move(id, { status: 'in_transit' });
    await move(id, { status: 'delivery_failed', reason: 'Nobody home' });
    const returned = await move(id, { status: 'returned' });
    expect(returned.status).toBe(200);
    expect(returned.body.statusReason).toBe('Nobody home');
  });
});

describe('rate limits on the public routes', () => {
  const limiter = () => t.moduleRef.get(PublicRateLimiter);
  beforeEach(() => limiter().clear());
  afterAll(() => limiter().clear());

  it('answers 429 with Retry-After and no-store once a caller looks up too many links', async () => {
    for (let i = 0; i < PUBLIC_LIMITS.track.limit; i++) {
      expect((await track('x'.repeat(43))).status).toBe(404);
    }
    const res = await track('x'.repeat(43));
    expect(res.status).toBe(429);
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(res.headers['retry-after']).toBe(String(res.body.retryAfterSeconds));
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('caches the catalogue for a minute, but never a 429 from it', async () => {
    const ok = await t.http.get('/api/shop/products');
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toBe('public, max-age=60');

    // Fill the window with real requests until it trips.
    let res = ok;
    for (let i = 0; res.status === 200 && i < PUBLIC_LIMITS.catalogue.limit; i++) {
      res = await t.http.get('/api/shop/products');
    }
    expect(res.status).toBe(429);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('never marks a failed catalogue read as cacheable', async () => {
    limiter().clear();
    const products = t.moduleRef.get(ProductsService);
    const spy = vi.spyOn(products, 'listForWeb').mockRejectedValueOnce(new Error('db blip'));
    try {
      const res = await t.http.get('/api/shop/products');
      expect(res.status).toBe(500);
      expect(res.headers['cache-control'] ?? '').not.toMatch(/max-age/);
    } finally {
      spy.mockRestore();
    }
  });

  it('counts a malformed checkout against the per-caller limit, before validating it', async () => {
    for (let i = 0; i < PUBLIC_LIMITS.checkout.limit; i++)
      limiter().hit('checkout', '::ffff:127.0.0.1');
    for (let i = 0; i < PUBLIC_LIMITS.checkout.limit; i++) limiter().hit('checkout', '127.0.0.1');
    const res = await checkout({ nonsense: true });
    expect(res.status).toBe(429);
  });

  it("does not spend the day's order budget on malformed checkouts", async () => {
    for (let i = 0; i < 300; i++) {
      if (i % 50 === 0) limiter().clear(); // stay under the per-caller window
      expect((await checkout({ nonsense: true })).status).toBe(400);
    }
    // A real order still goes through: junk never counted.
    limiter().clear();
    expect((await checkout(cart([{ productId: kalu.id, quantity: 1 }]))).status).toBe(201);
  });

  it('refuses checkouts once the day has MAX_WEB_ORDERS_A_DAY real orders, and survives a restart', async () => {
    // Count what already exists today, then add rows directly up to the ceiling.
    const before = await t.db.select().from(webOrders);
    const missing = MAX_WEB_ORDERS_A_DAY - before.length;
    const year = new Date().getUTCFullYear();
    const filler = Array.from({ length: Math.max(0, missing) }, (_, i) => ({
      orderNumber: `WO-${year + 50}-${String(i + 1).padStart(5, '0')}`,
      trackingToken: `filler-${i}`.padEnd(43, 'x'),
      customerName: 'Filler',
      phone: '0771234567',
      addressLine: 'x',
      city: 'x',
      paymentMethod: 'cod' as const,
      paymentStatus: 'awaiting_collection' as const,
      subtotal: '0.00',
      deliveryCharge: '0.00',
      total: '0.00',
    }));
    if (filler.length) await t.db.insert(webOrders).values(filler);
    try {
      // The in-memory limiter is empty, as after a redeploy: the ceiling still holds.
      limiter().clear();
      const res = await checkout(cart([{ productId: kalu.id, quantity: 1 }]));
      expect(res.status).toBe(429);
      expect(res.body.message).toMatch(/call or WhatsApp us/);
      // Thrown by the service, not the guard: the filter still adds both headers.
      expect(Number(res.headers['retry-after'])).toBe(res.body.retryAfterSeconds);
      expect(res.headers['cache-control']).toBe('no-store');
    } finally {
      await t.db.delete(webOrders).where(eq(webOrders.customerName, 'Filler'));
    }
  });
});

describe('order SMS (sent after the change is saved)', () => {
  const sms = () => t.moduleRef.get<LogSmsSender>(SMS_SENDER, { strict: false });

  it('texts the tracking link when an order is placed, and the courier when it leaves', async () => {
    const { id, token } = await placeOrder();
    await vi.waitFor(() =>
      expect(sms().sent.some((m) => m.message.includes(`/track/${token}`))).toBe(true),
    );
    expect(sms().sent.at(-1)?.to).toBe('0771234567');

    await move(id, { status: 'confirmed' });
    await move(id, { status: 'packed' });
    await move(id, { status: 'handed_to_courier', courierName: 'Pronto', trackingNumber: 'PR9' });
    await vi.waitFor(() =>
      expect(sms().sent.some((m) => m.message.includes('with Pronto (PR9)'))).toBe(true),
    );

    // A correction re-sends the details, because the first SMS had the wrong ones.
    await t.http
      .patch(`/api/web-orders/${id}/courier`)
      .set(bearer(owner))
      .send({ trackingNumber: 'PR90' })
      .expect(200);
    await vi.waitFor(() =>
      expect(
        sms().sent.some((m) => m.message.includes('courier details changed: Pronto (PR90)')),
      ).toBe(true),
    );
  });
});
