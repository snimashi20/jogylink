import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products, suppliers } from '@jogylink/db';
import {
  ProductSupplierListResponseSchema,
  ProductSupplierResponseSchema,
  ReorderSupplierOptionSchema,
} from '@jogylink/shared';
import { DrizzleSupplierSource } from '../src/product-suppliers/drizzle-supplier.source';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let ownerToken: string;
let workerToken: string;
let productAId: string;
let productBId: string;
let inactiveProductId: string;
let supplierAId: string;
let supplierBId: string;
let supplierCId: string;
let inactiveSupplierId: string;

beforeAll(async () => {
  t = await createTestApp();
  ownerToken = await t.ownerToken();
  workerToken = await t.workerToken();

  const [pa] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
  const [pb] = await t.db.select().from(products).where(eq(products.sku, 'AL-12'));
  const [pc] = await t.db.select().from(products).where(eq(products.sku, 'TG-100'));
  productAId = pa!.id;
  productBId = pb!.id;
  inactiveProductId = pc!.id;
  await t.db.update(products).set({ active: false }).where(eq(products.id, inactiveProductId));

  const insertedSuppliers = await t.db
    .insert(suppliers)
    .values([
      {
        code: 'SUP-PS-1',
        name: 'Kandy Sweets Producers',
        deliveryMethod: 'doorstep',
        leadTimeDays: 2,
        qualityRating: 5,
      },
      {
        code: 'SUP-PS-2',
        name: 'Galle Treacle Co',
        deliveryMethod: 'courier',
        leadTimeDays: 5,
        qualityRating: 4,
      },
      {
        code: 'SUP-PS-3',
        name: 'Matara Confectionery',
        deliveryMethod: 'doorstep',
        leadTimeDays: 4,
      },
      {
        code: 'SUP-PS-INACTIVE',
        name: 'Paused Producer',
        deliveryMethod: 'courier',
        leadTimeDays: 7,
        isActive: false,
      },
    ])
    .returning();

  supplierAId = insertedSuppliers[0]!.id;
  supplierBId = insertedSuppliers[1]!.id;
  supplierCId = insertedSuppliers[2]!.id;
  inactiveSupplierId = insertedSuppliers[3]!.id;
});

afterAll(() => t.close());

describe('ProductSuppliers API & DrizzleSupplierSource (M2)', () => {
  it('requires owner authentication for all product-supplier routes', async () => {
    expect((await t.http.get('/api/product-suppliers')).status).toBe(401);
    expect((await t.http.get('/api/product-suppliers').set(bearer(workerToken))).status).toBe(403);
    expect(
      (
        await t.http
          .post('/api/product-suppliers')
          .set(bearer(workerToken))
          .send({ productId: productAId, supplierId: supplierAId, agreedPrice: 100 })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.http
          .patch('/api/product-suppliers/00000000-0000-4000-8000-000000000001')
          .set(bearer(workerToken))
          .send({ agreedPrice: 105 })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.http
          .delete('/api/product-suppliers/00000000-0000-4000-8000-000000000001')
          .set(bearer(workerToken))
      ).status,
    ).toBe(403);
  });

  it('creates links, defaults leadTimeDays from supplier, rejects duplicates & inactive entities', async () => {
    const res1 = await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
      productId: productAId,
      supplierId: supplierAId,
      agreedPrice: 112.75,
      moq: 20,
      isPreferred: true,
    });
    expect(res1.status).toBe(201);
    const link1 = ProductSupplierResponseSchema.parse(res1.body);
    expect(link1.agreedPrice).toBe(112.75);
    expect(link1.leadTimeDays).toBe(2); // defaulted from supplierA
    expect(link1.moq).toBe(20);
    expect(link1.isPreferred).toBe(true);
    expect(link1.qualityRating).toBe(5);

    // Duplicate (productId, supplierId) -> 409
    const dup = await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
      productId: productAId,
      supplierId: supplierAId,
      agreedPrice: 120,
    });
    expect(dup.status).toBe(409);

    // Missing & inactive rejections
    expect(
      (
        await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
          productId: '00000000-0000-4000-8000-000000000099',
          supplierId: supplierAId,
          agreedPrice: 100,
        })
      ).status,
    ).toBe(404);

    expect(
      (
        await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
          productId: inactiveProductId,
          supplierId: supplierAId,
          agreedPrice: 100,
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId: '00000000-0000-4000-8000-000000000099',
          agreedPrice: 100,
        })
      ).status,
    ).toBe(404);

    expect(
      (
        await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId: inactiveSupplierId,
          agreedPrice: 100,
        })
      ).status,
    ).toBe(409);

    // Validation errors -> 400
    expect(
      (
        await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId: supplierBId,
          agreedPrice: -10,
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId: supplierBId,
          agreedPrice: 110,
          moq: 0,
        })
      ).status,
    ).toBe(400);
  });

  it('atomically demotes the previous preferred supplier on POST and PATCH', async () => {
    // Creating supplierB as preferred for productA must demote supplierA
    const createPref = await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
      productId: productAId,
      supplierId: supplierBId,
      agreedPrice: 115.25,
      leadTimeDays: 6,
      isPreferred: true,
    });
    expect(createPref.status).toBe(201);
    const linkB = ProductSupplierResponseSchema.parse(createPref.body);
    expect(linkB.isPreferred).toBe(true);
    expect(linkB.leadTimeDays).toBe(6);

    const listAfterCreate = await t.http
      .get(`/api/product-suppliers?productId=${productAId}`)
      .set(bearer(ownerToken));
    const parsedAfterCreate = ProductSupplierListResponseSchema.parse(listAfterCreate.body);
    expect(parsedAfterCreate.items.filter((i) => i.isPreferred).map((i) => i.supplierId)).toEqual([
      supplierBId,
    ]);

    // Add supplierC as non-preferred, then promote via PATCH
    const createC = await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
      productId: productAId,
      supplierId: supplierCId,
      agreedPrice: 118,
    });
    const linkC = ProductSupplierResponseSchema.parse(createC.body);
    expect(linkC.isPreferred).toBe(false);

    const patchC = await t.http
      .patch(`/api/product-suppliers/${linkC.id}`)
      .set(bearer(ownerToken))
      .send({ isPreferred: true, moq: 15, agreedPrice: 114.5 });
    expect(patchC.status).toBe(200);
    const updatedC = ProductSupplierResponseSchema.parse(patchC.body);
    expect(updatedC.isPreferred).toBe(true);
    expect(updatedC.moq).toBe(15);
    expect(updatedC.agreedPrice).toBe(114.5);

    const preferredOnly = await t.http
      .get(`/api/product-suppliers?productId=${productAId}&isPreferred=true`)
      .set(bearer(ownerToken));
    expect(
      ProductSupplierListResponseSchema.parse(preferredOnly.body).items.map((i) => i.supplierId),
    ).toEqual([supplierCId]);
  });

  it('implements M3 SupplierSource accurately via DrizzleSupplierSource and supports delete', async () => {
    const source = t.moduleRef.get(DrizzleSupplierSource);

    // Add a link for productB too
    const linkBRes = await t.http.post('/api/product-suppliers').set(bearer(ownerToken)).send({
      productId: productBId,
      supplierId: supplierAId,
      agreedPrice: 160.5,
      isPreferred: true,
    });
    const linkB = ProductSupplierResponseSchema.parse(linkBRes.body);

    const options = await source.productOptions([productAId, productBId]);
    expect(options.length).toBe(4);
    for (const opt of options) {
      const { productId: _pid, ...reorderOpt } = opt;
      expect(() => ReorderSupplierOptionSchema.parse(reorderOpt)).not.toThrow();
    }

    const productAOptions = options.filter((o) => o.productId === productAId);
    expect(productAOptions[0]?.supplierId).toBe(supplierCId);
    expect(productAOptions[0]?.isPreferred).toBe(true);
    expect(productAOptions[0]?.price).toBe(114.5);

    // Deactivating supplierC hides it from active productOptions, while suppliers(ids) still finds its name
    await t.db.update(suppliers).set({ isActive: false }).where(eq(suppliers.id, supplierCId));
    try {
      const activeOnly = await source.productOptions([productAId]);
      expect(activeOnly.map((o) => o.supplierId)).not.toContain(supplierCId);

      const refs = await source.suppliers([supplierCId, supplierAId, inactiveSupplierId]);
      expect(refs.get(supplierCId)?.name).toBe('Matara Confectionery');
      expect(refs.get(supplierAId)?.name).toBe('Kandy Sweets Producers');
      expect(refs.get(inactiveSupplierId)?.name).toBe('Paused Producer');
    } finally {
      await t.db.update(suppliers).set({ isActive: true }).where(eq(suppliers.id, supplierCId));
    }

    // Delete linkB and confirm 404 afterwards
    const del = await t.http.delete(`/api/product-suppliers/${linkB.id}`).set(bearer(ownerToken));
    expect(del.status).toBe(200);
    expect(
      (await t.http.get(`/api/product-suppliers/${linkB.id}`).set(bearer(ownerToken))).status,
    ).toBe(404);
  });
});
