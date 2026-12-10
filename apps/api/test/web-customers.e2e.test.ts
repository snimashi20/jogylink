import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products } from '@jogylink/db';
import { WebCustomerListResponseSchema } from '@jogylink/shared';
import { localPhone } from '../src/web-customers/web-customers.service';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/**
 * M8 CRM. The scene (Kalu Dodol at retail Rs 165):
 *   0771234567  COD x2 (330), then COD x1 (165) written as +94771234567, new city, then an
 *               unpaid card order (not a sale)               -> 1 customer, 2 orders, Rs 495
 *   0712345678  COD x1 (165)                                  -> 1 customer, 1 order
 *   0759999999  COD x1, cancelled                             -> not a customer
 */
let t: TestApp;
let owner: string;
let worker: string;
let kd: string;

function order(phone: string, extra: object = {}) {
  return t.http
    .post('/api/web-orders')
    .send({
      customerName: 'Nimal Perera',
      phone,
      addressLine: 'No. 12, Temple Road',
      city: 'Galle',
      paymentMethod: 'cod',
      items: [{ productId: kd, quantity: 1 }],
      ...extra,
    })
    .then((res) => {
      expect(res.status).toBe(201);
      return res.body as { orderNumber: string };
    });
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await t.ownerToken();
  worker = await t.workerToken();
  const [p] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
  kd = p!.id;

  await order('0771234567', { items: [{ productId: kd, quantity: 2 }] });
  await order('0712345678', { customerName: 'Saman Silva', city: 'Matara' });
  await order('+94771234567', { customerName: 'Nimal K. Perera', city: 'Hikkaduwa' });
  await order('0771234567', { paymentMethod: 'card', email: 'nimal@example.com' });

  const cancelled = await order('0759999999', { customerName: 'Kamal Fernando' });
  const list = await t.http.get('/api/web-orders').set(bearer(owner));
  const id = (list.body.items as { id: string; orderNumber: string }[]).find(
    (o) => o.orderNumber === cancelled.orderNumber,
  )!.id;
  const moved = await t.http
    .patch(`/api/web-orders/${id}/status`)
    .set(bearer(owner))
    .send({ status: 'cancelled', reason: 'Customer asked' });
  expect(moved.status).toBe(200);
});
afterAll(() => t.close());

describe('localPhone', () => {
  it('treats +94 and 0 forms of a number as the same customer', () => {
    expect(localPhone('+94771234567')).toBe('0771234567');
    expect(localPhone('0771234567')).toBe('0771234567');
  });
});

describe('GET /api/web-customers', () => {
  it('groups sales by mobile number, newest customer first, with repeat customers marked', async () => {
    const res = await t.http.get('/api/web-customers').set(bearer(owner));
    expect(res.status).toBe(200);
    const body = WebCustomerListResponseSchema.parse(res.body);

    expect(body.customers.map((c) => c.phone)).toEqual(['0771234567', '0712345678']);
    const nimal = body.customers[0]!;
    expect(nimal).toMatchObject({
      name: 'Nimal K. Perera', // from the latest order that is a sale
      city: 'Hikkaduwa',
      orders: 2,
      totalSpent: 495, // goods only, no delivery charge; the unpaid card order is left out
      repeat: true,
    });
    expect(nimal.firstOrderAt.getTime()).toBeLessThan(nimal.lastOrderAt.getTime());
    expect(body.customers[1]).toMatchObject({ name: 'Saman Silva', orders: 1, repeat: false });

    expect(body.totalCustomers).toBe(2);
    expect(body.repeatCustomers).toBe(1);
    expect(body.repeatRatePercent).toBe(50);
    expect(body.averageSpent).toBe(330); // (495 + 165) / 2
  });

  it('never lists a customer whose only order was cancelled', async () => {
    const res = await t.http.get('/api/web-customers').set(bearer(owner));
    expect(JSON.stringify(res.body)).not.toContain('0759999999');
  });

  it('is for the owner only', async () => {
    expect((await t.http.get('/api/web-customers')).status).toBe(401);
    expect((await t.http.get('/api/web-customers').set(bearer(worker))).status).toBe(403);
  });
});
