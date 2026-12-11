import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  batches,
  products,
  returns,
  shops,
  stockBalances,
  stockMovements,
  stockQuarantine,
  stockReservations,
  supplierClaims,
  suppliers,
  users,
  webOrders,
} from '@jogylink/db';
import {
  StockBalanceSchema,
  StockLocationSplitResponseSchema,
  StockMovementSchema,
} from '@jogylink/shared';
import { StockService } from '../src/stock/stock.service';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let ownerToken: string;
let workerToken: string;
let ownerId: string;
let productId: string;
let supplierId: string;
let batchId: string;
let stock: StockService;

beforeAll(async () => {
  t = await createTestApp();
  ownerToken = await t.ownerToken();
  workerToken = await t.workerToken();
  ownerId = (
    await t.db.select({ id: users.id }).from(users).where(eq(users.username, 'owner')).limit(1)
  )[0]!.id;
  productId = (
    await t.db.select({ id: products.id }).from(products).where(eq(products.sku, 'KD-250')).limit(1)
  )[0]!.id;
  const [supplier] = await t.db
    .insert(suppliers)
    .values({ code: 'STOCK-SUP', name: 'Stock Test Supplier', deliveryMethod: 'doorstep' })
    .returning({ id: suppliers.id });
  supplierId = supplier!.id;
  stock = t.moduleRef.get(StockService);
});

afterAll(() => t.close());

beforeEach(async () => {
  await t.db.delete(stockMovements);
  await t.db.delete(stockReservations);
  await t.db.delete(stockQuarantine);
  await t.db.delete(returns);
  await t.db.delete(supplierClaims);
  await t.db.delete(stockBalances);
  await t.db.delete(batches);
  const [batch] = await t.db
    .insert(batches)
    .values({
      batchCode: `STOCK-${randomUUID().slice(0, 8).toUpperCase()}`,
      productId,
      supplierId,
      qtyReceived: 10,
      purchasePrice: '100.00',
      productionDate: '2026-01-01',
      expiryDate: '2027-12-31',
      recordedBy: ownerId,
    })
    .returning({ id: batches.id });
  batchId = batch!.id;

  await t.db.transaction((tx) =>
    stock.recordGoodsReceived({ batchId, productId, quantity: 10, recordedBy: ownerId }, tx),
  );
});

async function createWebOrder(quantity: number): Promise<string> {
  const response = await t.http.post('/api/web-orders').send({
    customerName: 'Test Customer',
    phone: '0771234567',
    addressLine: '1 Test Road',
    city: 'Horana',
    paymentMethod: 'cod',
    items: [{ productId, quantity }],
  });
  expect(response.status).toBe(201);
  const [order] = await t.db
    .select({ id: webOrders.id })
    .from(webOrders)
    .where(eq(webOrders.orderNumber, response.body.orderNumber));
  return order!.id;
}

describe('M4 stock ledger', () => {
  it('requires authentication and exposes balances to the worker', async () => {
    expect((await t.http.get('/api/stock')).status).toBe(401);

    const response = await t.http.get('/api/stock').set(bearer(workerToken));
    expect(response.status).toBe(200);
    expect(response.body.map((row: unknown) => StockBalanceSchema.parse(row))).toEqual([
      expect.objectContaining({
        productId,
        batchId,
        location: 'STORE',
        quantity: 10,
        available: 10,
        unitType: 'piece',
      }),
    ]);
  });

  it('reports sellable stock by location and excludes quarantine, disposed, and held stock', async () => {
    await stock.transfer(
      { batchId, from: 'STORE', to: 'LORRY', quantity: 4, idempotencyKey: randomUUID() },
      ownerId,
    );
    await t.db.insert(stockBalances).values([
      { productId, batchId, location: 'LORRY-QUARANTINE', quantity: 11 },
      { productId, batchId, location: 'QUARANTINE', quantity: 7 },
      { productId, batchId, location: 'DISPOSED', quantity: 9 },
    ]);

    const [heldBatch] = await t.db
      .insert(batches)
      .values({
        batchCode: `HELD-${randomUUID().slice(0, 8).toUpperCase()}`,
        productId,
        supplierId,
        qtyReceived: 5,
        purchasePrice: '100.00',
        productionDate: '2026-01-01',
        expiryDate: '2027-12-31',
        held: true,
        recordedBy: ownerId,
      })
      .returning({ id: batches.id });
    await t.db.insert(stockBalances).values({
      productId,
      batchId: heldBatch!.id,
      location: 'STORE',
      quantity: 5,
    });

    const response = await t.http
      .get('/api/stock/analytics/location-split')
      .set(bearer(ownerToken));

    expect(response.status).toBe(200);
    expect(StockLocationSplitResponseSchema.parse(response.body)).toEqual({
      storeUnits: 6,
      lorryUnits: 4,
      totalUnits: 10,
    });
  });

  it('records an idempotent goods receipt and serves M3 batch availability', async () => {
    await t.db.transaction((tx) =>
      stock.recordGoodsReceived({ batchId, productId, quantity: 10, recordedBy: ownerId }, tx),
    );

    const rows = await stock.list({ productIds: [productId], locations: ['STORE'] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      batchId,
      productId,
      onHand: 10,
      available: 10,
      location: 'STORE',
    });
    expect(await t.db.select().from(stockMovements)).toHaveLength(1);
  });

  it('transfers stock atomically and returns the same movement on an exact retry', async () => {
    const request = {
      batchId,
      from: 'STORE' as const,
      to: 'LORRY' as const,
      quantity: 4,
      idempotencyKey: randomUUID(),
    };

    const first = await t.http.post('/api/stock/transfers').set(bearer(workerToken)).send(request);
    expect(first.status).toBe(201);
    const movement = StockMovementSchema.parse(first.body);
    expect(movement).toMatchObject({
      kind: 'transfer',
      batchId,
      quantity: 4,
      fromLocation: 'STORE',
      toLocation: 'LORRY',
    });

    const retry = await t.http.post('/api/stock/transfers').set(bearer(workerToken)).send(request);
    expect(retry.status).toBe(201);
    expect(StockMovementSchema.parse(retry.body).id).toBe(movement.id);

    const returnTransfer = await t.http.post('/api/stock/transfers').set(bearer(workerToken)).send({
      batchId,
      from: 'LORRY',
      to: 'STORE',
      quantity: 1,
      idempotencyKey: randomUUID(),
    });
    expect(returnTransfer.status).toBe(201);

    const movementHistory = await t.http
      .get(`/api/stock/movements?batchId=${batchId}`)
      .set(bearer(workerToken));
    expect(movementHistory.status).toBe(200);
    const listedMovements = movementHistory.body.map((row: unknown) =>
      StockMovementSchema.parse(row),
    );
    expect(listedMovements).toHaveLength(3);
    expect(listedMovements).toEqual(
      expect.arrayContaining([
        movement,
        expect.objectContaining({ kind: 'receipt' }),
        expect.objectContaining({ fromLocation: 'LORRY', toLocation: 'STORE', quantity: 1 }),
      ]),
    );

    const balances = await stock.listBalances({ batchId });
    expect(balances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ location: 'STORE', quantity: 7 }),
        expect.objectContaining({ location: 'LORRY', quantity: 3 }),
      ]),
    );
    expect(balances.reduce((total, balance) => total + balance.quantity, 0)).toBe(10);
    expect(await t.db.select().from(stockMovements)).toHaveLength(3);
  });

  it('rejects a conflicting idempotency key and insufficient stock without mutations', async () => {
    const idempotencyKey = randomUUID();
    const makeRequest = (quantity: number) => ({
      batchId,
      from: 'STORE',
      to: 'LORRY',
      quantity,
      idempotencyKey,
    });

    expect(
      (await t.http.post('/api/stock/transfers').set(bearer(ownerToken)).send(makeRequest(8)))
        .status,
    ).toBe(201);
    expect(
      (await t.http.post('/api/stock/transfers').set(bearer(ownerToken)).send(makeRequest(7)))
        .status,
    ).toBe(409);

    const insufficient = await t.http
      .post('/api/stock/transfers')
      .set(bearer(ownerToken))
      .send({ ...makeRequest(3), idempotencyKey: randomUUID() });
    expect(insufficient.status).toBe(409);

    const balances = await stock.listBalances({ batchId });
    expect(balances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ location: 'STORE', quantity: 2 }),
        expect.objectContaining({ location: 'LORRY', quantity: 8 }),
      ]),
    );
    expect(await t.db.select().from(stockMovements)).toHaveLength(2);
  });

  it('rejects unsupported transfers and invalid quantities', async () => {
    const invalidTransition = await t.http
      .post('/api/stock/transfers')
      .set(bearer(ownerToken))
      .send({
        batchId,
        from: 'QUARANTINE',
        to: 'STORE',
        quantity: 1,
        idempotencyKey: randomUUID(),
      });
    expect(invalidTransition.status).toBe(409);

    const invalidQuantity = await t.http.post('/api/stock/transfers').set(bearer(ownerToken)).send({
      batchId,
      from: 'STORE',
      to: 'LORRY',
      quantity: 0,
      idempotencyKey: randomUUID(),
    });
    expect(invalidQuantity.status).toBe(400);

    const negativeQuantity = await t.http
      .post('/api/stock/transfers')
      .set(bearer(ownerToken))
      .send({
        batchId,
        from: 'STORE',
        to: 'LORRY',
        quantity: -1,
        idempotencyKey: randomUUID(),
      });
    expect(negativeQuantity.status).toBe(400);

    const oversizedQuantity = await t.http
      .post('/api/stock/transfers')
      .set(bearer(ownerToken))
      .send({
        batchId,
        from: 'STORE',
        to: 'LORRY',
        quantity: 2_147_483_648,
        idempotencyKey: randomUUID(),
      });
    expect(oversizedQuantity.status).toBe(400);

    const invalidLocation = await t.http.post('/api/stock/transfers').set(bearer(ownerToken)).send({
      batchId,
      from: 'UNKNOWN',
      to: 'STORE',
      quantity: 1,
      idempotencyKey: randomUUID(),
    });
    expect(invalidLocation.status).toBe(400);

    expect(await t.db.select().from(stockMovements)).toHaveLength(1);
    expect((await stock.listBalances({ batchId }))[0]?.quantity).toBe(10);
  });

  it('reserves eligible batches FEFO, subtracts active reservations, and rejects overselling', async () => {
    const [earlyBatch] = await t.db
      .insert(batches)
      .values({
        batchCode: `EARLY-${randomUUID().slice(0, 8).toUpperCase()}`,
        productId,
        supplierId,
        qtyReceived: 2,
        purchasePrice: '90.00',
        productionDate: '2026-01-01',
        expiryDate: '2027-06-30',
        recordedBy: ownerId,
      })
      .returning({ id: batches.id });
    await t.db.transaction((tx) =>
      stock.recordGoodsReceived(
        { batchId: earlyBatch!.id, productId, quantity: 2, recordedBy: ownerId },
        tx,
      ),
    );
    const orderId = await createWebOrder(4);
    await t.db.transaction((tx) => stock.reserve(tx, orderId, [{ productId, quantity: 4 }]));
    await t.db.transaction((tx) => stock.reserve(tx, orderId, [{ productId, quantity: 4 }]));

    const allocations = await t.db
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.webOrderId, orderId));
    expect(allocations).toHaveLength(2);
    expect(allocations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ batchId: earlyBatch!.id, quantity: 2, status: 'active' }),
        expect.objectContaining({ batchId, quantity: 2, status: 'active' }),
      ]),
    );
    const availableByBatch = new Map(
      (await stock.list({ productIds: [productId], locations: ['STORE'] })).map((row) => [
        row.batchId,
        row.available,
      ]),
    );
    expect(availableByBatch.get(earlyBatch!.id)).toBe(0);
    expect(availableByBatch.get(batchId)).toBe(8);

    const secondOrderId = await createWebOrder(9);
    await expect(
      t.db.transaction((tx) => stock.reserve(tx, secondOrderId, [{ productId, quantity: 9 }])),
    ).rejects.toThrow('Only 8 eligible units left');
    expect(
      await t.db
        .select()
        .from(stockReservations)
        .where(eq(stockReservations.webOrderId, secondOrderId)),
    ).toHaveLength(0);
  });

  it('releases web-order stock idempotently and makes it available again', async () => {
    const orderId = await createWebOrder(3);
    await t.db.transaction((tx) => stock.reserve(tx, orderId, [{ productId, quantity: 3 }]));
    await t.db.transaction((tx) => stock.release(tx, orderId));
    await t.db.transaction((tx) => stock.release(tx, orderId));

    const [reservation] = await t.db
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.webOrderId, orderId));
    expect(reservation).toMatchObject({ quantity: 3, status: 'released' });
    expect(
      (await stock.list({ productIds: [productId], locations: ['STORE'] }))[0]?.available,
    ).toBe(10);
    await expect(t.db.transaction((tx) => stock.commit(tx, orderId))).rejects.toThrow(
      'Released web-order stock cannot be committed',
    );
  });

  it('commits reserved stock to the ledger once and is idempotent on retry', async () => {
    const orderId = await createWebOrder(4);
    await t.db.transaction((tx) => stock.reserve(tx, orderId, [{ productId, quantity: 4 }]));
    await t.db.transaction((tx) => stock.commit(tx, orderId));
    await t.db.transaction((tx) => stock.commit(tx, orderId));

    const [reservation] = await t.db
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.webOrderId, orderId));
    expect(reservation).toMatchObject({ quantity: 4, status: 'committed' });
    expect((await stock.listBalances({ batchId }))[0]).toMatchObject({
      quantity: 6,
      available: 6,
    });
    const movements = await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.webOrderId, orderId));
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      kind: 'web_order',
      fromLocation: 'STORE',
      toLocation: null,
      quantity: 4,
    });
  });

  it('tracks return quarantine from the lorry crate through disposal with idempotent movements', async () => {
    const [shop] = await t.db
      .insert(shops)
      .values({ code: 'STOCK-RETURN', name: 'Stock Return Test', creditLimit: '10000.00' })
      .returning({ id: shops.id });
    const returnId = randomUUID();
    await t.db.insert(returns).values({
      id: returnId,
      shopId: shop!.id,
      productId,
      batchId: null,
      returnUnit: 'piece',
      qtyReturned: 3,
      unitsPerPack: 10,
      isPartial: true,
      creditAmount: '45.00',
      reason: 'damaged',
      signatureReceived: true,
      signerName: 'Test Signer',
      returnedAt: new Date(),
      recordedBy: ownerId,
    });

    const returnedStock = {
      returnId,
      productId,
      batchId: null,
      returnUnit: 'piece' as const,
      qtyReturned: 3,
      isPartial: true,
    };
    await t.db.transaction((tx) => stock.recordReturnToVanQuarantine(returnedStock, tx));
    await t.db.transaction((tx) => stock.recordReturnToVanQuarantine(returnedStock, tx));
    await t.db.transaction((tx) => stock.moveReturnsToQuarantine([returnId], tx));
    await t.db.transaction((tx) => stock.moveReturnsToQuarantine([returnId], tx));

    const [claim] = await t.db
      .insert(supplierClaims)
      .values({
        supplierId: randomUUID(),
        totalClaimedCost: '10.00',
        isCostEstimated: true,
        createdBy: ownerId,
      })
      .returning({ id: supplierClaims.id });
    const exit = {
      claimId: claim!.id,
      returnIds: [returnId],
      outcome: 'rejected' as const,
    };
    await t.db.transaction((tx) => stock.exitQuarantineOnClaimResolution(exit, tx));
    await t.db.transaction((tx) => stock.exitQuarantineOnClaimResolution(exit, tx));

    const [quarantine] = await t.db
      .select()
      .from(stockQuarantine)
      .where(eq(stockQuarantine.returnId, returnId));
    expect(quarantine).toMatchObject({
      location: 'DISPOSED',
      quantity: 3,
      returnUnit: 'piece',
      batchId: null,
      outcome: 'rejected',
    });
    expect(await stock.list({ productIds: [productId] })).toEqual([
      expect.objectContaining({ batchId, onHand: 10, location: 'STORE' }),
    ]);
    const movements = await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.returnId, returnId));
    expect(movements).toHaveLength(3);
    expect(movements.map((movement) => [movement.fromLocation, movement.toLocation])).toEqual([
      [null, 'LORRY-QUARANTINE'],
      ['LORRY-QUARANTINE', 'QUARANTINE'],
      ['QUARANTINE', 'DISPOSED'],
    ]);
  });
});
