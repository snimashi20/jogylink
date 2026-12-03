import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { products } from '@jogylink/db';
import {
  WEB_DELIVERY_CHARGE,
  WebOrderCreatedResponseSchema,
  WebOrderListResponseSchema,
  WebOrderResponseSchema,
  WebOrderTrackResponseSchema,
} from '@jogylink/shared';
import { LogSmsSender, SMS_SENDER } from '../src/sms/sms-sender';
import { PUBLIC_LIMITS, PublicRateLimiter } from '../src/web-orders/public-rate-limiter';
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

  it('starts a card payment as pending', async () => {
    const res = await checkout(
      cart([{ productId: kalu.id, quantity: 1 }], { paymentMethod: 'card' }),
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
  });
});

describe('rate limits on the public routes', () => {
  it('answers 429 once a caller looks up too many tracking links', async () => {
    const limiter = t.moduleRef.get(PublicRateLimiter, { strict: false });
    limiter.clear();
    try {
      for (let i = 0; i < PUBLIC_LIMITS.track.limit; i++) {
        expect((await track('x'.repeat(43))).status).toBe(404);
      }
      const res = await track('x'.repeat(43));
      expect(res.status).toBe(429);
      expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
    } finally {
      limiter.clear();
    }
  });
});
