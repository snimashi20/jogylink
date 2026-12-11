import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { products, returns, saleLines, sales, users } from '@jogylink/db';
import { SyncResponseSchema } from '@jogylink/shared';
import { CreditService } from '../src/credit/credit.service';
import type { ReturnCreditLedgerPort } from '../src/returns/returns.ports';
import { ReturnsService } from '../src/returns/returns.service';
import { SalesService } from '../src/sales/sales.service';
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
let ownerId: string;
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

/**
 * A return as the device will write it once the app is on M7's `v: 2` contract.
 * `creditCents` is the whole-pack credit the server works out for itself from KD-250's
 * wholesale price (Rs 150), because M7 refuses any figure it did not calculate.
 */
function v2ReturnEvent(shopId: string, over: Record<string, unknown> = {}) {
  const uuid = (over.uuid as string) ?? randomUUID();
  return {
    uuid,
    type: 'return' as const,
    createdAt: '2026-11-20T05:30:00.000Z',
    payload: {
      v: 2,
      uuid,
      shopId,
      productId,
      batchId: null,
      returnUnit: 'piece' as const,
      quantityReturned: 1,
      isPartial: false,
      creditCents: 15_000,
      reason: 'damaged' as const,
      signatureReceived: true,
      signerName: 'Nimali Perera',
      returnedAt: '2026-11-20T05:30:00.000Z',
      ...over,
    },
  };
}

/**
 * Binds M7's credit-ledger port to the real `CreditService`, which is what the joint wiring PR
 * will do in `ReturnsModule`. Until then the port is `undefined` in the app's wiring, so M7
 * refuses every return with a 503 — correct, but it means the accepted path cannot be exercised
 * without standing the binding up here. Returns a function that puts it back.
 */
function bindCreditLedger(): () => void {
  const returns = t.moduleRef.get(ReturnsService) as unknown as {
    creditLedger?: ReturnCreditLedgerPort;
  };
  const before = returns.creditLedger;
  returns.creditLedger = t.moduleRef.get(CreditService);
  return () => {
    returns.creditLedger = before;
  };
}

/**
 * Takes M7's credit ledger away again, to stand for a server-side gap.
 *
 * M7's module binds RETURN_CREDIT_LEDGER for real since #71, so the gap these tests are about
 * no longer happens by itself. It is still the case M6 has to get right — a 503 from our own
 * side must never take a real return off the van's queue — so the tests below create the gap
 * deliberately rather than leaning on a default that has already changed once underneath them.
 */
function unbindCreditLedger(): () => void {
  const returns = t.moduleRef.get(ReturnsService) as unknown as {
    creditLedger?: ReturnCreditLedgerPort;
  };
  const before = returns.creditLedger;
  returns.creditLedger = undefined;
  return () => {
    returns.creditLedger = before;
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
  const [owner] = await t.db.select().from(users).where(eq(users.username, 'owner')).limit(1);
  ownerId = owner!.id;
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

  it('leaves a v1 return queued: an old app is not bad data, and that is not the worker’s problem', async () => {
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
 * Tracked as #57. When M5 adds `unitPriceCents` to the line contract, the second assertion here
 * should change to 42_000 and this comment should go.
 */
/**
 * The three ways a VALID sale could still be lost, each of which is a rejection the server had no
 * business making. A rejection is the device's instruction to stop asking, so getting one of
 * these wrong does not cost a round trip — it costs the sale.
 *
 * These reach past the HTTP boundary and make the collaborating service fail on purpose. A
 * receipt-number race needs two vans in the same millisecond and a ledger write cannot be made to
 * fail from outside at all, so the alternative to a spy is not a better test, it is no test.
 */
describe('POST /sync — a valid sale is never rejected over a server fault', () => {
  it('defers a lost receipt-number race instead of rejecting a real sale', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId);

    /*
     * Exactly what SalesService.create throws when its retries run out. It is a 409, and the old
     * rule here -- every 4xx is bad data -- rejected it, so two vans syncing in the same second
     * could lose a sale to a collision on a number the server generates itself.
     */
    const create = vi
      .spyOn(t.moduleRef.get(SalesService), 'create')
      .mockRejectedValueOnce(
        new ConflictException(
          'Could not allocate a unique receipt number after 5 attempts (last tried "WO-2026-00042")',
        ),
      );

    const res = await sync([event]);

    // Neither list: the device holds it and asks again.
    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected).toEqual([]);

    create.mockRestore();

    // And the next upload goes in, which is the whole reason deferring is the right answer.
    const again = await sync([event]);
    expect(again.body.accepted).toEqual([event.uuid]);
    expect(await credit.balanceCents(shopId)).toBe(45_000);
  });

  it('defers when the sale is stored but the ledger write fails, and the retry finishes it', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId);

    /*
     * The sale row commits before the ledger entry and they share no transaction, so this is the
     * one window where the server can be left holding half an event.
     *
     * The failure is a 409 on purpose -- the ledger's own "refused the entry", which is what a
     * check constraint produces. Under the old rule that every 4xx is bad data this REJECTED,
     * leaving a sale stored that no one would ever be billed for and a device told to stop
     * asking. A 5xx was always deferred, so only the 4xx case proves anything here.
     */
    const record = vi
      .spyOn(credit, 'recordSale')
      .mockRejectedValueOnce(
        new ConflictException(`The ledger refused the entry for ${event.uuid}.`),
      );

    const res = await sync([event]);

    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected).toEqual([]);

    // Half-ingested exactly as described: the row is there, the shop is not charged.
    const [row] = await t.db.select().from(sales).where(eq(sales.id, event.uuid)).limit(1);
    expect(row).toBeDefined();
    expect(await credit.balanceCents(shopId)).toBe(0);

    record.mockRestore();

    // The retry completes the missing half and does not repeat the half that landed.
    const again = await sync([event]);
    expect(again.body.accepted).toEqual([event.uuid]);
    expect(await credit.balanceCents(shopId)).toBe(45_000);
    const rows = await t.db.select().from(sales).where(eq(sales.shopId, shopId));
    expect(rows).toHaveLength(1);
  });

  it('rejects, saying the sale is stored, when the id is held against other money', async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId);

    // The device's sale uuid is already in the ledger as a PAYMENT. No retry can clear that, so
    // this is the one ledger failure that must reject rather than defer -- deferring would hide a
    // sale nobody is charged for in the log for ever.
    await credit.recordPayment({
      shopId,
      amountCents: 1_000,
      sourceUuid: event.uuid,
      occurredAt: new Date('2026-11-19T04:30:00.000Z'),
      recordedBy: workerId,
      note: 'a copy-pasted id',
    });

    const res = await sync([event]);

    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected[0].uuid).toBe(event.uuid);
    // The reason has to say the row exists, because that is what a person needs to fix it.
    expect(res.body.rejected[0].reason).toMatch(/stored.*NOT been charged/s);
  });
});

/**
 * Who a sale is recorded against arrives in the payload, so on its own it is a claim by the
 * device rather than a fact. A worker's token is the only evidence the server has of who was in
 * the van.
 */
describe('POST /sync — worker attribution', () => {
  it("refuses a worker's upload of a sale recorded in someone else's name", async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId, { userId: ownerId });

    const res = await sync([event], workerToken);

    expect(res.body.accepted).toEqual([]);
    expect(res.body.rejected[0].reason).toMatch(/only upload their own sales/);
    // Nothing was written on the way to finding out.
    const rows = await t.db.select().from(sales).where(eq(sales.id, event.uuid));
    expect(rows).toHaveLength(0);
    expect(await credit.balanceCents(shopId)).toBe(0);
  });

  it("lets the owner upload a worker's sale, which is how a stranded device is read out", async () => {
    const shopId = await newShop();
    const event = saleEvent(shopId, { userId: workerId });

    const res = await sync([event], ownerToken);

    expect(res.body.accepted).toEqual([event.uuid]);
    expect(await credit.balanceCents(shopId)).toBe(45_000);
  });
});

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

/**
 * `type: 'return'` — the M6 ↔ M7 seam.
 *
 * M6 owns one decision here and it is not the return itself: what a failure MEANS to the device.
 * M7 owns the row, the pro-rata credit and the quarantine movement. These tests are about the
 * seam, so each one asks the same question in a different way: can a real return be lost?
 */
describe('POST /sync — returns are handed to M7 in one transaction', () => {
  it('defers, never rejects, when M7 has no ledger to credit', async () => {
    const restore = unbindCreditLedger();
    try {
      const shopId = await newShop();
      const event = v2ReturnEvent(shopId);

      const res = await sync([event]);

      // A 503 is the server's own gap. Rejecting would take a real return off the van's queue.
      expect(res.body.accepted).toEqual([]);
      expect(res.body.rejected).toEqual([]);
      const rows = await t.db.select().from(returns).where(eq(returns.id, event.uuid));
      expect(rows).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('stores the return and credits the shop once the ledger port is bound', async () => {
    const restore = bindCreditLedger();
    try {
      const shopId = await newShop();
      const event = v2ReturnEvent(shopId);

      const res = await sync([event]);

      expect(res.body.accepted).toEqual([event.uuid]);
      expect(res.body.rejected).toEqual([]);

      const [row] = await t.db.select().from(returns).where(eq(returns.id, event.uuid)).limit(1);
      expect(row!.shopId).toBe(shopId);
      expect(Number(row!.creditAmount)).toBe(150);
      // Signed for by the shop, and attributed to whoever uploaded it.
      expect(row!.signerName).toBe('Nimali Perera');
      expect(row!.recordedBy).toBe(workerId);

      // A return REDUCES what the shop owes: the ledger holds it as a negative entry.
      expect(await credit.balanceCents(shopId)).toBe(-15_000);
    } finally {
      restore();
    }
  });

  it('a re-sent return adds no second row and credits the shop no second time', async () => {
    const restore = bindCreditLedger();
    try {
      const shopId = await newShop();
      const event = v2ReturnEvent(shopId);

      await sync([event]);
      const again = await sync([event]);

      // Still accepted: the server holds it, which is all `accepted` ever claims.
      expect(again.body.accepted).toEqual([event.uuid]);
      const rows = await t.db.select().from(returns).where(eq(returns.id, event.uuid));
      expect(rows).toHaveLength(1);
      expect(await credit.balanceCents(shopId)).toBe(-15_000);
    } finally {
      restore();
    }
  });

  it('rejects a credit the server did not work out itself, and stores nothing', async () => {
    const restore = bindCreditLedger();
    try {
      const shopId = await newShop();
      // The van claims Rs 900 for one pack the server prices at Rs 150.
      const event = v2ReturnEvent(shopId, { creditCents: 90_000 });

      const res = await sync([event]);

      expect(res.body.accepted).toEqual([]);
      expect(res.body.rejected).toHaveLength(1);
      expect(res.body.rejected[0].uuid).toBe(event.uuid);
      const rows = await t.db.select().from(returns).where(eq(returns.id, event.uuid));
      expect(rows).toHaveLength(0);
      expect(await credit.balanceCents(shopId)).toBe(0);
    } finally {
      restore();
    }
  });

  it('rejects a payload whose uuid is not the event’s, before M7 is asked', async () => {
    const restore = bindCreditLedger();
    try {
      const shopId = await newShop();
      const event = v2ReturnEvent(shopId);
      event.payload.uuid = randomUUID();

      const res = await sync([event]);

      expect(res.body.rejected).toHaveLength(1);
      expect(res.body.rejected[0].reason).toMatch(/different uuid/);
      const rows = await t.db.select().from(returns).where(eq(returns.id, event.payload.uuid));
      expect(rows).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('a return that cannot be stored yet does not hold up the sale behind it', async () => {
    const restore = unbindCreditLedger();
    try {
      const shopId = await newShop();
      const blocked = v2ReturnEvent(shopId); // the ledger is gone: deferred
      const good = saleEvent(shopId);

      const res = await sync([blocked, good]);

      expect(res.body.accepted).toEqual([good.uuid]);
      expect(res.body.rejected).toEqual([]);
    } finally {
      restore();
    }
  });
});

/**
 * The catalogue half of the reply — the shop list and the price list the device caches.
 *
 * This is what makes a handheld straight out of the box usable: `/sync` and login are the only
 * calls it makes, so if these fields are missing it has no shops to bill and no prices to bill
 * them at.
 */
describe('POST /sync — the catalogue', () => {
  async function catalogue(events: unknown[] = []) {
    const res = await t.http
      .post('/api/sync')
      .set(bearer(workerToken))
      .send({ deviceId: 'van-1', events, includeCatalogue: true });
    expect(res.status).toBe(200);
    expect(SyncResponseSchema.safeParse(res.body).success).toBe(true);
    return res.body as {
      accepted: string[];
      shops?: { id: string; code: string; serverBalanceCents: number; isActive: boolean }[];
      products?: { id: string; sku: string; wholesalePriceCents: number; active: boolean }[];
    };
  }

  it('is left out entirely unless the device asks for it', async () => {
    const res = await sync([paymentEvent(await newShop())]);

    expect(res.body.shops).toBeUndefined();
    expect(res.body.products).toBeUndefined();
  });

  it('a device with nothing to upload can still ask, which is how a new one starts up', async () => {
    const body = await catalogue([]);

    expect(body.accepted).toEqual([]);
    expect(body.shops?.length).toBeGreaterThan(0);
    expect(body.products?.length).toBeGreaterThan(0);
  });

  it('prices the catalogue in integer cents, as the rest of this endpoint does', async () => {
    const body = await catalogue();

    const kd250 = body.products?.find((p) => p.sku === 'KD-250');
    // KD-250 is seeded at Rs 150.00, so the device must be told 15000 and never 150.
    expect(kd250?.wholesalePriceCents).toBe(15_000);
    expect(body.products?.every((p) => Number.isInteger(p.wholesalePriceCents))).toBe(true);
    expect(body.shops?.every((s) => Number.isInteger(s.serverBalanceCents))).toBe(true);
  });

  it('reports a balance that already includes the sale sent in the same request', async () => {
    const shopId = await newShop();

    // One request: the sale goes up and the refreshed balance comes back with it. A van that
    // syncs once and reads the reply must not see a figure that predates what it just sent.
    const body = await catalogue([saleEvent(shopId, { totalCents: 45_000 })]);

    expect(body.shops?.find((s) => s.id === shopId)?.serverBalanceCents).toBe(45_000);
  });

  it('nets payments off the balance it reports', async () => {
    const shopId = await newShop();
    await sync([saleEvent(shopId, { totalCents: 45_000 })]);
    await sync([paymentEvent(shopId, 20_000)]);

    const body = await catalogue();

    expect(body.shops?.find((s) => s.id === shopId)?.serverBalanceCents).toBe(25_000);
  });

  it('reports zero for a shop that has never been billed, rather than leaving it out', async () => {
    const shopId = await newShop();

    const body = await catalogue();

    const shop = body.shops?.find((s) => s.id === shopId);
    expect(shop).toBeDefined();
    expect(shop?.serverBalanceCents).toBe(0);
  });

  it('includes a deactivated shop, flagged, because it still has a balance to settle', async () => {
    const shopId = await newShop();
    await sync([saleEvent(shopId, { totalCents: 45_000 })]);

    const patched = await t.http
      .patch(`/api/shops/${shopId}`)
      .set(bearer(ownerToken))
      .send({ isActive: false });
    expect(patched.status).toBe(200);

    const body = await catalogue();

    const shop = body.shops?.find((s) => s.id === shopId);
    // Dropping it would not remove it from the device — the cache only upserts — it would just
    // freeze it at the last thing the van heard, which is worse than saying "no longer active".
    expect(shop?.isActive).toBe(false);
    expect(shop?.serverBalanceCents).toBe(45_000);
  });
});
