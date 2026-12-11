import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { productStockPolicies, products } from '@jogylink/db';
import {
  BatchChoiceResultSchema,
  ExpiryBatchListResponseSchema,
  ExpirySummaryResponseSchema,
  FefoResultSchema,
  LoadingPrioritySchema,
  WebEligibilityResponseSchema,
} from '@jogylink/shared';
import {
  BATCH_STOCK_SOURCE,
  StubBatchStockSource,
  type BatchStockRow,
} from '../src/expiry/batch-stock.source';
import { ExpiryClock } from '../src/expiry/expiry-policy.service';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let batchStockSource: StubBatchStockSource;
let owner: string;
let worker: string;
let kd: string; // Kalu Dodol 250g
let al: string; // Aluwa Pack 12

/**
 * A pinned "now" far from the real date, so a broken clock pin fails loudly. 23:30 UTC on
 * Mar 9 is 05:00 on Mar 10 in Colombo: the Colombo day is the one that must count.
 */
const TODAY = '2027-03-10';
const NOW = new Date('2027-03-09T23:30:00.000Z');

const batchId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function inDays(days: number): string {
  const d = new Date(`${TODAY}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function row(
  n: number,
  productId: string,
  days: number,
  onHand: number,
  extra: Partial<BatchStockRow> = {},
): BatchStockRow {
  return {
    batchId: batchId(n),
    batchCode: `B-${String(n).padStart(4, '0')}`,
    productId,
    supplierId: null,
    expiryDate: inDays(days),
    location: 'STORE',
    onHand,
    available: onHand,
    held: false,
    unitCost: '100.00',
    ...extra,
  };
}

/** One batch in every stage and every awkward case. */
function fixtures(): BatchStockRow[] {
  return [
    row(1, kd, 120, 50), // safe, web-eligible
    row(2, kd, 30, 20, { available: 15 }), // watch; 5 reserved for the website
    row(3, kd, 10, 10, { location: 'LORRY' }), // act now
    row(4, kd, 3, 5, { location: 'LORRY' }), // blocked: near expiry
    row(5, kd, -5, 8), // blocked: expired
    row(6, kd, 60, 12, { held: true }), // blocked: held
    row(7, kd, 50, 7, { location: 'QUARANTINE' }), // blocked: quarantined
    row(8, kd, 90, 0), // empty — never listed
    row(9, al, 100, 40, { unitCost: null }), // safe, STORE, cost unknown
    row(10, al, 100, 30, { location: 'LORRY', unitCost: '200.00' }),
    row(12, al, 40, 5, { location: 'LORRY' }), // tie on expiry with 11…
    row(11, al, 40, 5, { location: 'LORRY' }), // …lower batch id goes first
  ];
}

beforeAll(async () => {
  batchStockSource = new StubBatchStockSource();
  t = await createTestApp({
    providerOverrides: [{ provide: BATCH_STOCK_SOURCE, useValue: batchStockSource }],
  });
  owner = await t.ownerToken();
  worker = await t.workerToken();
  const rows = await t.db
    .select({ id: products.id, sku: products.sku })
    .from(products)
    .where(inArray(products.sku, ['KD-250', 'AL-12']));
  kd = rows.find((r) => r.sku === 'KD-250')!.id;
  al = rows.find((r) => r.sku === 'AL-12')!.id;
  vi.spyOn(t.moduleRef.get(ExpiryClock), 'now').mockReturnValue(NOW);
});
afterAll(() => t.close());

beforeEach(async () => {
  batchStockSource.rows = fixtures();
  await t.db.delete(productStockPolicies);
});

const getAs = (path: string, token = owner) => t.http.get(`/api${path}`).set(bearer(token));
const postAs = (path: string, body: object, token = owner) =>
  t.http.post(`/api${path}`).set(bearer(token)).send(body);

describe('access', () => {
  it('needs a login', async () => {
    expect((await t.http.get('/api/expiry/batches')).status).toBe(401);
    expect((await t.http.post('/api/fefo/pick').send({})).status).toBe(401);
  });

  it('expiry screens are for the owner only', async () => {
    expect((await getAs('/expiry/batches', worker)).status).toBe(403);
    expect((await getAs('/expiry/summary', worker)).status).toBe(403);
  });

  it('FEFO advice is open to the worker too', async () => {
    const res = await postAs('/fefo/pick', { productId: kd, qty: 1, channel: 'pos_sale' }, worker);
    expect(res.status).toBe(200);
  });
});

describe('GET /api/expiry/batches', () => {
  it('lists every non-empty batch-in-a-location with its stage, most urgent first', async () => {
    const res = await getAs('/expiry/batches?pageSize=100');
    expect(res.status).toBe(200);
    const body = ExpiryBatchListResponseSchema.parse(res.body);

    expect(body.today).toBe(TODAY); // Colombo date, not the UTC one
    expect(body.total).toBe(11); // batch 8 is empty
    expect(body.items.map((r) => r.stage)).toEqual([
      'blocked',
      'blocked',
      'blocked',
      'blocked',
      'act_now',
      'watch',
      'watch',
      'watch',
      'safe',
      'safe',
      'safe',
    ]);
    // Within blocked: earliest expiry first.
    expect(body.items.slice(0, 4).map((r) => [r.batchCode, r.reason])).toEqual([
      ['B-0005', 'expired'],
      ['B-0004', 'near_expiry'],
      ['B-0007', 'non_sellable_location'],
      ['B-0006', 'held'],
    ]);
  });

  it('joins the product and reports value at cost, not selling price', async () => {
    const body = ExpiryBatchListResponseSchema.parse(
      (await getAs('/expiry/batches?pageSize=100')).body,
    );
    const safeKd = body.items.find((r) => r.batchCode === 'B-0001')!;
    expect(safeKd).toMatchObject({
      productName: 'Kalu Dodol 250g',
      sku: 'KD-250',
      daysRemaining: 120,
      qtyOnHand: 50,
      available: 50,
      unitCost: 100,
      valueAtCost: 5000,
    });
    expect(body.items.find((r) => r.batchCode === 'B-0002')?.available).toBe(15);
    expect(body.items.find((r) => r.batchCode === 'B-0009')).toMatchObject({
      unitCost: null,
      valueAtCost: null,
    });
  });

  it('filters by stage, location, product and search text', async () => {
    const stage = ExpiryBatchListResponseSchema.parse(
      (await getAs('/expiry/batches?stage=watch')).body,
    );
    expect(stage.items.every((r) => r.stage === 'watch')).toBe(true);
    expect(stage.total).toBe(3);

    const lorry = ExpiryBatchListResponseSchema.parse(
      (await getAs('/expiry/batches?location=LORRY')).body,
    );
    expect(lorry.items.every((r) => r.location === 'LORRY')).toBe(true);
    expect(lorry.total).toBe(5);

    const product = ExpiryBatchListResponseSchema.parse(
      (await getAs(`/expiry/batches?productId=${al}`)).body,
    );
    expect(product.total).toBe(4);

    const search = ExpiryBatchListResponseSchema.parse(
      (await getAs('/expiry/batches?q=al-12')).body,
    );
    expect(search.total).toBe(4);
    const byCode = ExpiryBatchListResponseSchema.parse(
      (await getAs('/expiry/batches?q=b-0003')).body,
    );
    expect(byCode.items.map((r) => r.batchCode)).toEqual(['B-0003']);
  });

  it('pages on the server', async () => {
    const page2 = ExpiryBatchListResponseSchema.parse(
      (await getAs('/expiry/batches?page=2&pageSize=4')).body,
    );
    expect(page2).toMatchObject({ page: 2, pageSize: 4, total: 11 });
    expect(page2.items).toHaveLength(4);
    expect(page2.items[0]?.stage).toBe('act_now');
  });

  it('rejects an unknown stage or location', async () => {
    expect((await getAs('/expiry/batches?stage=GREEN')).status).toBe(400);
    expect((await getAs('/expiry/batches?location=VAN')).status).toBe(400);
  });

  it('applies a per-product policy override', async () => {
    await t.db
      .insert(productStockPolicies)
      .values({ productId: kd, greenMinDays: 20, yellowMinDays: 10, orangeMinDays: 4 });
    const body = ExpiryBatchListResponseSchema.parse(
      (await getAs(`/expiry/batches?productId=${kd}`)).body,
    );
    const stageOf = (code: string) => body.items.find((r) => r.batchCode === code)?.stage;
    expect(stageOf('B-0003')).toBe('watch'); // 10 days: act now by default, watch for this product
    expect(stageOf('B-0002')).toBe('safe'); // 30 days
    expect(stageOf('B-0004')).toBe('blocked'); // 3 days, below 4
  });

  it('fails loudly when an override no longer fits the system settings', async () => {
    // Global green is 46; a yellow of 50 would make a batch two stages at once.
    await t.db.insert(productStockPolicies).values({ productId: kd, yellowMinDays: 50 });
    const res = await getAs('/expiry/batches');
    expect(res.status).toBe(422);
    expect(res.body.message).toContain(kd);
  });

  it('is empty, not an error, while M2/M4 have no batches yet', async () => {
    batchStockSource.rows = [];
    const body = ExpiryBatchListResponseSchema.parse((await getAs('/expiry/batches')).body);
    expect(body).toMatchObject({ total: 0, items: [] });
  });
});

describe('GET /api/expiry/summary', () => {
  it('counts sellable stock (STORE + LORRY) per stage, most urgent first, at cost', async () => {
    const res = await getAs('/expiry/summary');
    expect(res.status).toBe(200);
    const body = ExpirySummaryResponseSchema.parse(res.body);
    expect(body.today).toBe(TODAY);
    expect(body.stages.map((s) => s.stage)).toEqual(['blocked', 'act_now', 'watch', 'safe']);

    const by = Object.fromEntries(body.stages.map((s) => [s.stage, s]));
    // blocked: expired 8 + near 5 + held 12. The quarantined batch (7) is M7's to report.
    expect(by.blocked).toMatchObject({ batches: 3, units: 25, valueAtCost: 2500 });
    expect(by.act_now).toMatchObject({ batches: 1, units: 10, valueAtCost: 1000 });
    // watch: KD 20 + the two AL tie batches 5 + 5
    expect(by.watch).toMatchObject({ batches: 3, units: 30, valueAtCost: 3000 });
    // safe: KD 50 @100 + AL 30 @200, and AL's 40 with no cost recorded
    expect(by.safe).toMatchObject({
      batches: 3,
      units: 120,
      valueAtCost: 11000,
      batchesWithoutCost: 1,
    });
  });
});

describe('POST /api/fefo/pick', () => {
  it('POS sale picks from the lorry, earliest expiry first, and reports the shortfall', async () => {
    const res = await postAs('/fefo/pick', { productId: kd, qty: 12, channel: 'pos_sale' });
    expect(res.status).toBe(200);
    const body = FefoResultSchema.parse(res.body);
    // Batch 4 (3 days) is blocked, so only batch 3 (10 days) can be sold.
    expect(body.allocations.map((a) => [a.batchCode, a.qty, a.stage])).toEqual([
      ['B-0003', 10, 'act_now'],
    ]);
    expect(body.shortfall).toBe(2);
  });

  it('breaks a tie on expiry with the lower batch id', async () => {
    const body = FefoResultSchema.parse(
      (await postAs('/fefo/pick', { productId: al, qty: 7, channel: 'pos_sale' })).body,
    );
    expect(body.allocations.map((a) => [a.batchCode, a.qty])).toEqual([
      ['B-0011', 5],
      ['B-0012', 2],
    ]);
  });

  it('lorry loading takes from the store, skipping blocked and held batches, using available qty', async () => {
    const body = FefoResultSchema.parse(
      (await postAs('/fefo/pick', { productId: kd, qty: 70, channel: 'lorry_loading' })).body,
    );
    expect(body.allocations.map((a) => [a.batchCode, a.qty])).toEqual([
      ['B-0002', 15], // 20 on hand, 5 reserved for the website
      ['B-0001', 50],
    ]);
    expect(body.shortfall).toBe(5);
  });

  it('the website gets only safe STORE stock that passes the freshness rule', async () => {
    const body = FefoResultSchema.parse(
      (await postAs('/fefo/pick', { productId: al, qty: 50, channel: 'web' })).body,
    );
    expect(body.allocations.map((a) => [a.batchCode, a.qty])).toEqual([['B-0009', 40]]);
    expect(body.shortfall).toBe(10);
  });

  it('validates the request', async () => {
    expect(
      (await postAs('/fefo/pick', { productId: kd, qty: 0, channel: 'pos_sale' })).status,
    ).toBe(400);
    expect((await postAs('/fefo/pick', { productId: kd, qty: 1, channel: 'van' })).status).toBe(
      400,
    );
  });
});

describe('POST /api/fefo/validate', () => {
  const check = async (body: object) => {
    const res = await postAs('/fefo/validate', body, worker);
    expect(res.status).toBe(200);
    return BatchChoiceResultSchema.parse(res.body);
  };

  it('accepts the FEFO batch', async () => {
    expect(
      await check({ productId: kd, batchId: batchId(3), qty: 4, channel: 'pos_sale' }),
    ).toMatchObject({ ok: true, stage: 'act_now', fefoCompliant: true });
  });

  it('rejects a blocked (near-expiry) batch', async () => {
    expect(
      await check({ productId: kd, batchId: batchId(4), qty: 1, channel: 'pos_sale' }),
    ).toMatchObject({ ok: false, reason: 'blocked' });
  });

  it('rejects a held batch', async () => {
    expect(
      await check({ productId: kd, batchId: batchId(6), qty: 1, channel: 'lorry_loading' }),
    ).toMatchObject({ ok: false, reason: 'held' });
  });

  it('rejects more than is available (reservations included)', async () => {
    expect(
      await check({ productId: kd, batchId: batchId(2), qty: 16, channel: 'lorry_loading' }),
    ).toMatchObject({ ok: false, reason: 'insufficient_quantity' });
  });

  it("rejects another product's batch", async () => {
    expect(
      await check({ productId: kd, batchId: batchId(10), qty: 1, channel: 'pos_sale' }),
    ).toMatchObject({ ok: false, reason: 'wrong_product' });
  });

  it('rejects a batch that is not in the channel location', async () => {
    expect(
      await check({ productId: kd, batchId: batchId(1), qty: 1, channel: 'pos_sale' }),
    ).toMatchObject({ ok: false, reason: 'batch_not_found' });
  });
});

describe('GET /api/fefo/loading-priorities', () => {
  it('lists STORE batches in FEFO order with "sell first" and loadable flags', async () => {
    const res = await getAs(`/fefo/loading-priorities?productIds=${kd}`, worker);
    expect(res.status).toBe(200);
    const list = LoadingPrioritySchema.array().parse(res.body);
    expect(list.map((p) => [p.batchCode, p.stage, p.sellFirst, p.loadable])).toEqual([
      ['B-0005', 'blocked', false, false],
      ['B-0002', 'watch', true, true],
      ['B-0006', 'blocked', false, false],
      ['B-0008', 'safe', false, false], // empty
      ['B-0001', 'safe', false, true],
    ]);
  });

  it('needs at least one valid product id', async () => {
    expect((await getAs('/fefo/loading-priorities', worker)).status).toBe(400);
    expect((await getAs('/fefo/loading-priorities?productIds=nope', worker)).status).toBe(400);
  });
});

describe('GET /api/web-eligibility', () => {
  it('gives the qty the website may sell per product, and the date it would ship first', async () => {
    const unknown = batchId(999);
    const res = await getAs(`/web-eligibility?productIds=${kd},${al},${unknown}`);
    expect(res.status).toBe(200);
    expect(WebEligibilityResponseSchema.parse(res.body)).toEqual([
      // Only batch 1: batch 2 is watch, 6 is held, 3/4 are on the lorry.
      { productId: kd, eligibleQty: 50, nextExpiryDate: inDays(120) },
      { productId: al, eligibleQty: 40, nextExpiryDate: inDays(100) },
      { productId: unknown, eligibleQty: 0, nextExpiryDate: null },
    ]);
  });

  it('accepts repeated productIds parameters too', async () => {
    const res = await getAs(`/web-eligibility?productIds=${kd}&productIds=${al}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  it('a held batch becoming un-held changes the answer on the next request (nothing cached)', async () => {
    const source = batchStockSource;
    source.rows = source.rows.map((r) => (r.batchId === batchId(6) ? { ...r, held: false } : r));
    const body = WebEligibilityResponseSchema.parse(
      (await getAs(`/web-eligibility?productIds=${kd}`)).body,
    );
    expect(body[0]?.eligibleQty).toBe(62); // 50 + the 12 from batch 6 (60 days left)
  });
});

describe('module wiring', () => {
  it('reads the product policy table that Phase 2 created', async () => {
    await t.db.insert(productStockPolicies).values({ productId: al, safetyStock: 5 });
    const [p] = await t.db
      .select()
      .from(productStockPolicies)
      .where(eq(productStockPolicies.productId, al));
    expect(p?.safetyStock).toBe(5);
  });
});
