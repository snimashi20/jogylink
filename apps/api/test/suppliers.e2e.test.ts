import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products } from '@jogylink/db';
import {
  SupplierListResponseSchema,
  SupplierPriceHistoryResponseSchema,
  SupplierResponseSchema,
} from '@jogylink/shared';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let ownerToken: string;
let workerToken: string;
let productAId: string;
let productBId: string;

beforeAll(async () => {
  t = await createTestApp();
  ownerToken = await t.ownerToken();
  workerToken = await t.workerToken();

  const [pa] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
  const [pb] = await t.db.select().from(products).where(eq(products.sku, 'AL-12'));
  productAId = pa!.id;
  productBId = pb!.id;
});

afterAll(() => t.close());

describe('Suppliers API (M2)', () => {
  it('requires authentication and restricts all routes to the owner', async () => {
    expect((await t.http.get('/api/suppliers')).status).toBe(401);
    expect((await t.http.get('/api/suppliers').set(bearer(workerToken))).status).toBe(403);
    expect(
      (
        await t.http
          .post('/api/suppliers')
          .set(bearer(workerToken))
          .send({ code: 'SUP-W', name: 'Blocked', deliveryMethod: 'doorstep' })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.http
          .patch('/api/suppliers/00000000-0000-4000-8000-000000000001/rating')
          .set(bearer(workerToken))
          .send({ qualityRating: 4 })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.http
          .get('/api/suppliers/00000000-0000-4000-8000-000000000001/price-history')
          .set(bearer(workerToken))
      ).status,
    ).toBe(403);
    expect(
      (
        await t.http
          .delete('/api/suppliers/00000000-0000-4000-8000-000000000001')
          .set(bearer(workerToken))
      ).status,
    ).toBe(403);
  });

  it('creates, normalises, lists, searches, filters, and updates suppliers', async () => {
    const createDoorstep = await t.http.post('/api/suppliers').set(bearer(ownerToken)).send({
      code: ' sup-kandy-1 ',
      name: 'Kandy Sweets Co',
      contactPerson: 'Nimal Perera',
      phone: '+94 77 111 2222',
      email: 'orders@kandysweets.lk',
      address: 'Peradeniya Road, Kandy',
      deliveryMethod: 'doorstep',
      returnTerms: 'Full credit for expired packs returned within 7 days',
      leadTimeDays: 2,
    });
    expect(createDoorstep.status).toBe(201);
    const s1 = SupplierResponseSchema.parse(createDoorstep.body);
    expect(s1.code).toBe('SUP-KANDY-1');
    expect(s1.deliveryMethod).toBe('doorstep');
    expect(s1.returnTerms).toContain('Full credit');
    expect(s1.qualityRating).toBeNull();
    expect(s1.ratingUpdatedAt).toBeNull();

    const createCourier = await t.http.post('/api/suppliers').set(bearer(ownerToken)).send({
      code: 'SUP-MATARA-1',
      name: 'Matara Treacle Producers',
      deliveryMethod: 'courier',
      qualityRating: 4,
      qualityNotes: 'Packed well for courier transit',
    });
    expect(createCourier.status).toBe(201);
    const s2 = SupplierResponseSchema.parse(createCourier.body);
    expect(s2.qualityRating).toBe(4);
    expect(s2.ratingUpdatedAt).not.toBeNull();

    const dup = await t.http.post('/api/suppliers').set(bearer(ownerToken)).send({
      code: 'sup-kandy-1',
      name: 'Duplicate Code',
      deliveryMethod: 'courier',
    });
    expect(dup.status).toBe(409);

    const byId = await t.http.get(`/api/suppliers/${s1.id}`).set(bearer(ownerToken));
    expect(byId.status).toBe(200);
    expect(SupplierResponseSchema.parse(byId.body).id).toBe(s1.id);

    const courierList = await t.http
      .get('/api/suppliers?deliveryMethod=courier&page=1&pageSize=10')
      .set(bearer(ownerToken));
    expect(courierList.status).toBe(200);
    const parsedCourierList = SupplierListResponseSchema.parse(courierList.body);
    expect(parsedCourierList.items.map((x) => x.id)).toEqual([s2.id]);

    const searched = await t.http.get('/api/suppliers?query=Nimal').set(bearer(ownerToken));
    expect(searched.status).toBe(200);
    expect(SupplierListResponseSchema.parse(searched.body).items.map((x) => x.id)).toEqual([s1.id]);

    const searchedByPhone = await t.http
      .get('/api/suppliers?query=111%202222')
      .set(bearer(ownerToken));
    expect(searchedByPhone.status).toBe(200);
    expect(SupplierListResponseSchema.parse(searchedByPhone.body).items.map((x) => x.id)).toEqual([
      s1.id,
    ]);

    const updated = await t.http
      .patch(`/api/suppliers/${s1.id}`)
      .set(bearer(ownerToken))
      .send({ phone: '+94 77 999 0000', isActive: false });
    expect(updated.status).toBe(200);
    expect(SupplierResponseSchema.parse(updated.body).isActive).toBe(false);

    const inactiveList = await t.http.get('/api/suppliers?active=false').set(bearer(ownerToken));
    expect(SupplierListResponseSchema.parse(inactiveList.body).items.map((x) => x.id)).toEqual([
      s1.id,
    ]);

    // Re-activate s1 for later tests
    await t.http.patch(`/api/suppliers/${s1.id}`).set(bearer(ownerToken)).send({ isActive: true });

    const codeCollisionOnUpdate = await t.http
      .patch(`/api/suppliers/${s2.id}`)
      .set(bearer(ownerToken))
      .send({ code: 'SUP-KANDY-1' });
    expect(codeCollisionOnUpdate.status).toBe(409);

    expect(
      (
        await t.http
          .get('/api/suppliers/00000000-0000-4000-8000-000000000099')
          .set(bearer(ownerToken))
      ).status,
    ).toBe(404);
    expect((await t.http.get('/api/suppliers/not-a-uuid').set(bearer(ownerToken))).status).toBe(
      400,
    );
  });

  it('updates quality rating with validation and timestamp tracking', async () => {
    const created = await t.http
      .post('/api/suppliers')
      .set(bearer(ownerToken))
      .send({ code: 'SUP-RATE-1', name: 'Rating Test Co', deliveryMethod: 'doorstep' });
    const supplier = SupplierResponseSchema.parse(created.body);

    const badLow = await t.http
      .patch(`/api/suppliers/${supplier.id}/rating`)
      .set(bearer(ownerToken))
      .send({ qualityRating: 0 });
    expect(badLow.status).toBe(400);

    const badHigh = await t.http
      .patch(`/api/suppliers/${supplier.id}/rating`)
      .set(bearer(ownerToken))
      .send({ qualityRating: 6 });
    expect(badHigh.status).toBe(400);

    const rated = await t.http
      .patch(`/api/suppliers/${supplier.id}/rating`)
      .set(bearer(ownerToken))
      .send({ qualityRating: 5, qualityNotes: 'Zero damaged units in last 3 deliveries' });
    expect(rated.status).toBe(200);
    const updated = SupplierResponseSchema.parse(rated.body);
    expect(updated.qualityRating).toBe(5);
    expect(updated.qualityNotes).toBe('Zero damaged units in last 3 deliveries');
    expect(updated.ratingUpdatedAt).not.toBeNull();
  });

  it('returns supplier price history with previousPurchasePrice per product and blocks unsafe deletion', async () => {
    const created = await t.http
      .post('/api/suppliers')
      .set(bearer(ownerToken))
      .send({ code: 'SUP-HIST-1', name: 'Price History Makers', deliveryMethod: 'doorstep' });
    const supplier = SupplierResponseSchema.parse(created.body);

    // Unused supplier can be deleted cleanly
    const temp = await t.http
      .post('/api/suppliers')
      .set(bearer(ownerToken))
      .send({ code: 'SUP-TEMP-DEL', name: 'Deletable Co', deliveryMethod: 'courier' });
    const tempId = SupplierResponseSchema.parse(temp.body).id;
    const delUnused = await t.http.delete(`/api/suppliers/${tempId}`).set(bearer(ownerToken));
    expect(delUnused.status).toBe(200);
    expect((await t.http.get(`/api/suppliers/${tempId}`).set(bearer(ownerToken))).status).toBe(404);

    // Record 3 batches for supplier (2 for productA, 1 for productB) in chronological order
    await t.http.post('/api/batches').set(bearer(ownerToken)).send({
      batchCode: 'B-HIST-001',
      productId: productAId,
      supplierId: supplier.id,
      qtyReceived: 40,
      purchasePrice: 110,
      productionDate: '2026-11-01',
      expiryDate: '2027-02-01',
      receivedAt: '2026-11-02T09:00:00Z',
    });

    await t.http.post('/api/batches').set(bearer(ownerToken)).send({
      batchCode: 'B-HIST-002',
      productId: productBId,
      supplierId: supplier.id,
      qtyReceived: 25,
      purchasePrice: 155.5,
      productionDate: '2026-11-10',
      expiryDate: '2027-02-20',
      receivedAt: '2026-11-11T09:00:00Z',
    });

    await t.http.post('/api/batches').set(bearer(ownerToken)).send({
      batchCode: 'B-HIST-003',
      productId: productAId,
      supplierId: supplier.id,
      qtyReceived: 60,
      purchasePrice: 118.25,
      productionDate: '2026-12-01',
      expiryDate: '2027-03-10',
      receivedAt: '2026-12-02T09:00:00Z',
    });

    const histRes = await t.http
      .get(`/api/suppliers/${supplier.id}/price-history`)
      .set(bearer(ownerToken));
    expect(histRes.status).toBe(200);
    const history = SupplierPriceHistoryResponseSchema.parse(histRes.body);
    expect(history.supplierId).toBe(supplier.id);
    expect(history.items.map((i) => i.batchCode)).toEqual([
      'B-HIST-003',
      'B-HIST-002',
      'B-HIST-001',
    ]);
    expect(history.items[0]?.purchasePrice).toBe(118.25);
    expect(history.items[0]?.previousPurchasePrice).toBe(110);
    expect(history.items[1]?.purchasePrice).toBe(155.5);
    expect(history.items[1]?.previousPurchasePrice).toBeNull();
    expect(history.items[2]?.purchasePrice).toBe(110);
    expect(history.items[2]?.previousPurchasePrice).toBeNull();

    // Deleting supplier with batches must be rejected with 409
    const delUsed = await t.http.delete(`/api/suppliers/${supplier.id}`).set(bearer(ownerToken));
    expect(delUsed.status).toBe(409);
  });
});
