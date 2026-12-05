import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { products, saleLines, sales, users } from '@jogylink/db';
import { SyncResponseSchema } from '@jogylink/shared';
import { CreditService } from '../src/credit/credit.service';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/**
 * `POST /sync` — the server half of the offline protocol.
 *
 * These tests are about one question: **can an upload lose or double a sale?** They run against
 * a real PostgreSQL engine with the real migrations, so the unique keys and `ON CONFLICT`
 * clauses that make the protocol idempotent are genuinely exercised rather than mocked.
 */
let t: TestApp;
let credit: CreditService;
let ownerToken: string;
let workerToken: string;
let workerId: string;
let productId: string;

let shopCount = 0;

async function newShop(creditLimit = 50_000): Promise<string> {
  shopCount += 1;
  const res = await t.http
    .post('/api/shops')
    .set(bearer(ownerToken))
    .send({
      code: `SY${String(shopCount).padStart(3, '0')}`,
      name: `Sync Shop ${shopCount}`,
      creditLimit,
    });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

/** A sale event exactly as `apps/pos/src/storage/repository.ts` writes it to the outbox. */
function saleEvent(
  shopId: string,
  over: { uuid?: string; totalCents?: number; lines?: unknown[]; userId?: string } = {},
) {
  const uuid = over.uuid ?? randomUUID();
  const lines = over.lines ?? [
    {
      lineNo: 1,
      productId,
      batchId: null,
      batchCode: 'B-20260815',
      unitType: 'piece',
      quantity: 3,
      unitPriceCents: 15_000,
      lineTotalCents: 45_000,
    },
  ];
  return {
    uuid,
    type: 'sale' as const,
    createdAt: '2026-11-20T04:30:00.000Z',
    payload: {
      v: 1,
      uuid,
      shopId,
      userId: over.userId ?? workerId,
      soldAt: '2026-11-20T04:30:00.000Z',
      totalCents: over.totalCents ?? 45_000,
      note: null,
      lines,
    },
  };
}

function paymentEvent(shopId: string, amountCents = 20_000, uuid = randomUUID()) {
  return {
    uuid,
    type: 'payment' as const,
    createdAt: '2026-11-20T05:00:00.000Z',
    payload: {
      v: 1,
      uuid,
      shopId,
      amountCents,
      method: 'cash' as const,
      receivedAt: '2026-11-20T05:00:00.000Z',
    },
  };
}

function returnEvent(shopId: string, uuid = randomUUID()) {
  return {
    uuid,
    type: 'return' as const,
    createdAt: '2026-11-20T05:30:00.000Z',
    payload: {
      v: 1,
      uuid,
      shopId,
      productId,
      batchId: null,
      returnUnit: 'piece' as const,
      quantityReturned: 1,
      isPartial: false,
      creditCents: 15_000,
      photoPath: '/data/photos/a.jpg',
      returnedAt: '2026-11-20T05:30:00.000Z',
    },
  };
}

/** Uploads as the worker, which is who actually carries the device. */
async function sync(events: unknown[], token = workerToken) {
  const res = await t.http.post('/api/sync').set(bearer(token)).send({ deviceId: 'van-1', events });
  return res;
}

beforeAll(async () => {
  t = await createTestApp();
  credit = t.moduleRef.get(CreditService);
  ownerToken = await t.ownerToken();
  workerToken = await t.workerToken();

  const [worker] = await t.db.select().from(users).where(eq(users.username, 'worker')).limit(1);
  workerId = worker!.id;
  const [product] = await t.db.select().from(products).where(eq(products.sku, 'KD-250')).limit(1);
  productId = product!.id;
});

afterAll(() => t.close());

describe('POST /sync', () => {
  it('answers 200, not 201: this is a report of what happened, not a creation', async () => {
    const res = await sync([paymentEvent(await newShop())]);

    expect(res.status).toBe(200);
    expect(SyncResponseSchema.safeParse(res.body).success).toBe(true);
  });

  it('is open to the worker, because the worker is the one who made the sales', async () => {
    const res = await sync([paymentEvent(await newShop())], workerToken);

    expect(res.status).toBe(200);
  });

  it('refuses an upload with no token at all', async () => {
    const res = await t.http.post('/api/sync').send({ deviceId: 'van-1', events: [] });

    expect(res.status).toBe(401);
  });

  it('stores a sale from the van and puts it on the shop as credit', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId);

    const res = await sync([event]);

    expect(res.body.accepted).toEqual([event.uuid]);
    expect(res.body.rejected).toEqual([]);

    // The device's uuid IS the server's primary key: that is what makes a replay harmless.
    const [row] = await t.db.select().from(sales).where(eq(sales.id, event.uuid)).limit(1);
    expect(row).toBeDefined();
    expect(row!.shopId).toBe(shopId);
    const lines = await t.db.select().from(saleLines).where(eq(saleLines.saleId, event.uuid));
    expect(lines).toHaveLength(1);

    // And the ledger owns what the shop owes.
    expect(await credit.balanceCents(shopId)).toBe(45_000);
  });

  it('takes the same batch twice without doubling anything — the whole point of the protocol', async () => {
    const shopId = await newShop();
    const events = [saleEvent(shopId), paymentEvent(shopId, 10_000)];

    const first = await sync(events);
    const second = await sync(events);

    // Accepted both times: the server holds them, which is all `accepted` claims.
    expect(first.body.accepted).toHaveLength(2);
    expect(second.body.accepted).toHaveLength(2);

    const rows = await t.db.select().from(sales).where(eq(sales.shopId, shopId));
    expect(rows).toHaveLength(1);
    expect(await credit.balanceCents(shopId)).toBe(45_000 - 10_000);
  });

  it('posts a payment in integer cents, so the figure handed over is the figure stored', async () => {
    const shopId = await newShop();

    await sync([saleEvent(shopId)]);
    await sync([paymentEvent(shopId, 13_51)]);

    expect(await credit.balanceCents(shopId)).toBe(45_000 - 1_351);
  });

  it('accepts the good events in a batch and rejects only the bad one', async () => {
    const shopId = await newShop();
    const good = saleEvent(shopId);
    const bad = {
      uuid: randomUUID(),
      type: 'sale' as const,
      createdAt: '2026-11-20T04:30:00.000Z',
      payload: { v: 1 },
    };
    const alsoGood = paymentEvent(shopId, 5_000);

    const res = await sync([good, bad, alsoGood]);

    expect(res.body.accepted).toEqual([good.uuid, alsoGood.uuid]);
    expect(res.body.rejected).toHaveLength(1);
    expect(res.body.rejected[0].uuid).toBe(bad.uuid);
    // The events behind the bad one still went in.
    expect(await credit.balanceCents(shopId)).toBe(45_000 - 5_000);
  });

  it('rejects a bill that does not add up, rather than storing money that went missing', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId, { totalCents: 44_000 });

    const res = await sync([event]);

    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected[0].uuid).toBe(event.uuid);
    expect(res.body.rejected[0].reason).toMatch(/sum of its lines/);
  });

  it('rejects an event whose payload carries a different uuid from the envelope', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId);
    event.payload.uuid = randomUUID();

    const res = await sync([event]);

    expect(res.body.rejected[0].reason).toMatch(/different uuid/);
  });

  it('rejects a sale for a shop the server does not have, so a person is told', async () => {
    const event = saleEvent(randomUUID());

    const res = await sync([event]);

    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected[0].uuid).toBe(event.uuid);
  });

  it('rejects a sale for a product the server does not have', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId, {
      lines: [
        {
          lineNo: 1,
          productId: randomUUID(),
          batchId: null,
          batchCode: 'B-1',
          unitType: 'piece',
          quantity: 1,
          unitPriceCents: 45_000,
          lineTotalCents: 45_000,
        },
      ],
    });

    const res = await sync([event]);

    expect(res.body.rejected[0].uuid).toBe(event.uuid);
    expect(await credit.balanceCents(shopId)).toBe(0);
  });

  /*
   * The three cases below are the ones worth staring at. "Neither accepted nor rejected" is the
   * outcome that keeps an event alive: the device holds it and asks again, forever if need be.
   * Rejecting any of them would take a real sale off the queue over a gap on the server's side.
   */

  it('leaves a return event queued: no table yet, and that is not the worker’s problem', async () => {
    const shopId = await newShop();
    const event = returnEvent(shopId);

    const res = await sync([event]);

    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected).toEqual([]);
    expect(await credit.balanceCents(shopId)).toBe(0);
  });

  it('leaves a weight line queued rather than storing a bill a thousand times too big', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId, {
      totalCents: 22_500,
      lines: [
        {
          lineNo: 1,
          productId,
          batchId: null,
          batchCode: 'B-1',
          unitType: 'weight',
          quantity: 250,
          unitPriceCents: 90_000,
          lineTotalCents: 22_500,
        },
      ],
    });

    const res = await sync([event]);

    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected).toEqual([]);
    const rows = await t.db.select().from(sales).where(eq(sales.id, event.uuid));
    expect(rows).toHaveLength(0);
    expect(await credit.balanceCents(shopId)).toBe(0);
  });

  it('a deferred event does not stop the events behind it in the same batch', async () => {
    const shopId = await newShop();
    const deferred = returnEvent(shopId);
    const good = saleEvent(shopId);

    const res = await sync([deferred, good]);

    expect(res.body.accepted).toEqual([good.uuid]);
    expect(res.body.rejected).toEqual([]);
    expect(await credit.balanceCents(shopId)).toBe(45_000);
  });

  it('refuses the whole request when the envelope itself is unusable', async () => {
    const res = await t.http
      .post('/api/sync')
      .set(bearer(workerToken))
      .send({ deviceId: 'van-1', events: [{ uuid: 'x' }] });

    // A 4xx here is retried by the device with its queue untouched, which is what we want for
    // a request this app should never have sent.
    expect(res.status).toBe(400);
  });
});

/**
 * The known gap with M5's contract, pinned down by a test so it cannot be forgotten and cannot
 * get quietly worse.
 *
 * `SaleLineInputSchema` has no unit-price field, so `SalesService.create` recomputes every line
 * from the product's price TODAY. A bill printed in the van at an older price therefore lands in
 * `sale` at a different figure from the paper the shop is holding.
 *
 * What matters is which of the two the shop is actually charged. The credit ledger — the thing a
 * balance is derived from — is posted from the device's own total, so the shop owes what its
 * receipt says. The divergence is confined to M5's snapshot columns.
 *
 * When M5 adds `unitPriceCents` to the line contract, the second assertion here should change to
 * 42_000 and this comment should go.
 */
describe('POST /sync — the price M5 stores', () => {
  it('charges the shop the printed total, even though the sale row is recomputed', async () => {
    const shopId = await newShop();
    // KD-250 is seeded at Rs 150.00; the van printed this line at Rs 140.00.
    const event = saleEvent(shopId, {
      totalCents: 42_000,
      lines: [
        {
          lineNo: 1,
          productId,
          batchId: null,
          batchCode: 'B-20260815',
          unitType: 'piece',
          quantity: 3,
          unitPriceCents: 14_000,
          lineTotalCents: 42_000,
        },
      ],
    });

    const res = await sync([event]);
    expect(res.body.accepted).toEqual([event.uuid]);

    // The ledger honours the receipt: this is what the shop owes.
    expect(await credit.balanceCents(shopId)).toBe(42_000);

    // M5's row does not: it was priced from today's wholesale price instead.
    const [row] = await t.db.select().from(sales).where(eq(sales.id, event.uuid)).limit(1);
    expect(Number(row!.netBill)).toBe(450);
  });
});
