import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batches, products, stockBalances, stockMovements, users } from '@jogylink/db';
import {
  BatchListResponseSchema,
  BatchResponseSchema,
  StockValueResponseSchema,
  SupplierResponseSchema,
  businessDay,
} from '@jogylink/shared';
import { BatchLookupService } from '../src/batches/batch-lookup.service';
import { STOCK_RECEIPT_PORT } from '../src/stock/stock.ports';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let ownerToken: string;
let workerToken: string;
let ownerId: string;
let productAId: string;
let productBId: string;
let inactiveProductId: string;
let supplierId: string;
let inactiveSupplierId: string;

beforeAll(async () => {
  t = await createTestApp();
  ownerToken = await t.ownerToken();
  workerToken = await t.workerToken();

  const [owner] = await t.db.select().from(users).where(eq(users.username, 'owner'));
  ownerId = owner!.id;

  const [pa] = await t.db.select().from(products).where(eq(products.sku, 'KD-250'));
  const [pb] = await t.db.select().from(products).where(eq(products.sku, 'AL-12'));
  const [pc] = await t.db.select().from(products).where(eq(products.sku, 'TG-100'));
  productAId = pa!.id;
  productBId = pb!.id;
  inactiveProductId = pc!.id;
  await t.db.update(products).set({ active: false }).where(eq(products.id, inactiveProductId));

  const s1 = await t.http
    .post('/api/suppliers')
    .set(bearer(ownerToken))
    .send({ code: 'SUP-B1', name: 'Batch Supplier One', deliveryMethod: 'doorstep' });
  supplierId = SupplierResponseSchema.parse(s1.body).id;

  const s2 = await t.http
    .post('/api/suppliers')
    .set(bearer(ownerToken))
    .send({ code: 'SUP-B2', name: 'Inactive Batch Supplier', deliveryMethod: 'courier' });
  inactiveSupplierId = SupplierResponseSchema.parse(s2.body).id;
  await t.http
    .patch(`/api/suppliers/${inactiveSupplierId}`)
    .set(bearer(ownerToken))
    .send({ isActive: false });
});

afterAll(() => t.close());

describe('Batches & Goods Received API (M2)', () => {
  it('requires authentication and restricts routes to the owner', async () => {
    expect((await t.http.get('/api/batches')).status).toBe(401);
    expect((await t.http.get('/api/batches').set(bearer(workerToken))).status).toBe(403);
    expect(
      (
        await t.http.post('/api/batches').set(bearer(workerToken)).send({
          productId: productAId,
          supplierId,
          qtyReceived: 10,
          purchasePrice: 100,
          productionDate: '2026-12-01',
          expiryDate: '2027-02-01',
        })
      ).status,
    ).toBe(403);
  });

  it('records goods received with manual code, recordedBy, and rejects duplicates & bad inputs', async () => {
    const created = await t.http.post('/api/batches').set(bearer(ownerToken)).send({
      batchCode: ' b-manual-01 ',
      productId: productAId,
      supplierId,
      qtyReceived: 80,
      purchasePrice: 112.75,
      productionDate: '2026-12-01',
      expiryDate: '2027-03-01',
      notes: 'Delivered in sealed cartons',
    });
    expect(created.status).toBe(201);
    const batch = BatchResponseSchema.parse(created.body);
    expect(batch.batchCode).toBe('B-MANUAL-01');
    expect(batch.purchasePrice).toBe(112.75);
    expect(batch.recordedBy).toBe(ownerId);
    expect(batch.held).toBe(false);

    // Duplicate manual batchCode -> 409
    const dup = await t.http.post('/api/batches').set(bearer(ownerToken)).send({
      batchCode: 'B-MANUAL-01',
      productId: productAId,
      supplierId,
      qtyReceived: 20,
      purchasePrice: 112.75,
      productionDate: '2026-12-01',
      expiryDate: '2027-03-01',
    });
    expect(dup.status).toBe(409);

    // Invalid quantity, price, and dates -> 400
    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId,
          qtyReceived: 0,
          purchasePrice: 100,
          productionDate: '2026-12-01',
          expiryDate: '2027-03-01',
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId,
          qtyReceived: 10,
          purchasePrice: -5,
          productionDate: '2026-12-01',
          expiryDate: '2027-03-01',
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId,
          qtyReceived: 10,
          purchasePrice: 100,
          productionDate: '2026-12-10',
          expiryDate: '2026-12-10',
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId,
          qtyReceived: 10,
          purchasePrice: 100,
          productionDate: '2026-02-31',
          expiryDate: '2026-04-01',
        })
      ).status,
    ).toBe(400);

    // Missing & inactive product/supplier rejections
    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: '00000000-0000-4000-8000-000000000099',
          supplierId,
          qtyReceived: 10,
          purchasePrice: 100,
          productionDate: '2026-12-01',
          expiryDate: '2027-03-01',
        })
      ).status,
    ).toBe(404);

    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: inactiveProductId,
          supplierId,
          qtyReceived: 10,
          purchasePrice: 100,
          productionDate: '2026-12-01',
          expiryDate: '2027-03-01',
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId: '00000000-0000-4000-8000-000000000099',
          qtyReceived: 10,
          purchasePrice: 100,
          productionDate: '2026-12-01',
          expiryDate: '2027-03-01',
        })
      ).status,
    ).toBe(404);

    expect(
      (
        await t.http.post('/api/batches').set(bearer(ownerToken)).send({
          productId: productAId,
          supplierId: inactiveSupplierId,
          qtyReceived: 10,
          purchasePrice: 100,
          productionDate: '2026-12-01',
          expiryDate: '2027-03-01',
        })
      ).status,
    ).toBe(409);
  });

  it('auto-generates unique sequential batch codes in Colombo business time even under concurrency', async () => {
    // 2026-12-06T20:00:00Z is already 2026-12-07 01:30 in Asia/Colombo
    const lateUtcInstant = '2026-12-06T20:00:00.000Z';
    const expectedDay = businessDay(new Date(lateUtcInstant)).replaceAll('-', '');
    expect(expectedDay).toBe('20261207');

    const responses = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        t.http
          .post('/api/batches')
          .set(bearer(ownerToken))
          .send({
            productId: n % 2 === 0 ? productBId : productAId,
            supplierId,
            qtyReceived: 10 + n,
            purchasePrice: 120 + n,
            productionDate: '2026-12-01',
            expiryDate: '2027-04-01',
            receivedAt: lateUtcInstant,
          }),
      ),
    );

    for (const res of responses) expect(res.status).toBe(201);
    const codes = responses.map((r) => BatchResponseSchema.parse(r.body).batchCode).sort();
    expect(codes).toEqual(['B-20261207-001', 'B-20261207-002', 'B-20261207-003', 'B-20261207-004']);
  });

  it('lists, filters, paginates, retrieves batch details, and updates held status/notes', async () => {
    const allRes = await t.http.get('/api/batches?page=1&pageSize=2').set(bearer(ownerToken));
    expect(allRes.status).toBe(200);
    const page1 = BatchListResponseSchema.parse(allRes.body);
    expect(page1.items).toHaveLength(2);
    expect(page1.total).toBeGreaterThanOrEqual(5);

    const byProduct = await t.http
      .get(`/api/batches?productId=${productBId}&supplierId=${supplierId}`)
      .set(bearer(ownerToken));
    const filtered = BatchListResponseSchema.parse(byProduct.body);
    expect(filtered.items.length).toBeGreaterThanOrEqual(2);
    for (const item of filtered.items) {
      expect(item.productId).toBe(productBId);
      expect(item.supplierId).toBe(supplierId);
    }

    const target = filtered.items[0]!;
    const detail = await t.http.get(`/api/batches/${target.id}`).set(bearer(ownerToken));
    expect(detail.status).toBe(200);
    expect(BatchResponseSchema.parse(detail.body).batchCode).toBe(target.batchCode);

    const heldUpdate = await t.http
      .patch(`/api/batches/${target.id}`)
      .set(bearer(ownerToken))
      .send({ held: true, notes: 'Moisture check pending' });
    expect(heldUpdate.status).toBe(200);
    const updatedBatch = BatchResponseSchema.parse(heldUpdate.body);
    expect(updatedBatch.held).toBe(true);
    expect(updatedBatch.notes).toBe('Moisture check pending');

    const heldList = await t.http.get('/api/batches?held=true').set(bearer(ownerToken));
    expect(BatchListResponseSchema.parse(heldList.body).items.map((i) => i.id)).toContain(
      target.id,
    );

    const bySearch = await t.http
      .get(`/api/batches?query=${target.batchCode}`)
      .set(bearer(ownerToken));
    expect(BatchListResponseSchema.parse(bySearch.body).items.map((i) => i.id)).toEqual([
      target.id,
    ]);

    expect(
      (
        await t.http
          .get('/api/batches/00000000-0000-4000-8000-000000000099')
          .set(bearer(ownerToken))
      ).status,
    ).toBe(404);
  });

  it('provides ReturnBatchLookupPort metadata via BatchLookupService for M7 integration', async () => {
    const lookup = t.moduleRef.get(BatchLookupService);

    const listRes = await t.http.get('/api/batches?query=B-MANUAL-01').set(bearer(ownerToken));
    const manualBatch = BatchListResponseSchema.parse(listRes.body).items[0]!;

    const byBatch = await lookup.resolveBatchOrProductSupplier({
      batchId: manualBatch.id,
      productId: productAId,
    });
    expect(byBatch).toEqual({
      supplierId,
      supplierName: 'Batch Supplier One',
      unitCostCents: 11275,
    });

    const fallbackByProduct = await lookup.resolveBatchOrProductSupplier({
      batchId: null,
      productId: productBId,
    });
    expect(fallbackByProduct.supplierId).toBe(supplierId);
    expect(fallbackByProduct.unitCostCents).toBeGreaterThan(0);

    const missingProduct = await lookup.resolveBatchOrProductSupplier({
      batchId: null,
      productId: '00000000-0000-4000-8000-000000000099',
    });
    expect(missingProduct).toEqual({
      supplierId: null,
      supplierName: null,
      unitCostCents: null,
    });

    const names = await lookup.resolveSupplierNames([supplierId, supplierId]);
    expect(names.get(supplierId)).toBe('Batch Supplier One');
  });
});

describe('Batches stock integration & A1 valuation (M2 -> M4)', () => {
  let vt: TestApp;
  let vOwnerToken: string;
  let vWorkerToken: string;
  let vProductAId: string;
  let vProductBId: string;
  let vSupplierId: string;

  beforeAll(async () => {
    vt = await createTestApp();
    vOwnerToken = await vt.ownerToken();
    vWorkerToken = await vt.workerToken();

    const [pa] = await vt.db.select().from(products).where(eq(products.sku, 'KD-250'));
    const [pb] = await vt.db.select().from(products).where(eq(products.sku, 'AL-12'));
    vProductAId = pa!.id;
    vProductBId = pb!.id;

    const supRes = await vt.http
      .post('/api/suppliers')
      .set(bearer(vOwnerToken))
      .send({ code: 'SUP-VAL-1', name: 'Valuation Supplier', deliveryMethod: 'doorstep' });
    vSupplierId = SupplierResponseSchema.parse(supRes.body).id;
  });

  afterAll(async () => {
    await vt.close();
  });

  it('enforces owner-only access and returns zero totals when no sellable stock exists', async () => {
    const unauth = await vt.http.get('/api/batches/analytics/stock-value');
    expect(unauth.status).toBe(401);

    const worker = await vt.http
      .get('/api/batches/analytics/stock-value')
      .set(bearer(vWorkerToken));
    expect(worker.status).toBe(403);

    const owner = await vt.http.get('/api/batches/analytics/stock-value').set(bearer(vOwnerToken));
    expect(owner.status).toBe(200);
    expect(StockValueResponseSchema.parse(owner.body)).toEqual({
      sellableStockValue: 0,
      storeStockValue: 0,
      lorryStockValue: 0,
      totalSellableUnits: 0,
      activeBatchCount: 0,
    });
  });

  it('records atomic stock receipt on batch creation, values STORE + LORRY without transfer double-counting, and excludes held or non-sellable stock', async () => {
    // Batch 1: 3 units @ Rs 12.34 = 3702 cents (Rs 37.02)
    const b1Res = await vt.http.post('/api/batches').set(bearer(vOwnerToken)).send({
      batchCode: 'B-VAL-01',
      productId: vProductAId,
      supplierId: vSupplierId,
      qtyReceived: 3,
      purchasePrice: 12.34,
      productionDate: '2026-12-01',
      expiryDate: '2027-06-01',
    });
    expect(b1Res.status).toBe(201);
    const b1 = BatchResponseSchema.parse(b1Res.body);

    // Atomic M4 balance and receipt movement must exist right after POST /api/batches
    const b1Balances = await vt.db
      .select()
      .from(stockBalances)
      .where(eq(stockBalances.batchId, b1.id));
    expect(b1Balances).toHaveLength(1);
    expect(b1Balances[0]).toMatchObject({
      batchId: b1.id,
      productId: vProductAId,
      location: 'STORE',
      quantity: 3,
    });

    const b1Movements = await vt.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.batchId, b1.id));
    expect(b1Movements).toHaveLength(1);
    expect(b1Movements[0]).toMatchObject({
      batchId: b1.id,
      kind: 'receipt',
      toLocation: 'STORE',
      quantity: 3,
      idempotencyKey: `goods-received:${b1.id}`,
    });

    // Batch 2: 5 units @ Rs 20.15 = 10075 cents (Rs 100.75)
    const b2Res = await vt.http.post('/api/batches').set(bearer(vOwnerToken)).send({
      batchCode: 'B-VAL-02',
      productId: vProductBId,
      supplierId: vSupplierId,
      qtyReceived: 5,
      purchasePrice: 20.15,
      productionDate: '2026-12-01',
      expiryDate: '2027-06-01',
    });
    expect(b2Res.status).toBe(201);

    // Transfer 2 units of Batch 1 from STORE to LORRY (12.34 in STORE + 24.68 in LORRY = 37.02 total, no double-counting)
    const transferRes = await vt.http.post('/api/stock/transfers').set(bearer(vWorkerToken)).send({
      batchId: b1.id,
      from: 'STORE',
      to: 'LORRY',
      quantity: 2,
      idempotencyKey: randomUUID(),
    });
    expect(transferRes.status).toBe(201);

    // Batch 3: Held batch -> positive STORE balance must be excluded from sellable valuation
    const b3Res = await vt.http.post('/api/batches').set(bearer(vOwnerToken)).send({
      batchCode: 'B-VAL-HELD',
      productId: vProductAId,
      supplierId: vSupplierId,
      qtyReceived: 10,
      purchasePrice: 99.99,
      productionDate: '2026-12-01',
      expiryDate: '2027-06-01',
    });
    expect(b3Res.status).toBe(201);
    const b3 = BatchResponseSchema.parse(b3Res.body);
    const holdRes = await vt.http
      .patch(`/api/batches/${b3.id}`)
      .set(bearer(vOwnerToken))
      .send({ held: true });
    expect(holdRes.status).toBe(200);

    // Batch 4: Zeroed-out STORE balance must not increment activeBatchCount
    const b4Res = await vt.http.post('/api/batches').set(bearer(vOwnerToken)).send({
      batchCode: 'B-VAL-ZERO',
      productId: vProductBId,
      supplierId: vSupplierId,
      qtyReceived: 4,
      purchasePrice: 50,
      productionDate: '2026-12-01',
      expiryDate: '2027-06-01',
    });
    expect(b4Res.status).toBe(201);
    const b4 = BatchResponseSchema.parse(b4Res.body);
    await vt.db.update(stockBalances).set({ quantity: 0 }).where(eq(stockBalances.batchId, b4.id));

    // Non-sellable locations (QUARANTINE, LORRY-QUARANTINE, DISPOSED) on Batch 1 must be excluded
    await vt.db.insert(stockBalances).values([
      {
        productId: vProductAId,
        batchId: b1.id,
        location: 'QUARANTINE',
        quantity: 7,
      },
      {
        productId: vProductAId,
        batchId: b1.id,
        location: 'LORRY-QUARANTINE',
        quantity: 6,
      },
      {
        productId: vProductAId,
        batchId: b1.id,
        location: 'DISPOSED',
        quantity: 9,
      },
    ]);

    const valRes = await vt.http.get('/api/batches/analytics/stock-value').set(bearer(vOwnerToken));
    expect(valRes.status).toBe(200);
    // Expected exact math in cents:
    // STORE: (1 * 1234) + (5 * 2015) = 1234 + 10075 = 11309 -> 113.09
    // LORRY: 2 * 1234 = 2468 -> 24.68
    // Total sellable: 11309 + 2468 = 13777 -> 137.77
    // Units: 1 + 5 + 2 = 8 across 2 unheld active batches (b1, b2)
    expect(StockValueResponseSchema.parse(valRes.body)).toEqual({
      sellableStockValue: 137.77,
      storeStockValue: 113.09,
      lorryStockValue: 24.68,
      totalSellableUnits: 8,
      activeBatchCount: 2,
    });
  });

  it('rolls back batch creation when STOCK_RECEIPT_PORT.recordGoodsReceived fails', async () => {
    const rt = await createTestApp({
      providerOverrides: [
        {
          provide: STOCK_RECEIPT_PORT,
          useValue: {
            recordGoodsReceived: async () => {
              throw new Error('Simulated M4 stock failure');
            },
          },
        },
      ],
    });

    try {
      const rOwnerToken = await rt.ownerToken();
      const [pa] = await rt.db.select().from(products).where(eq(products.sku, 'KD-250'));
      const supRes = await rt.http
        .post('/api/suppliers')
        .set(bearer(rOwnerToken))
        .send({ code: 'SUP-RB-1', name: 'Rollback Supplier', deliveryMethod: 'courier' });
      const rSupplierId = SupplierResponseSchema.parse(supRes.body).id;

      const failedCreate = await rt.http.post('/api/batches').set(bearer(rOwnerToken)).send({
        batchCode: 'B-ROLLBACK-01',
        productId: pa!.id,
        supplierId: rSupplierId,
        qtyReceived: 25,
        purchasePrice: 45.5,
        productionDate: '2026-12-01',
        expiryDate: '2027-06-01',
      });
      expect(failedCreate.status).toBe(500);

      const persistedBatches = await rt.db
        .select()
        .from(batches)
        .where(eq(batches.batchCode, 'B-ROLLBACK-01'));
      expect(persistedBatches).toHaveLength(0);
      expect(await rt.db.select().from(stockBalances)).toHaveLength(0);
      expect(await rt.db.select().from(stockMovements)).toHaveLength(0);
    } finally {
      await rt.close();
    }
  });
});
