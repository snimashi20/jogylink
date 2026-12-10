import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batches, products, suppliers } from '@jogylink/db';
import { ChannelProfitReportResponseSchema, WebOrderSummaryResponseSchema } from '@jogylink/shared';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/**
 * M8 dashboard widget and "Profit split by channel" report.
 *
 * The scene (all today):
 *   Shops    one POS sale: 20 x Kalu Dodol at wholesale Rs 150, batch cost Rs 120
 *            -> revenue 3,000, cost 2,400, profit 600 (20%)
 *   Website  COD  2 x Kalu Dodol at retail Rs 165 = 330, latest batch cost Rs 120 -> cost 240
 *            COD  1 x Aluwa at retail Rs 220 = 220, no batch received -> cost unknown
 *            card 1 x Kalu Dodol, payment still pending          -> not a sale
 *            COD  1 x Kalu Dodol, cancelled                       -> not a sale
 *            -> 2 orders, revenue 550, known cost 240, one line without a cost
 */
let t: TestApp;
let owner: string;
let worker: string;

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());

function order(productId: string, quantity: number, extra: object = {}) {
  return t.http
    .post('/api/web-orders')
    .send({
      customerName: 'Nimal Perera',
      phone: '0771234567',
      addressLine: 'No. 12, Temple Road',
      city: 'Galle',
      paymentMethod: 'cod',
      items: [{ productId, quantity }],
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

  const [kd] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
  const [al] = await t.db.select().from(products).where(eq(products.sku, 'AL-12'));

  // An older, dearer batch and a newer one: the report must use the NEWEST purchase price.
  const [supplier] = await t.db
    .insert(suppliers)
    .values({ code: 'SUP-T1', name: 'Test Producer', deliveryMethod: 'doorstep' })
    .returning();
  await t.db.insert(batches).values([
    {
      batchCode: 'B-OLD',
      productId: kd!.id,
      supplierId: supplier!.id,
      qtyReceived: 50,
      purchasePrice: '130.00',
      productionDate: '2026-10-01',
      expiryDate: '2027-01-01',
      receivedAt: new Date('2026-10-02T09:00:00+05:30'),
    },
    {
      batchCode: 'B-NEW',
      productId: kd!.id,
      supplierId: supplier!.id,
      qtyReceived: 50,
      purchasePrice: '120.00',
      productionDate: '2026-11-01',
      expiryDate: '2027-02-01',
      receivedAt: new Date('2026-11-02T09:00:00+05:30'),
    },
  ]);

  const shop = await t.http.post('/api/shops').set(bearer(owner)).send({
    code: 'SH-0901',
    name: 'Perera Stores',
    locality: 'Galle',
    phone: '0771234567',
    creditLimit: 10000,
  });
  expect(shop.status).toBe(201);
  const sale = await t.http
    .post('/api/sales')
    .set(bearer(worker))
    .send({
      id: '99999999-9999-4999-8999-999999999999',
      receiptNo: 'INV-2026-09001',
      shopId: shop.body.id,
      routeLabel: 'Route A',
      lines: [
        { productId: kd!.id, batchCode: 'B-NEW', qty: 20, priceType: 'wholesale', unitCost: 120 },
      ],
      returns: [],
      previousBalance: 0,
      paidAmount: 3000,
    });
  expect(sale.status).toBe(201);

  await order(kd!.id, 2);
  await order(al!.id, 1);
  await order(kd!.id, 1, { paymentMethod: 'card', email: 'nimal@example.com' });
  const cancelled = await order(kd!.id, 1);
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

describe('GET /api/web-orders/analytics/summary (New website orders widget)', () => {
  it('counts only orders that are a sale, without the delivery charge', async () => {
    const res = await t.http
      .get('/api/web-orders/analytics/summary')
      .query({ from: today, to: today })
      .set(bearer(owner));
    expect(res.status).toBe(200);
    const body = WebOrderSummaryResponseSchema.parse(res.body);
    expect(body.ordersInRange).toBe(2);
    expect(body.valueInRange).toBe(550);
    expect(body.codOrders).toBe(2);
    expect(body.cardOrders).toBe(0);
    // The two COD orders are still "new"; the unpaid card order is not waiting on the owner.
    expect(body.awaitingConfirmation).toBe(2);
  });

  it('defaults to today and is empty for a day with no orders', async () => {
    const res = await t.http
      .get('/api/web-orders/analytics/summary')
      .query({ from: '2026-01-01', to: '2026-01-01' })
      .set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.ordersInRange).toBe(0);
    expect(res.body.valueInRange).toBe(0);
  });

  it('is for the owner only', async () => {
    expect((await t.http.get('/api/web-orders/analytics/summary')).status).toBe(401);
    const res = await t.http.get('/api/web-orders/analytics/summary').set(bearer(worker));
    expect(res.status).toBe(403);
  });
});

describe('GET /api/web-orders/analytics/channels (Profit split by channel)', () => {
  it('splits revenue, cost and profit between shops and the website', async () => {
    const res = await t.http
      .get('/api/web-orders/analytics/channels')
      .query({ from: today, to: today })
      .set(bearer(owner));
    expect(res.status).toBe(200);
    const body = ChannelProfitReportResponseSchema.parse(res.body);

    const shops = body.rows.find((r) => r.channel === 'shops')!;
    expect(shops).toMatchObject({
      transactions: 1,
      unitsSold: 20,
      revenue: 3000,
      estimatedCost: 2400,
      grossProfit: 600,
      marginPercent: 20,
      linesWithoutCost: 0,
    });

    const web = body.rows.find((r) => r.channel === 'website')!;
    expect(web).toMatchObject({
      transactions: 2,
      unitsSold: 3,
      revenue: 550,
      estimatedCost: 240, // newest batch Rs 120, not the older Rs 130
      grossProfit: 310,
      linesWithoutCost: 1, // Aluwa has no batch yet
    });

    expect(shops.revenueSharePercent).toBeCloseTo(84.5, 1);
    expect(web.revenueSharePercent).toBeCloseTo(15.5, 1);
    expect(body.totalRevenue).toBe(3550);
    expect(body.totalGrossProfit).toBe(910);
  });

  it('returns both channels with zeros for an empty range', async () => {
    const res = await t.http
      .get('/api/web-orders/analytics/channels')
      .query({ from: '2026-01-01', to: '2026-01-02' })
      .set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(2);
    expect(res.body.totalRevenue).toBe(0);
  });

  it('is for the owner only', async () => {
    const res = await t.http.get('/api/web-orders/analytics/channels').set(bearer(worker));
    expect(res.status).toBe(403);
  });
});
