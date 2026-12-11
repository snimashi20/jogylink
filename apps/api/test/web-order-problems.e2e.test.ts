import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { products } from '@jogylink/db';
import {
  CustomerProblemListSchema,
  WEB_DELIVERY_CHARGE,
  WebOrderProblemListSchema,
} from '@jogylink/shared';
import { problemDoneSmsText } from '../src/web-orders/order-sms';
import { LogSmsSender, SMS_SENDER } from '../src/sms/sms-sender';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/**
 * M8 (A8) — "Record a problem" on a delivered website order: the customer's return, the food
 * way (photos, then a refund or a free replacement; the pack does not come back).
 */
let t: TestApp;
let owner: string;
let worker: string;
let kd: string;
let al: string;

const move = (id: string, body: object) =>
  t.http.patch(`/api/web-orders/${id}/status`).set(bearer(owner)).send(body);
const record = (id: string, body: object, token = owner) =>
  t.http.post(`/api/web-orders/${id}/problems`).set(bearer(token)).send(body);
const done = (problemId: string, body: object = {}) =>
  t.http.patch(`/api/web-orders/problems/${problemId}/done`).set(bearer(owner)).send(body);
const sms = () => t.moduleRef.get<LogSmsSender>(SMS_SENDER, { strict: false });

/** 2 x Kalu Dodol (Rs 165) + 1 x Aluwa (Rs 220) = 550, plus delivery. */
async function placeOrder() {
  const res = await t.http.post('/api/web-orders').send({
    customerName: 'Nimal Perera',
    phone: '0771234567',
    addressLine: 'No. 12, Temple Road',
    city: 'Galle',
    paymentMethod: 'cod',
    items: [
      { productId: kd, quantity: 2 },
      { productId: al, quantity: 1 },
    ],
  });
  expect(res.status).toBe(201);
  const order = await t.http
    .get('/api/web-orders')
    .set(bearer(owner))
    .then((r) =>
      (r.body.items as { id: string; orderNumber: string }[]).find(
        (o) => o.orderNumber === res.body.orderNumber,
      ),
    );
  return {
    id: order!.id,
    orderNumber: order!.orderNumber,
    token: res.body.trackingToken as string,
    kdLine: kd,
    alLine: al,
  };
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
  const [p1] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
  const [p2] = await t.db.select().from(products).where(eq(products.sku, 'AL-12'));
  kd = p1!.id;
  al = p2!.id;
});
afterAll(() => t.close());

describe('SMS text', () => {
  it('says what was done, in one SMS', () => {
    const refund = problemDoneSmsText('WO-2026-00042', { resolution: 'refund', refundAmount: 165 });
    expect(refund).toContain('refunded Rs 165.00 for order WO-2026-00042');
    expect(refund.length).toBeLessThanOrEqual(160);
    const swap = problemDoneSmsText('WO-2026-00042', {
      resolution: 'replacement',
      refundAmount: null,
    });
    expect(swap).toContain('replacement for order WO-2026-00042');
    expect(swap.length).toBeLessThanOrEqual(160);
  });
});

describe('record a problem', () => {
  it('only for a delivered order', async () => {
    const o = await placeOrder();
    const res = await record(o.id, {
      reason: 'damaged',
      lines: [{ productId: o.kdLine, quantity: 1 }],
      resolution: 'replacement',
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/delivered/);
  });

  it('records a refund, settles it with a reference and texts the customer once', async () => {
    const o = await placeOrder();
    await deliver(o.id);

    const res = await record(o.id, {
      reason: 'damaged',
      lines: [{ productId: o.kdLine, quantity: 1 }],
      note: '  Box crushed, photo on WhatsApp  ',
      resolution: 'refund',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      reason: 'damaged',
      lines: [{ productId: o.kdLine, productName: expect.any(String), quantity: 1 }],
      note: 'Box crushed, photo on WhatsApp',
      resolution: 'refund',
      refundAmount: 165,
      status: 'open',
      doneAt: null,
    });

    const missingReference = await done(res.body.id);
    expect(missingReference.status).toBe(400);
    const settled = await done(res.body.id, { reference: 'BOC 123456' });
    expect(settled.status).toBe(200);
    expect(settled.body).toMatchObject({ status: 'done', reference: 'BOC 123456' });
    await vi.waitFor(() =>
      expect(
        sms().sent.filter((m) =>
          m.message.includes(`refunded Rs 165.00 for order ${o.orderNumber}`),
        ),
      ).toHaveLength(1),
    );

    const again = await done(res.body.id);
    expect(again.status).toBe(409);
    await new Promise((r) => setTimeout(r, 100));
    expect(
      sms().sent.filter((m) => m.message.includes(o.orderNumber) && m.message.includes('refunded')),
    ).toHaveLength(1);

    const list = WebOrderProblemListSchema.parse(
      (await t.http.get(`/api/web-orders/${o.id}/problems`).set(bearer(owner))).body,
    );
    expect(list).toHaveLength(1);
    const updatedOrder = await t.http.get('/api/web-orders').set(bearer(owner));
    const unchanged = (
      updatedOrder.body.items as { id: string; status: string; paymentStatus: string }[]
    ).find((item) => item.id === o.id);
    expect(unchanged).toMatchObject({ status: 'delivered', paymentStatus: 'awaiting_collection' });
  });

  it('calculates the full-order refund with delivery and ignores a client-supplied amount', async () => {
    const o = await placeOrder();
    await deliver(o.id);

    const res = await record(o.id, {
      reason: 'wrong_item',
      lines: [
        { productId: o.kdLine, quantity: 2 },
        { productId: o.alLine, quantity: 1 },
      ],
      resolution: 'refund',
      refundAmount: 1,
    });

    expect(res.status).toBe(201);
    expect(res.body.refundAmount).toBe(550 + WEB_DELIVERY_CHARGE);
  });

  it('records a replacement and texts the customer when it is sent', async () => {
    const o = await placeOrder();
    await deliver(o.id);
    const res = await record(o.id, {
      reason: 'wrong_item',
      lines: [{ productId: o.alLine, quantity: 1 }],
      resolution: 'replacement',
    });
    expect(res.status).toBe(201);
    expect(res.body.refundAmount).toBeNull();
    expect((await done(res.body.id)).status).toBe(200);
    await vi.waitFor(() =>
      expect(
        sms().sent.some((m) => m.message.includes(`replacement for order ${o.orderNumber}`)),
      ).toBe(true),
    );
  });

  it('never reports more units than were ordered, across problems', async () => {
    const o = await placeOrder();
    await deliver(o.id);
    const one = { reason: 'damaged', resolution: 'replacement' };
    expect(
      (await record(o.id, { ...one, lines: [{ productId: o.kdLine, quantity: 3 }] })).status,
    ).toBe(409);
    expect(
      (await record(o.id, { ...one, lines: [{ productId: o.kdLine, quantity: 2 }] })).status,
    ).toBe(201);
    const third = await record(o.id, { ...one, lines: [{ productId: o.kdLine, quantity: 1 }] });
    expect(third.status).toBe(409);
    expect(third.body.message).toMatch(/already reported/);
  });

  it('calculates partial refunds from the chosen products without exceeding the order total', async () => {
    const o = await placeOrder();
    await deliver(o.id);
    const total = 550 + WEB_DELIVERY_CHARGE;
    const refund = (productId: string, quantity = 1) =>
      record(o.id, {
        reason: 'expired',
        lines: [{ productId, quantity }],
        resolution: 'refund',
      });
    const first = await refund(o.kdLine, 2);
    expect(first.status).toBe(201);
    expect(first.body.refundAmount).toBe(330);
    const second = await refund(o.alLine);
    expect(second.status).toBe(201);
    expect(second.body.refundAmount).toBe(220);
    const excessQuantity = await refund(o.alLine);
    expect(excessQuantity.status).toBe(409);
    expect(excessQuantity.body.message).toMatch(/already reported/);
    expect(330 + 220).toBeLessThan(total);
  });

  it('accepts the calculated refund and rejects an empty or unrelated item selection', async () => {
    const o = await placeOrder();
    await deliver(o.id);
    const refund = await record(o.id, {
      reason: 'missing',
      lines: [{ productId: o.kdLine, quantity: 1 }],
      resolution: 'refund',
    });
    expect(refund.status).toBe(201);
    expect(refund.body.refundAmount).toBe(165);
    expect(
      (await record(o.id, { reason: 'missing', lines: [], resolution: 'replacement' })).status,
    ).toBe(400);
    const [notOnOrder] = await t.db.select().from(products).where(eq(products.sku, 'KD-500'));
    expect(
      (
        await record(o.id, {
          reason: 'missing',
          lines: [{ productId: notOnOrder!.id, quantity: 1 }],
          resolution: 'replacement',
        })
      ).status,
    ).toBe(400);
  });

  it('is for the owner only', async () => {
    const o = await placeOrder();
    expect((await record(o.id, {}, worker)).status).toBe(403);
    expect((await t.http.get(`/api/web-orders/${o.id}/problems`).set(bearer(worker))).status).toBe(
      403,
    );
  });
});

describe('GET /api/web-orders/track/problems (customer, by tracking token)', () => {
  const mine = (token: string) => t.http.get('/api/web-orders/track/problems').query({ token });

  it('shows the customer their problem and its outcome, without the owner note or reference', async () => {
    const o = await placeOrder();
    await deliver(o.id);
    expect((await mine(o.token)).body).toEqual([]);

    const res = await record(o.id, {
      reason: 'damaged',
      lines: [{ productId: o.kdLine, quantity: 1 }],
      note: 'Owner only: customer sounded upset',
      resolution: 'refund',
    });
    const open = CustomerProblemListSchema.parse((await mine(o.token)).body);
    expect(open).toEqual([
      {
        reason: 'damaged',
        lines: [{ productName: expect.any(String), quantity: 1 }],
        resolution: 'refund',
        refundAmount: 165,
        status: 'open',
        createdAt: expect.any(Date),
      },
    ]);

    await done(res.body.id, { reference: 'BOC 999' });
    const raw = (await mine(o.token)).body;
    expect(raw[0].status).toBe('done');
    expect(JSON.stringify(raw)).not.toMatch(/Owner only|BOC 999|webOrderId|createdBy/);
  });

  it('says nothing about a token it does not know', async () => {
    expect((await mine('A'.repeat(43))).status).toBe(404);
    expect((await mine('short')).status).toBe(400);
  });
});
