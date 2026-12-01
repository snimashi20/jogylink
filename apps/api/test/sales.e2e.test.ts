import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products } from '@jogylink/db';
import { SaleResponseSchema, SalesSummaryResponseSchema } from '@jogylink/shared';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

describe('M5 — Sales, Receipt & Signature API', () => {
  let t: TestApp;
  let workerToken: string;
  let ownerToken: string;
  let shopId: string;
  let kaluDodolId: string;
  let aluwaId: string;

  beforeAll(async () => {
    t = await createTestApp();
    workerToken = await t.workerToken();
    ownerToken = await t.ownerToken();

    const shopRes = await t.http.post('/api/shops').set(bearer(ownerToken)).send({
      code: 'SH-0142',
      name: 'Nimal Stores',
      locality: 'Horana',
      phone: '0771234567',
      creditLimit: 10000,
    });
    expect(shopRes.status).toBe(201);
    shopId = shopRes.body.id;

    const [kd] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
    const [al] = await t.db.select().from(products).where(eq(products.sku, 'AL-12'));
    kaluDodolId = kd!.id;
    aluwaId = al!.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('computes the Section 1.8.4 worked example accurately and is idempotent by UUID', async () => {
    const saleUuid = '77777777-7777-4777-8777-777777777777';
    const payload = {
      id: saleUuid,
      receiptNo: 'INV-2026-04821',
      shopId,
      routeLabel: 'Route A  Day 3',
      lines: [
        {
          productId: kaluDodolId,
          batchCode: 'B-20260815',
          qty: 20,
          priceType: 'wholesale',
          unitCost: 120,
        },
        {
          productId: aluwaId,
          batchCode: 'B-20260902',
          qty: 10,
          priceType: 'wholesale',
          unitCost: 150,
        },
      ],
      returns: [
        {
          productName: 'Kalu Dodol 250g',
          qty: 4,
          unitPrice: 150,
          amount: 600,
          reason: 'Expired',
        },
      ],
      previousBalance: 0,
      paidAmount: 2000,
    };

    const res = await t.http.post('/api/sales').set(bearer(workerToken)).send(payload);
    expect(res.status).toBe(201);

    const sale = SaleResponseSchema.parse(res.body);
    expect(sale.goodsTotal).toBe(5000);
    expect(sale.returnsDeducted).toBe(600);
    expect(sale.netBill).toBe(4400);
    expect(sale.paidAmount).toBe(2000);
    expect(sale.outstandingBalance).toBe(2400);
    expect(sale.paymentType).toBe('part_cash');
    expect(sale.signatureReceived).toBe(false);
    expect(sale.status).toBe('completed');

    // Replay same UUID (simulating M6 offline sync retry): must return existing sale, not duplicate
    const replay = await t.http.post('/api/sales').set(bearer(workerToken)).send(payload);
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(saleUuid);

    // Record pen signature confirmation + receipt photo evidence (v2.0 §4 Step 7)
    const signed = await t.http
      .patch(`/api/sales/${saleUuid}/signature`)
      .set(bearer(workerToken))
      .send({
        signerName: 'W. Nimal Perera',
        signaturePhotoUrl: 'https://res.cloudinary.com/jogylink/receipts/INV-2026-04821.jpg',
      });
    expect(signed.status).toBe(200);
    expect(signed.body.signatureReceived).toBe(true);
    expect(signed.body.signerName).toBe('W. Nimal Perera');
    expect(signed.body.signaturePhotoUrl).toBe(
      'https://res.cloudinary.com/jogylink/receipts/INV-2026-04821.jpg',
    );

    // Fetch 48-column thermal receipt
    const receiptRes = await t.http.get(`/api/sales/${saleUuid}/receipt`).set(bearer(workerToken));
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.thermalText).toContain('JOGY PRODUCTS  (JogyLink)');
    expect(receiptRes.body.thermalText).toContain('INV-2026-04821');
    expect(receiptRes.body.thermalText).toContain('Please keep this receipt for your records');
    expect(receiptRes.body.thermalText).toContain('All prices are wholesale (trade) prices');

    // Verify A1 Dashboard Summary (Asia/Colombo calendar date)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
    const summaryRes = await t.http
      .get(`/api/sales/analytics/summary?from=${today}&to=${today}`)
      .set(bearer(workerToken));
    expect(summaryRes.status).toBe(200);
    const summary = SalesSummaryResponseSchema.parse(summaryRes.body);
    expect(summary.totalNetSales).toBe(4400);
    expect(summary.totalCashCollected).toBe(2000);
  });

  it('supports recording signature refusal (Risk R3), prevents double reversal, and validates dates', async () => {
    const createRes = await t.http
      .post('/api/sales')
      .set(bearer(workerToken))
      .send({
        shopId,
        lines: [
          {
            productId: kaluDodolId,
            batchCode: 'B-20260815',
            qty: 10,
            priceType: 'wholesale',
          },
        ],
        previousBalance: 0,
        paidAmount: 1500,
      });
    expect(createRes.status).toBe(201);
    const saleId = createRes.body.id as string;
    expect(createRes.body.receiptNo).toMatch(/^INV-\d{4}-\d{5,}$/);

    // Record signature refusal reason (Risk R3)
    const refusedRes = await t.http
      .patch(`/api/sales/${saleId}/signature`)
      .set(bearer(workerToken))
      .send({
        signatureRefusedReason: 'Shop owner absent; helper declined to sign',
      });
    expect(refusedRes.status).toBe(200);
    expect(refusedRes.body.signatureReceived).toBe(false);
    expect(refusedRes.body.signatureRefusedReason).toBe(
      'Shop owner absent; helper declined to sign',
    );

    // Controlled append-only reversal by owner
    const reverseRes = await t.http
      .post(`/api/sales/${saleId}/reverse`)
      .set(bearer(ownerToken))
      .send({ reason: 'Entered against wrong shop during route stop' });
    expect(reverseRes.status).toBe(201);
    expect(reverseRes.body.status).toBe('reversed');
    expect(reverseRes.body.reversalReason).toBe('Entered against wrong shop during route stop');

    // Reversing an already-reversed sale must return 409 Conflict and preserve original reason
    const doubleReverseRes = await t.http
      .post(`/api/sales/${saleId}/reverse`)
      .set(bearer(ownerToken))
      .send({ reason: 'Attempt to overwrite original reason' });
    expect(doubleReverseRes.status).toBe(409);

    const fetched = await t.http.get(`/api/sales/${saleId}`).set(bearer(ownerToken));
    expect(fetched.body.reversalReason).toBe('Entered against wrong shop during route stop');

    // Concurrent UUID replay must be idempotent (both return 201 with the same sale ID)
    const concurrentUuid = '88888888-8888-4888-8888-888888888888';
    const concurrentPayload = {
      id: concurrentUuid,
      shopId,
      lines: [
        {
          productId: kaluDodolId,
          batchCode: 'B-20260815',
          qty: 2,
          priceType: 'wholesale',
        },
      ],
      previousBalance: 0,
      paidAmount: 300,
    };
    const [r1, r2] = await Promise.all([
      t.http.post('/api/sales').set(bearer(workerToken)).send(concurrentPayload),
      t.http.post('/api/sales').set(bearer(workerToken)).send(concurrentPayload),
    ]);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r1.body.id).toBe(concurrentUuid);
    expect(r2.body.id).toBe(concurrentUuid);

    // Invalid date query parameters must return 400 (not 500)
    const badList = await t.http.get('/api/sales?from=garbage').set(bearer(workerToken));
    expect(badList.status).toBe(400);

    const badSummary = await t.http
      .get('/api/sales/analytics/summary?from=not-a-date')
      .set(bearer(workerToken));
    expect(badSummary.status).toBe(400);

    const badProducts = await t.http
      .get('/api/sales/analytics/products?to=2026-02-31')
      .set(bearer(workerToken));
    expect(badProducts.status).toBe(400);
  });
});
