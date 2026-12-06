import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { batches, products, stockBalances, stockMovements, suppliers, users } from '@jogylink/db';
import { StockBalanceSchema, StockMovementSchema } from '@jogylink/shared';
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
});
