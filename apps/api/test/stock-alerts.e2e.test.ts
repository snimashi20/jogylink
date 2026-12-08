import { Logger } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { productStockPolicies, products, stockAlerts, users } from '@jogylink/db';
import {
  StockAlertListResponseSchema,
  StockAlertRecalculationSchema,
  StockAlertResponseSchema,
  type StockAlertRecalculation,
  type StockAlertResponse,
} from '@jogylink/shared';
import {
  BATCH_STOCK_SOURCE,
  StubBatchStockSource,
  type BatchStockRow,
} from '../src/expiry/batch-stock.source';
import { ExpiryClock } from '../src/expiry/expiry-policy.service';
import { StockAlertsJob } from '../src/stock-alerts/stock-alerts.job';
import { StockAlertsService } from '../src/stock-alerts/stock-alerts.service';
import { insertBatches, insertSuppliers } from './helpers/m2-fixtures';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let owner: string;
let worker: string;
let ownerId: string;
let clock: MockInstance<() => Date>;
let stock: StubBatchStockSource;
let kd: string; // Kalu Dodol 250g
let al: string; // Aluwa Pack 12
let tg: string; // Thala Guli 100g — the owner's own reorder level of 30, nothing in stock

/** 05:00 on Mar 10 in Colombo. Default thresholds: safe ≥ 46, watch ≥ 22, act now ≥ 8 days. */
const TODAY = '2027-03-10';
const NOW = new Date('2027-03-09T23:30:00.000Z');
const DAY = 86_400_000;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S1 = uuid(901);

function inDays(days: number): string {
  return new Date(Date.parse(`${TODAY}T00:00:00.000Z`) + days * DAY).toISOString().slice(0, 10);
}

function batch(
  n: number,
  productId: string,
  days: number,
  onHand: number,
  extra: Partial<BatchStockRow> = {},
): BatchStockRow {
  return {
    batchId: uuid(n),
    batchCode: `B-${n}`,
    productId,
    supplierId: S1,
    expiryDate: inDays(days),
    location: 'STORE',
    onHand,
    available: onHand,
    held: false,
    unitCost: '100.00',
    ...extra,
  };
}

/** Plenty of stock for every product not under test, so no stray reorder alerts. */
function fixtures(): BatchStockRow[] {
  return [
    batch(1, kd, 120, 10), // safe — no alert
    batch(2, kd, 30, 10), // watch
    batch(3, kd, 10, 5, { location: 'LORRY' }), // act now
    batch(4, al, 3, 5), // blocked: near expiry
    batch(5, al, 3, 5, { location: 'QUARANTINE' }), // quarantined — M7's concern, no alert
    batch(6, al, 30, 0), // empty — no alert
  ];
}

const row = (n: number) => stock.rows.find((r) => r.batchId === uuid(n))!;

beforeAll(async () => {
  stock = new StubBatchStockSource();
  t = await createTestApp({
    providerOverrides: [{ provide: BATCH_STOCK_SOURCE, useValue: stock }],
  });
  owner = await t.ownerToken();
  worker = await t.workerToken();
  const found = await t.db
    .select({ id: products.id, sku: products.sku })
    .from(products)
    .where(inArray(products.sku, ['KD-250', 'AL-12', 'TG-100']));
  const bySku = (sku: string) => found.find((r) => r.sku === sku)!.id;
  kd = bySku('KD-250');
  al = bySku('AL-12');
  tg = bySku('TG-100');
  ownerId = (await t.db.select({ id: users.id }).from(users).where(eq(users.username, 'owner')))[0]!
    .id;
  await t.db.insert(productStockPolicies).values({ productId: tg, reorderLevel: 30 });
  clock = vi.spyOn(t.moduleRef.get(ExpiryClock), 'now');
  await insertSuppliers(t, [{ id: S1, name: 'Lanka Sweets' }]);
  // Alerts point at M2's `batch` rows; the quantities still come from the stock stub (M4).
  await insertBatches(
    t,
    S1,
    Array.from({ length: 20 }, (_, i) => ({ id: uuid(i + 1), productId: kd })),
  );
});
afterAll(() => t.close());

beforeEach(async () => {
  clock.mockReturnValue(NOW);
  await t.db.execute(
    sql`truncate purchase_order_receipt, purchase_order_line, purchase_order, stock_alert cascade`,
  );
  stock.rows = fixtures();
});

const getAs = (path: string, token = owner) => t.http.get(`/api${path}`).set(bearer(token));
const postAs = (path: string, body: object = {}, token = owner) =>
  t.http.post(`/api${path}`).set(bearer(token)).send(body);

async function recalculate(): Promise<StockAlertRecalculation> {
  const res = await postAs('/stock-alerts/recalculate');
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return StockAlertRecalculationSchema.parse(res.body);
}

async function alerts(query = ''): Promise<StockAlertResponse[]> {
  const res = await getAs(`/stock-alerts${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return StockAlertListResponseSchema.parse(res.body).items;
}

const allRows = () => t.db.select().from(stockAlerts);
const alertFor = async (batchN: number) =>
  (await alerts()).find((a) => a.batchId === uuid(batchN))!;
const reorderAlert = async () => (await alerts()).find((a) => a.type === 'reorder')!;

// =============================================================================================

describe('access', () => {
  it('needs a login and is for the owner only', async () => {
    expect((await t.http.get('/api/stock-alerts')).status).toBe(401);
    expect((await getAs('/stock-alerts', worker)).status).toBe(403);
    expect((await postAs('/stock-alerts/recalculate', {}, worker)).status).toBe(403);
  });
});

describe('recalculate', () => {
  it('raises one alert per non-safe batch with sellable stock, and one per product to reorder', async () => {
    const r = await recalculate();
    expect(r).toEqual({ today: TODAY, created: 4, superseded: 0, resolved: 0, active: 4 });

    const list = await alerts();
    expect(list.map((a) => [a.type, a.batchCode, a.stage])).toEqual([
      ['expiry', 'B-4', 'blocked'],
      ['expiry', 'B-3', 'act_now'],
      ['expiry', 'B-2', 'watch'],
      ['reorder', null, null],
    ]);
    expect(list[1]).toMatchObject({
      status: 'open',
      productId: kd,
      productName: 'Kalu Dodol 250g',
      supplierId: S1,
      details: {
        batchCode: 'B-3',
        expiryDate: inDays(10),
        daysRemaining: 10,
        reason: null,
        qtyOnHand: 5,
        locations: ['LORRY'],
      },
    });
    expect(list[3]).toMatchObject({
      productId: tg,
      details: { reorderPoint: 30, reorderPointSource: 'manual', inventoryPosition: 0 },
    });
  });

  it('running it again creates no duplicates', async () => {
    await recalculate();
    const again = await recalculate();
    expect(again).toMatchObject({ created: 0, superseded: 0, resolved: 0, active: 4 });
    expect(await allRows()).toHaveLength(4);
  });

  it('two runs at the same moment still create no duplicates', async () => {
    const [a, b] = await Promise.all([recalculate(), recalculate()]);
    expect(a.created + b.created).toBe(4);
    expect(await allRows()).toHaveLength(4);
  });

  it('a batch moving to a worse stage supersedes its alert with a new one', async () => {
    await recalculate();
    const old = await alertFor(2);
    row(2).expiryDate = inDays(15); // watch → act now

    const r = await recalculate();
    expect(r).toMatchObject({ created: 1, superseded: 1, resolved: 0, active: 4 });

    const fresh = await alertFor(2);
    expect(fresh).toMatchObject({ stage: 'act_now', status: 'open' });
    expect(fresh.id).not.toBe(old.id);
    const [stored] = await t.db.select().from(stockAlerts).where(eq(stockAlerts.id, old.id));
    expect(stored).toMatchObject({ status: 'superseded', supersededBy: fresh.id });
    expect(stored!.closedAt).not.toBeNull();
  });

  it('the days going by do the same: the next day re-stages every batch', async () => {
    await recalculate();
    clock.mockReturnValue(new Date(NOW.getTime() + 9 * DAY)); // B-2: 21 days, B-3: 1 day
    const r = await recalculate();
    expect(r).toMatchObject({ today: inDays(9), created: 2, superseded: 2 });
    expect((await alertFor(2)).stage).toBe('act_now');
    expect((await alertFor(3)).stage).toBe('blocked');
  });

  it('auto-resolves an alert when its cause goes away', async () => {
    await recalculate();
    const ids = {
      b3: (await alertFor(3)).id,
      b4: (await alertFor(4)).id,
      reorder: (await reorderAlert()).id,
    };
    row(3).onHand = 0; // sold out
    row(4).location = 'QUARANTINE'; // moved out of sellable stock
    stock.rows.push(batch(7, tg, 120, 50)); // TG back above its reorder level

    const r = await recalculate();
    expect(r).toMatchObject({ created: 0, superseded: 0, resolved: 3, active: 1 });
    const stored = await t.db
      .select()
      .from(stockAlerts)
      .where(inArray(stockAlerts.id, Object.values(ids)));
    for (const a of stored) {
      expect(a).toMatchObject({ status: 'resolved', resolution: 'auto_resolved' });
      expect(a.closedAt).not.toBeNull();
    }
    const resolved = await alerts('?status=resolved');
    expect(resolved.map((a) => a.resolution)).toEqual([
      'auto_resolved',
      'auto_resolved',
      'auto_resolved',
    ]);
  });

  it('a batch improving (stock replaced by a fresher date) resolves rather than supersedes', async () => {
    await recalculate();
    row(3).expiryDate = inDays(30); // act now → watch is not "worse"
    const r = await recalculate();
    expect(r).toMatchObject({ created: 1, superseded: 0, resolved: 1 });
  });

  it('a batch split between the store and a lorry raises one alert, at its worst stage', async () => {
    stock.rows = [
      batch(8, kd, 30, 4),
      batch(8, kd, 30, 6, { location: 'LORRY', held: true }), // held → blocked
    ];
    stock.rows.push(batch(9, tg, 120, 50));
    await recalculate();
    const list = await alerts();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      stage: 'blocked',
      details: { qtyOnHand: 10, reason: 'held', locations: ['LORRY', 'STORE'] },
    });
  });

  it('recalculateFor only touches the given products', async () => {
    await recalculate();
    row(2).expiryDate = inDays(120); // KD's watch alert would resolve…
    stock.rows.push(batch(7, tg, 120, 50)); // …and so would TG's reorder alert

    const r = await t.moduleRef.get(StockAlertsService).recalculateFor([kd]);
    expect(r).toMatchObject({ created: 0, resolved: 1 });
    expect((await reorderAlert()).status).toBe('open'); // TG untouched until its own run
    expect((await t.moduleRef.get(StockAlertsService).recalculateFor([])).created).toBe(0);
  });
});

describe('POST /api/stock-alerts/:id/outcome', () => {
  it('accepts only the actions offered for the stage', async () => {
    await recalculate();
    const watch = await alertFor(2);
    const blocked = await alertFor(4);
    const path = (id: string) => `/stock-alerts/${id}/outcome`;

    expect((await postAs(path(watch.id), { outcome: 'write_off' })).status).toBe(422);
    expect((await postAs(path(blocked.id), { outcome: 'marked_sell_first' })).status).toBe(422);
    expect((await postAs(path(watch.id), { outcome: 'nonsense' })).status).toBe(400);

    const res = await postAs(path(blocked.id), { outcome: 'write_off', note: 'Mould on lids' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(StockAlertResponseSchema.parse(res.body)).toMatchObject({
      status: 'actioned',
      outcome: 'write_off',
      outcomeNote: 'Mould on lids',
      actionedBy: ownerId,
    });
  });

  it('stays open until an outcome is logged, and an actioned alert is not raised again', async () => {
    await recalculate();
    await recalculate();
    const watch = await alertFor(2);
    expect(watch.status).toBe('open');

    await postAs(`/stock-alerts/${watch.id}/outcome`, { outcome: 'marked_sell_first' });
    expect(await recalculate()).toMatchObject({ created: 0, resolved: 0, active: 4 });
    expect((await alerts()).some((a) => a.id === watch.id)).toBe(false); // the list defaults to open
    expect((await alerts('?status=actioned')).map((a) => a.id)).toEqual([watch.id]);

    const again = await postAs(`/stock-alerts/${watch.id}/outcome`, {
      outcome: 'marked_sell_first',
    });
    expect(again.status).toBe(409);
  });

  it('an actioned alert is still superseded when its batch gets worse', async () => {
    await recalculate();
    const watch = await alertFor(2);
    await postAs(`/stock-alerts/${watch.id}/outcome`, { outcome: 'marked_sell_first' });
    row(2).expiryDate = inDays(15);
    expect(await recalculate()).toMatchObject({ created: 1, superseded: 1 });
    expect((await alertFor(2)).stage).toBe('act_now');
  });

  it('a reorder alert is answered by a purchase order that includes its product', async () => {
    await recalculate();
    const alert = await reorderAlert();
    const path = `/stock-alerts/${alert.id}/outcome`;
    expect((await postAs(path, { outcome: 'po_created' })).status).toBe(400);
    expect((await postAs(path, { outcome: 'marked_sell_first' })).status).toBe(422);

    const other = await postAs('/purchase-orders', {
      supplierId: S1,
      lines: [{ productId: kd, orderedQty: 10 }],
    });
    expect((await postAs(path, { outcome: 'po_created', poId: other.body.id })).status).toBe(422);

    const cancelled = await postAs('/purchase-orders', {
      supplierId: S1,
      lines: [{ productId: tg, orderedQty: 40 }],
    });
    await postAs(`/purchase-orders/${cancelled.body.id}/cancel`, { reason: 'Wrong supplier' });
    expect((await postAs(path, { outcome: 'po_created', poId: cancelled.body.id })).status).toBe(
      422,
    );

    const po = await postAs('/purchase-orders', {
      supplierId: S1,
      lines: [{ productId: tg, orderedQty: 40 }],
    });
    const res = await postAs(path, { outcome: 'po_created', poId: po.body.id });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'actioned', outcome: 'po_created', poId: po.body.id });
  });

  it('404 for an unknown alert', async () => {
    const res = await postAs(`/stock-alerts/${uuid(777)}/outcome`, { outcome: 'write_off' });
    expect(res.status).toBe(404);
  });
});

describe('with purchase orders (Phase 4)', () => {
  async function poFromAlert(orderedQty: number) {
    const alert = await reorderAlert();
    const po = await postAs('/purchase-orders', {
      supplierId: S1,
      alertId: alert.id,
      lines: [{ productId: tg, orderedQty, agreedUnitPrice: 80 }],
    });
    expect(po.status, JSON.stringify(po.body)).toBe(201);
    return { alert, po: po.body as { id: string } };
  }

  it('cannot supply leaves the alert open, and recalculating does not raise a second one', async () => {
    await recalculate();
    const { alert, po } = await poFromAlert(40);
    await t.http
      .patch(`/api/purchase-orders/${po.id}/call-log`)
      .set(bearer(owner))
      .send({ outcome: 'cannot_supply' });

    expect(await recalculate()).toMatchObject({ created: 0, resolved: 0 });
    expect((await reorderAlert()).id).toBe(alert.id);
    expect((await reorderAlert()).status).toBe('open');
  });

  it('a confirmed order covering the shortfall resolves the reorder alert on the next run', async () => {
    await recalculate();
    const { alert, po } = await poFromAlert(40);
    await t.http
      .patch(`/api/purchase-orders/${po.id}/call-log`)
      .set(bearer(owner))
      .send({ outcome: 'agreed', expectedDate: inDays(3) });

    const [actioned] = await t.db.select().from(stockAlerts).where(eq(stockAlerts.id, alert.id));
    expect(actioned).toMatchObject({ status: 'actioned', outcome: 'po_created' });

    // 40 on the way > the level of 30: the cause is gone.
    expect(await recalculate()).toMatchObject({ resolved: 1 });
    const [done] = await t.db.select().from(stockAlerts).where(eq(stockAlerts.id, alert.id));
    expect(done).toMatchObject({ status: 'resolved', outcome: 'po_created' });
  });
});

describe('the daily job', () => {
  it('is scheduled at 00:05 Colombo', () => {
    const job = t.moduleRef.get(SchedulerRegistry).getCronJob('m3-stock-alerts-daily');
    expect(job).toBeDefined();
    expect(String(job.cronTime.source)).toBe('5 0 * * *');
    expect(job.cronTime.timeZone).toBe('Asia/Colombo');
  });

  it('runs the same recalculation', async () => {
    await t.moduleRef.get(StockAlertsJob).runDaily();
    expect(await allRows()).toHaveLength(4);
  });

  it('logs a failure instead of crashing the API', async () => {
    const spy = vi
      .spyOn(t.moduleRef.get(StockAlertsService), 'recalculate')
      .mockRejectedValueOnce(new Error('database down'));
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      await expect(t.moduleRef.get(StockAlertsJob).runDaily()).resolves.toBeUndefined();
      expect(logged).toHaveBeenCalledWith(
        'Daily stock alert run failed',
        expect.stringContaining('database down'),
      );
    } finally {
      spy.mockRestore();
      logged.mockRestore();
    }
  });
});
