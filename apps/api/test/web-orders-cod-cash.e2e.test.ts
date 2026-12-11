import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products } from '@jogylink/db';
import {
  CodCashSummaryResponseSchema,
  WEB_DELIVERY_CHARGE,
  WebOrderResponseSchema,
} from '@jogylink/shared';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/** M8 — COD cash: collected by the courier on delivery, then paid (remitted) to Jogy. */
let t: TestApp;
let owner: string;
let worker: string;
let kd: string;
const ORDER_TOTAL = 165 + WEB_DELIVERY_CHARGE; // 1 x Kalu Dodol at retail, plus delivery

const move = (id: string, body: object) =>
  t.http.patch(`/api/web-orders/${id}/status`).set(bearer(owner)).send(body);
const cash = (id: string, status: string, token = owner) =>
  t.http.patch(`/api/web-orders/${id}/cod-cash`).set(bearer(token)).send({ status });
const summary = async () =>
  CodCashSummaryResponseSchema.parse(
    (await t.http.get('/api/web-orders/cod-cash').set(bearer(owner))).body,
  );

async function placeOrder(extra: object = {}): Promise<string> {
  const res = await t.http.post('/api/web-orders').send({
    customerName: 'Nimal Perera',
    phone: '0771234567',
    addressLine: 'No. 12, Temple Road',
    city: 'Galle',
    paymentMethod: 'cod',
    items: [{ productId: kd, quantity: 1 }],
    ...extra,
  });
  expect(res.status).toBe(201);
  const list = await t.http.get('/api/web-orders').set(bearer(owner));
  return (list.body.items as { id: string; orderNumber: string }[]).find(
    (o) => o.orderNumber === res.body.orderNumber,
  )!.id;
}

async function dispatch(id: string) {
  await move(id, { status: 'confirmed' });
  await move(id, { status: 'packed' });
  await move(id, { status: 'handed_to_courier', courierName: 'Domex', trackingNumber: 'DX1' });
}

async function deliver(id: string) {
  await dispatch(id);
  await move(id, { status: 'in_transit' });
  expect((await move(id, { status: 'delivered' })).status).toBe(200);
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await t.ownerToken();
  worker = await t.workerToken();
  const [p] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
  kd = p!.id;
});
afterAll(() => t.close());

describe('PATCH /api/web-orders/:id/cod-cash', () => {
  it('moves a delivered COD order: collected, then paid to Jogy', async () => {
    const id = await placeOrder();
    await deliver(id);

    const collected = await cash(id, 'collected');
    expect(collected.status).toBe(200);
    expect(WebOrderResponseSchema.parse(collected.body).paymentStatus).toBe('collected');

    const remitted = await cash(id, 'remitted');
    expect(remitted.status).toBe(200);
    expect(remitted.body.paymentStatus).toBe('remitted');
    expect(remitted.body.status).toBe('delivered'); // the order status never changes here
  });

  it('refuses to mark cash collected before the order is delivered', async () => {
    const id = await placeOrder();
    await dispatch(id);
    const res = await cash(id, 'collected');
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/delivered/);
  });

  it('refuses to skip a step or repeat one', async () => {
    const id = await placeOrder();
    await deliver(id);
    expect((await cash(id, 'remitted')).status).toBe(409); // not collected yet
    expect((await cash(id, 'collected')).status).toBe(200);
    expect((await cash(id, 'collected')).status).toBe(409); // already collected
  });

  it('refuses a card order', async () => {
    const id = await placeOrder({ paymentMethod: 'card', email: 'nimal@example.com' });
    const res = await cash(id, 'collected');
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/cash on delivery/);
  });

  it('rejects any other status, and is for the owner only', async () => {
    const id = await placeOrder();
    expect((await cash(id, 'refunded')).status).toBe(400);
    expect((await cash(id, 'collected', worker)).status).toBe(403);
  });
});

describe('GET /api/web-orders/cod-cash', () => {
  it('shows cash to collect, owed by the courier, and paid to Jogy', async () => {
    const before = await summary();

    const notSent = await placeOrder(); // still new: not counted anywhere
    const withCourier = await placeOrder();
    await dispatch(withCourier);
    const owed = await placeOrder();
    await deliver(owed);
    await cash(owed, 'collected');
    const paid = await placeOrder();
    await deliver(paid);
    await cash(paid, 'collected');
    await cash(paid, 'remitted');

    const after = await summary();
    expect(after.toCollect.orders - before.toCollect.orders).toBe(1);
    expect(after.toCollect.amount - before.toCollect.amount).toBeCloseTo(ORDER_TOTAL, 2);
    expect(after.courierOwes.orders - before.courierOwes.orders).toBe(1);
    expect(after.courierOwes.amount - before.courierOwes.amount).toBeCloseTo(ORDER_TOTAL, 2);
    expect(after.remitted.orders - before.remitted.orders).toBe(1);
    expect(notSent).toBeTruthy();
  });

  it('is for the owner only, and "cod-cash" is not read as an order id', async () => {
    expect((await t.http.get('/api/web-orders/cod-cash').set(bearer(worker))).status).toBe(403);
    expect((await t.http.get('/api/web-orders/cod-cash').set(bearer(owner))).status).toBe(200);
  });
});
