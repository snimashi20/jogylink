import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { products } from '@jogylink/db';
import { FeedbackSummaryResponseSchema, WebOrderFeedbackStateSchema } from '@jogylink/shared';
import { LogSmsSender, SMS_SENDER } from '../src/sms/sms-sender';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/** M8 CRM — the customer rates a delivered order from the tracking link; the owner reads it. */
let t: TestApp;
let owner: string;
let worker: string;
let kd: string;

const move = (id: string, body: object) =>
  t.http.patch(`/api/web-orders/${id}/status`).set(bearer(owner)).send(body);
const state = (token: string) => t.http.get('/api/web-orders/feedback').query({ token });
const give = (body: object) => t.http.post('/api/web-orders/feedback').send(body);
const sms = () => t.moduleRef.get<LogSmsSender>(SMS_SENDER, { strict: false });

async function placeOrder(name = 'Nimal Perera') {
  const res = await t.http.post('/api/web-orders').send({
    customerName: name,
    phone: '0771234567',
    addressLine: 'No. 12, Temple Road',
    city: 'Galle',
    paymentMethod: 'cod',
    items: [{ productId: kd, quantity: 1 }],
  });
  expect(res.status).toBe(201);
  const list = await t.http.get('/api/web-orders').set(bearer(owner));
  const id = (list.body.items as { id: string; orderNumber: string }[]).find(
    (o) => o.orderNumber === res.body.orderNumber,
  )!.id;
  return { id, token: res.body.trackingToken as string, orderNumber: res.body.orderNumber };
}

async function deliver(id: string) {
  await move(id, { status: 'confirmed' });
  await move(id, { status: 'packed' });
  await move(id, { status: 'handed_to_courier', courierName: 'Domex', trackingNumber: 'DX1' });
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

describe('customer feedback from the tracking link', () => {
  it('cannot be given before delivery', async () => {
    const { token } = await placeOrder();
    expect(WebOrderFeedbackStateSchema.parse((await state(token)).body)).toEqual({
      canGiveFeedback: false,
      feedback: null,
    });
    const res = await give({ token, rating: 5 });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/once it has been delivered/);
  });

  it('texts the rating link on delivery, then takes one rating with a comment', async () => {
    const { id, token } = await placeOrder();
    await deliver(id);
    await vi.waitFor(() =>
      expect(
        sms().sent.some((m) => m.message.includes('delivered') && m.message.includes(token)),
      ).toBe(true),
    );

    expect((await state(token)).body.canGiveFeedback).toBe(true);
    const res = await give({ token, rating: 4, comment: '  Fresh and well packed  ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ rating: 4, comment: 'Fresh and well packed' });

    const after = WebOrderFeedbackStateSchema.parse((await state(token)).body);
    expect(after.canGiveFeedback).toBe(false);
    expect(after.feedback).toMatchObject({ rating: 4 });

    const again = await give({ token, rating: 1 });
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/already rated/);
  });

  it('checks the rating and comment', async () => {
    const { id, token } = await placeOrder();
    await deliver(id);
    expect((await give({ token, rating: 0 })).status).toBe(400);
    expect((await give({ token, rating: 6 })).status).toBe(400);
    expect((await give({ token, rating: 3, comment: 'x'.repeat(501) })).status).toBe(400);
    // An empty comment is no comment.
    const ok = await give({ token, rating: 3, comment: '   ' });
    expect(ok.status).toBe(201);
    expect(ok.body.comment).toBeNull();
  });

  it('says nothing about a token it does not know', async () => {
    const fake = 'A'.repeat(43);
    expect((await state(fake)).status).toBe(404);
    expect((await give({ token: fake, rating: 5 })).status).toBe(404);
  });
});

describe('GET /api/web-customers/feedback (owner)', () => {
  it('averages the ratings, counts the stars and lists the newest first', async () => {
    const a = await placeOrder('Saman Silva');
    await deliver(a.id);
    await give({ token: a.token, rating: 2, comment: 'Box was crushed' });

    const res = await t.http.get('/api/web-customers/feedback').set(bearer(owner));
    expect(res.status).toBe(200);
    const body = FeedbackSummaryResponseSchema.parse(res.body);

    // From this file: ratings 4, 3 and 2.
    expect(body.ratedOrders).toBe(3);
    expect(body.averageRating).toBe(3);
    expect(body.starCounts).toEqual([0, 1, 1, 1, 0]);
    expect(body.deliveredOrders).toBe(3);
    expect(body.recent[0]).toMatchObject({
      orderNumber: a.orderNumber,
      customerName: 'Saman Silva',
      phone: '0771234567',
      rating: 2,
      comment: 'Box was crushed',
    });
  });

  it('is for the owner only', async () => {
    expect((await t.http.get('/api/web-customers/feedback').set(bearer(worker))).status).toBe(403);
  });
});
