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
import {
  productStockPolicies,
  products,
  saleLines,
  sales,
  shops,
  stockAlerts,
  users,
  webOrderLines,
  webOrders,
  suppliers,
} from '@jogylink/db';
import {
  PurchaseOrderListResponseSchema,
  PurchaseOrderResponseSchema,
  ReceiptResultSchema,
  ReorderListResponseSchema,
  type PurchaseOrderResponse,
  type ReorderListResponse,
} from '@jogylink/shared';
import {
  BATCH_STOCK_SOURCE,
  StubBatchStockSource,
  type BatchStockRow,
} from '../src/expiry/batch-stock.source';
import { ExpiryClock } from '../src/expiry/expiry-policy.service';
import { insertBatches, insertProductSuppliers, insertSuppliers } from './helpers/m2-fixtures';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let batchStockSource: StubBatchStockSource;
let owner: string;
let worker: string;
let clock: MockInstance<() => Date>;
let kd: string; // Kalu Dodol 250g — sells 10 a day, preferred supplier S1
let al: string; // Aluwa Pack 12 — plenty of stock, never sells
let tg: string; // Thala Guli 100g — manual reorder level, no supplier
let kd500: string; // Kalu Dodol 500g — no supplier, no manual level
let ownerId: string;

/** 23:30 UTC on Mar 9 is 05:00 on Mar 10 in Colombo — the Colombo day is the one that counts. */
const TODAY = '2027-03-10';
const NOW = new Date('2027-03-09T23:30:00.000Z');
const DAY = 86_400_000;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S1 = uuid(901); // Lanka Sweets
const S2 = uuid(902); // Ruhuna Foods

/** An instant at a Colombo wall-clock time. */
const colombo = (day: string, time = '10:00') => new Date(`${day}T${time}:00.000+05:30`);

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

let receiptNo = 0;
async function sale(shopId: string, at: Date, productId: string, qty: number, reversed = false) {
  receiptNo++;
  const [s] = await t.db
    .insert(sales)
    .values({
      receiptNo: `R-${receiptNo}`,
      shopId,
      soldAt: at,
      status: reversed ? 'reversed' : 'completed',
      reversalReason: reversed ? 'Wrong shop' : null,
      reversedAt: reversed ? at : null,
      goodsTotal: '0.00',
      netBill: '0.00',
      totalDue: '0.00',
      paidAmount: '0.00',
      outstandingBalance: '0.00',
      paymentType: 'cash',
      servedBy: ownerId,
    })
    .returning({ id: sales.id });
  await t.db.insert(saleLines).values({
    saleId: s!.id,
    productId,
    batchCode: 'B-OLD',
    qty,
    unitPrice: '1.00',
    lineTotal: `${qty}.00`,
  });
}

let orderNo = 0;
async function webOrder(at: Date, productId: string, quantity: number, cancelled = false) {
  orderNo++;
  const [o] = await t.db
    .insert(webOrders)
    .values({
      orderNumber: `WO-2027-${String(orderNo).padStart(5, '0')}`,
      trackingToken: `token-${orderNo}-abcdefghijklmnopqrstuvwxyz0123456789`,
      status: cancelled ? 'cancelled' : 'packed',
      statusReason: cancelled ? 'Customer changed mind' : null,
      customerName: 'Nimali Perera',
      phone: '0771234567',
      addressLine: '12 Temple Road',
      city: 'Horana',
      paymentMethod: 'cod',
      paymentStatus: 'awaiting_collection',
      subtotal: '0.00',
      deliveryCharge: '0.00',
      total: '0.00',
      createdAt: at,
    })
    .returning({ id: webOrders.id });
  await t.db.insert(webOrderLines).values({
    webOrderId: o!.id,
    productId,
    productName: 'x',
    quantity,
    unitPrice: '1.00',
    lineTotal: `${quantity}.00`,
  });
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
    .where(inArray(products.sku, ['KD-250', 'AL-12', 'TG-100', 'KD-500']));
  const bySku = (sku: string) => rows.find((r) => r.sku === sku)!.id;
  kd = bySku('KD-250');
  al = bySku('AL-12');
  tg = bySku('TG-100');
  kd500 = bySku('KD-500');
  ownerId = (await t.db.select({ id: users.id }).from(users).where(eq(users.username, 'owner')))[0]!
    .id;

  clock = vi.spyOn(t.moduleRef.get(ExpiryClock), 'now');

  await t.db.insert(productStockPolicies).values([
    { productId: kd, safetyStock: 20 },
    { productId: tg, reorderLevel: 30 },
  ]);

  // M2's rows: two suppliers, who sells what, and the batches that deliveries and alerts name.
  await insertSuppliers(t, [
    { id: S1, name: 'Lanka Sweets' },
    { id: S2, name: 'Ruhuna Foods' },
  ]);
  await insertProductSuppliers(t, [
    { productId: kd, supplierId: S1, price: 120, leadTimeDays: 5, moq: 10, isPreferred: true },
    { productId: kd, supplierId: S2, price: 110, leadTimeDays: 7, moq: null, isPreferred: false },
    { productId: al, supplierId: S2, price: 150, leadTimeDays: 3, moq: null, isPreferred: true },
  ]);
  await insertBatches(t, S1, [
    ...[1, 50, 51, 60, 61, 62, 63, 64, 65].map((n) => ({ id: uuid(n), productId: kd })),
    { id: uuid(70), productId: al },
  ]);

  // Sales history. The window is the 28 complete Colombo days before today: Feb 10 – Mar 9.
  const [shop] = await t.db
    .insert(shops)
    .values({ code: 'SH-REORDER', name: 'Reorder Test Shop' })
    .returning({ id: shops.id });
  const shopId = shop!.id;
  await sale(shopId, colombo('2027-02-01'), kd, 999); // first ever sale, before the window
  await sale(shopId, colombo('2027-02-10', '00:30'), kd, 120); // first minutes of the window
  await sale(shopId, colombo('2027-03-01'), kd, 80);
  await sale(shopId, colombo('2027-03-02'), kd, 500, true); // reversed — never happened
  await sale(shopId, colombo(TODAY, '05:00'), kd, 999); // today — still running, not counted
  await webOrder(colombo('2027-03-05'), kd, 80);
  await webOrder(colombo('2027-03-06'), kd, 1000, true); // cancelled — not demand
  // 120 + 80 + 80 = 280 units over 28 days = 10 a day.
});
afterAll(() => t.close());

beforeEach(async () => {
  clock.mockReturnValue(NOW);
  await t.db.execute(
    sql`truncate purchase_order_receipt, purchase_order_line, purchase_order, stock_alert cascade`,
  );
  batchStockSource.rows = [
    batch(1, kd, 120, 40, { available: 35 }), // 5 reserved for the website
    batch(2, kd, 100, 10, { location: 'LORRY' }),
    batch(3, kd, -2, 100), // expired — not eligible
    batch(4, kd, 100, 50, { location: 'QUARANTINE' }), // quarantined — not eligible
    batch(5, al, 120, 40),
  ];
});

const api = (path: string) => `/api${path}`;
const getAs = (path: string, token = owner) => t.http.get(api(path)).set(bearer(token));
const postAs = (path: string, body: object = {}, token = owner) =>
  t.http.post(api(path)).set(bearer(token)).send(body);
const patchAs = (path: string, body: object, token = owner) =>
  t.http.patch(api(path)).set(bearer(token)).send(body);

async function reorder(): Promise<ReorderListResponse> {
  const res = await getAs('/reorder');
  expect(res.status).toBe(200);
  return ReorderListResponseSchema.parse(res.body);
}

const lineFor = (r: ReorderListResponse, productId: string) =>
  r.groups.flatMap((g) => g.lines).find((l) => l.productId === productId);

async function createPo(
  lines: Array<{ productId: string; orderedQty: number; agreedUnitPrice?: number | null }> = [
    { productId: kd, orderedQty: 20, agreedUnitPrice: 120 },
  ],
  extra: { supplierId?: string; alertId?: string } = {},
): Promise<PurchaseOrderResponse> {
  const res = await postAs('/purchase-orders', { supplierId: S1, ...extra, lines });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return PurchaseOrderResponseSchema.parse(res.body);
}

async function confirmedPo(lines?: Parameters<typeof createPo>[0]): Promise<PurchaseOrderResponse> {
  const po = await createPo(lines);
  const res = await patchAs(`/purchase-orders/${po.id}/call-log`, {
    outcome: 'agreed',
    expectedDate: inDays(5),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return PurchaseOrderResponseSchema.parse(res.body);
}

async function insertReorderAlert(productId = kd): Promise<string> {
  const [a] = await t.db
    .insert(stockAlerts)
    .values({ type: 'reorder', dedupeKey: `REORDER:${productId}`, productId })
    .returning({ id: stockAlerts.id });
  return a!.id;
}

// =============================================================================================

describe('access', () => {
  it('needs a login', async () => {
    expect((await t.http.get('/api/reorder')).status).toBe(401);
    expect((await t.http.get('/api/purchase-orders')).status).toBe(401);
  });

  it('is for the owner only', async () => {
    expect((await getAs('/reorder', worker)).status).toBe(403);
    expect((await getAs('/purchase-orders', worker)).status).toBe(403);
    expect((await postAs('/purchase-orders', {}, worker)).status).toBe(403);
  });
});

describe('GET /api/reorder', () => {
  it('computes the worked example from real sales: 10/day × 5 days + 20 safety = 70', async () => {
    const r = await reorder();
    expect(r.today).toBe(TODAY);
    expect(r.windowDays).toBe(28);
    expect(r.daysOfHistory).toBe(28);

    const line = lineFor(r, kd)!;
    expect(line).toMatchObject({
      // 40 + 10 eligible (expired and quarantined batches left out), 5 reserved for the website
      eligibleOnHand: 50,
      commitments: 5,
      confirmedInbound: 0,
      inventoryPosition: 45,
      avgDailySales: 10,
      historyStatus: 'sufficient',
      leadTimeDays: 5,
      safetyStock: 20,
      reorderPoint: 70,
      reorderPointSource: 'computed',
      computedReorderPoint: 70,
      // 10/day × (5 + 14 cover days) + 20 = 210, less the 45 already held
      suggestedQty: 165,
      supplierId: S1,
      supplierName: 'Lanka Sweets',
    });
    expect(line.alternatives).toEqual([
      {
        supplierId: S2,
        name: 'Ruhuna Foods',
        price: 110,
        leadTimeDays: 7,
        qualityRating: null,
        moq: null,
      },
    ]);
  });

  it('groups by preferred supplier, named suppliers first and "no supplier" last', async () => {
    const r = await reorder();
    expect(r.groups.map((g) => g.supplierName)).toEqual(['Lanka Sweets', null]);
    expect(r.groups[0]!.lines.map((l) => l.productId)).toEqual([kd]);
    // TG has the owner's own level and no supplier: still listed, for the owner to pick one.
    expect(r.groups[1]!.lines).toHaveLength(1);
    expect(r.groups[1]!.lines[0]).toMatchObject({
      productId: tg,
      reorderPoint: 30,
      reorderPointSource: 'manual',
      computedReorderPoint: null,
      suggestedQty: 30, // up to the owner's own level, even with no sales
      supplierId: null,
    });
  });

  it('leaves out a product above its reorder point', async () => {
    const r = await reorder();
    expect(lineFor(r, al)).toBeUndefined();
    expect(r.unplanned.some((u) => u.productId === al)).toBe(false);
  });

  it('lists products it could not check instead of dropping them', async () => {
    const r = await reorder();
    expect(r.unplanned).toContainEqual({
      productId: kd500,
      productName: 'Kalu Dodol 500g',
      reason: 'no_preferred_supplier',
    });
    expect(r.unplanned.some((u) => u.productId === kd || u.productId === tg)).toBe(false);
  });

  it('with too little history, has no computed point but still honours a manual level', async () => {
    clock.mockReturnValue(colombo('2027-02-05')); // 4 days after the first sale
    const r = await reorder();
    expect(r.daysOfHistory).toBe(4);
    expect(lineFor(r, kd)).toBeUndefined();
    expect(r.unplanned).toContainEqual({
      productId: kd,
      productName: 'Kalu Dodol 250g',
      reason: 'insufficient_history',
    });
    expect(lineFor(r, tg)).toMatchObject({
      reorderPointSource: 'manual',
      historyStatus: 'insufficient',
    });
  });

  it('counts confirmed inbound so ordered stock does not raise a second reorder', async () => {
    const po = await confirmedPo([{ productId: kd, orderedQty: 20, agreedUnitPrice: 120 }]);
    await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ poLineId: po.lines[0]!.id, receivedQty: 5, batchId: uuid(50) }],
    });
    // A draft (call not logged) is not inbound.
    await createPo([{ productId: kd, orderedQty: 500, agreedUnitPrice: 120 }]);

    const line = lineFor(await reorder(), kd)!;
    expect(line.confirmedInbound).toBe(15);
    expect(line.inventoryPosition).toBe(60);
    expect(line.suggestedQty).toBe(150);

    // A big enough order lifts the product above its reorder point: no line at all.
    await confirmedPo([{ productId: kd, orderedQty: 100, agreedUnitPrice: 120 }]);
    expect(lineFor(await reorder(), kd)).toBeUndefined();
  });

  it('stops counting what a short-closed PO never delivered', async () => {
    const po = await confirmedPo([{ productId: kd, orderedQty: 100, agreedUnitPrice: 120 }]);
    await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ poLineId: po.lines[0]!.id, receivedQty: 10, batchId: uuid(51) }],
    });
    expect(lineFor(await reorder(), kd)).toBeUndefined();
    expect((await postAs(`/purchase-orders/${po.id}/close`)).status).toBe(200);
    expect(lineFor(await reorder(), kd)!.confirmedInbound).toBe(0);
  });
});

describe('POST /api/purchase-orders', () => {
  it('creates a draft with the next PO number for the Colombo year', async () => {
    const first = await createPo([{ productId: kd, orderedQty: 30 }]);
    expect(first).toMatchObject({
      poNumber: 'PO-2027-00001',
      supplierId: S1,
      supplierName: 'Lanka Sweets',
      status: 'draft',
      alertId: null,
      callLoggedAt: null,
      overdue: false,
    });
    expect(first.lines).toEqual([
      expect.objectContaining({
        productId: kd,
        productName: 'Kalu Dodol 250g',
        orderedQty: 30,
        receivedQty: 0,
        overReceivedQty: 0,
        agreedUnitPrice: null,
        status: 'open',
      }),
    ]);
    expect((await createPo()).poNumber).toBe('PO-2027-00002');
  });

  it('refuses an unknown supplier, an unknown or switched-off product, and duplicates', async () => {
    const unknownSupplier = await postAs('/purchase-orders', {
      supplierId: uuid(999),
      lines: [{ productId: kd, orderedQty: 1 }],
    });
    expect(unknownSupplier.status).toBe(422);

    const unknownProduct = await postAs('/purchase-orders', {
      supplierId: S1,
      lines: [{ productId: uuid(998), orderedQty: 1 }],
    });
    expect(unknownProduct.status).toBe(422);

    await t.db.update(products).set({ active: false }).where(eq(products.id, al));
    try {
      const off = await postAs('/purchase-orders', {
        supplierId: S1,
        lines: [{ productId: al, orderedQty: 1 }],
      });
      expect(off.status).toBe(422);
    } finally {
      await t.db.update(products).set({ active: true }).where(eq(products.id, al));
    }

    const dup = await postAs('/purchase-orders', {
      supplierId: S1,
      lines: [
        { productId: kd, orderedQty: 1 },
        { productId: kd, orderedQty: 2 },
      ],
    });
    expect(dup.status).toBe(400);
  });

  it('refuses a switched-off supplier, and keeps showing the POs it already has', async () => {
    const before = await createPo();
    await t.db.update(suppliers).set({ isActive: false }).where(eq(suppliers.id, S1));
    try {
      const res = await postAs('/purchase-orders', {
        supplierId: S1,
        lines: [{ productId: kd, orderedQty: 1 }],
      });
      expect(res.status).toBe(422);
      expect(res.body.message).toBe('Lanka Sweets is switched off. Choose another supplier.');

      const list = (await getAs('/purchase-orders')).body;
      expect(list.total).toBe(1); // nothing was created
      expect(list.items[0]).toMatchObject({ id: before.id, supplierName: 'Lanka Sweets' });
    } finally {
      await t.db.update(suppliers).set({ isActive: true }).where(eq(suppliers.id, S1));
    }
  });

  it('answers an open reorder alert for one of its products only', async () => {
    const alertId = await insertReorderAlert(kd);
    expect((await createPo(undefined, { alertId })).alertId).toBe(alertId);

    const other = await postAs('/purchase-orders', {
      supplierId: S1,
      alertId,
      lines: [{ productId: al, orderedQty: 1 }],
    });
    expect(other.status).toBe(422);

    const [expiry] = await t.db
      .insert(stockAlerts)
      .values({
        type: 'expiry',
        dedupeKey: `EXPIRY:${uuid(1)}:watch`,
        productId: kd,
        batchId: uuid(1),
        stage: 'watch',
      })
      .returning({ id: stockAlerts.id });
    const wrongType = await postAs('/purchase-orders', {
      supplierId: S1,
      alertId: expiry!.id,
      lines: [{ productId: kd, orderedQty: 1 }],
    });
    expect(wrongType.status).toBe(422);
  });
});

describe('PATCH /api/purchase-orders/:id/call-log', () => {
  it('agreed → confirmed, with the prices and quantities agreed on the call', async () => {
    const po = await createPo([{ productId: kd, orderedQty: 30 }]);
    const res = await patchAs(`/purchase-orders/${po.id}/call-log`, {
      outcome: 'partly_available',
      notes: 'Only 25 left this week',
      agreedTerms: '30 days credit',
      expectedDate: inDays(4),
      lines: [{ poLineId: po.lines[0]!.id, orderedQty: 25, agreedUnitPrice: 118.5 }],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = PurchaseOrderResponseSchema.parse(res.body);
    expect(body).toMatchObject({
      status: 'confirmed',
      callOutcome: 'partly_available',
      callNotes: 'Only 25 left this week',
      agreedTerms: '30 days credit',
      expectedDate: inDays(4),
    });
    expect(body.callLoggedAt?.toISOString()).toBe(NOW.toISOString());
    expect(body.lines[0]).toMatchObject({ orderedQty: 25, agreedUnitPrice: 118.5 });
  });

  it('refuses to confirm without a price for every item', async () => {
    const po = await createPo([{ productId: kd, orderedQty: 30 }]);
    const res = await patchAs(`/purchase-orders/${po.id}/call-log`, {
      outcome: 'agreed',
      expectedDate: inDays(4),
    });
    expect(res.status).toBe(422);
    expect((await getAs(`/purchase-orders/${po.id}`)).body.status).toBe('draft');
  });

  it('needs an expected date that is not in the past', async () => {
    const po = await createPo();
    const path = `/purchase-orders/${po.id}/call-log`;
    expect((await patchAs(path, { outcome: 'agreed' })).status).toBe(400);
    expect((await patchAs(path, { outcome: 'agreed', expectedDate: inDays(-1) })).status).toBe(422);
    expect((await patchAs(path, { outcome: 'agreed', expectedDate: TODAY })).status).toBe(200);
  });

  it('a call is logged once', async () => {
    const po = await confirmedPo();
    const again = await patchAs(`/purchase-orders/${po.id}/call-log`, {
      outcome: 'agreed',
      expectedDate: inDays(5),
    });
    expect(again.status).toBe(409);
  });

  it('agreed marks the reorder alert as answered by this PO', async () => {
    const alertId = await insertReorderAlert(kd);
    const po = await createPo(undefined, { alertId });
    await patchAs(`/purchase-orders/${po.id}/call-log`, {
      outcome: 'agreed',
      expectedDate: inDays(5),
    });
    const [alert] = await t.db.select().from(stockAlerts).where(eq(stockAlerts.id, alertId));
    expect(alert).toMatchObject({
      status: 'actioned',
      outcome: 'po_created',
      poId: po.id,
      actionedBy: ownerId,
    });
  });

  it('cannot supply cancels the PO and keeps the alert OPEN for another supplier', async () => {
    const alertId = await insertReorderAlert(kd);
    const po = await createPo(undefined, { alertId });
    const res = await patchAs(`/purchase-orders/${po.id}/call-log`, {
      outcome: 'cannot_supply',
      notes: 'Out of stock until April',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      status: 'cancelled',
      callOutcome: 'cannot_supply',
      cancelledReason: 'Supplier cannot supply',
      expectedDate: null,
    });
    expect(res.body.lines[0].status).toBe('cancelled');

    const [alert] = await t.db.select().from(stockAlerts).where(eq(stockAlerts.id, alertId));
    expect(alert).toMatchObject({ status: 'open', outcome: null, poId: null });

    // …so a PO to another supplier can answer the same alert.
    const retry = await createPo(undefined, { alertId, supplierId: S2 });
    expect(retry.supplierName).toBe('Ruhuna Foods');
  });

  it('a supplier switched off after the draft cannot confirm it, only be recorded as unable', async () => {
    const alertId = await insertReorderAlert(kd);
    const po = await createPo(undefined, { alertId });
    const path = `/purchase-orders/${po.id}/call-log`;
    const lines = [{ poLineId: po.lines[0]!.id, orderedQty: 10, agreedUnitPrice: 120 }];
    await t.db.update(suppliers).set({ isActive: false }).where(eq(suppliers.id, S1));
    try {
      for (const outcome of ['agreed', 'partly_available']) {
        const res = await patchAs(path, { outcome, expectedDate: inDays(4), lines });
        expect(res.status).toBe(422);
        expect(res.body.message).toBe(
          'Lanka Sweets is switched off. This order cannot be confirmed.',
        );
      }
      const untouched = (await getAs(`/purchase-orders/${po.id}`)).body;
      expect(untouched).toMatchObject({ status: 'draft', callLoggedAt: null });
      const [alert] = await t.db.select().from(stockAlerts).where(eq(stockAlerts.id, alertId));
      expect(alert).toMatchObject({ status: 'open', poId: null });

      const closed = await patchAs(path, { outcome: 'cannot_supply' });
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      expect(closed.body.status).toBe('cancelled');
    } finally {
      await t.db.update(suppliers).set({ isActive: true }).where(eq(suppliers.id, S1));
    }
  });
});

describe('POST /api/purchase-orders/:id/receipts', () => {
  it('cannot receive before the call is logged', async () => {
    const po = await createPo();
    const res = await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ poLineId: po.lines[0]!.id, receivedQty: 5, batchId: uuid(60) }],
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Log the call/);
  });

  it('a partial delivery, then the rest with an over-receipt flagged, and the lead time', async () => {
    const po = await confirmedPo([{ productId: kd, orderedQty: 20, agreedUnitPrice: 120 }]);
    const lineId = po.lines[0]!.id;

    clock.mockReturnValue(new Date(NOW.getTime() + 3 * DAY));
    const first = await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ poLineId: lineId, receivedQty: 15, batchId: uuid(61) }],
    });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const r1 = ReceiptResultSchema.parse(first.body);
    expect(r1.purchaseOrder.status).toBe('partially_received');
    expect(r1.purchaseOrder.lines[0]).toMatchObject({ receivedQty: 15, status: 'partial' });
    expect(r1.overReceipts).toEqual([]);
    expect(r1.actualLeadTimeDays).toBe(3);

    const second = await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ poLineId: lineId, receivedQty: 10, batchId: uuid(62) }],
    });
    const r2 = ReceiptResultSchema.parse(second.body);
    expect(r2.purchaseOrder.status).toBe('received');
    expect(r2.purchaseOrder.lines[0]).toMatchObject({
      receivedQty: 25,
      overReceivedQty: 5,
      status: 'received',
    });
    expect(r2.overReceipts).toEqual([{ poLineId: lineId, overReceivedQty: 5 }]);
  });

  it('refuses a batch M2 does not know, or one holding a different product', async () => {
    const po = await confirmedPo([{ productId: kd, orderedQty: 20, agreedUnitPrice: 120 }]);
    const deliver = (batchId: string) =>
      postAs(`/purchase-orders/${po.id}/receipts`, {
        lines: [{ poLineId: po.lines[0]!.id, receivedQty: 5, batchId }],
      });

    const unknown = await deliver(uuid(999));
    expect(unknown.status).toBe(422);
    expect(unknown.body.message).toMatch(/Unknown batch/);

    const aluwa = await deliver(uuid(70));
    expect(aluwa.status).toBe(422);
    expect(aluwa.body.message).toMatch(/different product/);

    expect((await getAs(`/purchase-orders/${po.id}`)).body.lines[0].receivedQty).toBe(0);
  });

  it('a retried delivery changes nothing; the same batch with another quantity is refused', async () => {
    const po = await confirmedPo([{ productId: kd, orderedQty: 20, agreedUnitPrice: 120 }]);
    const body = { lines: [{ poLineId: po.lines[0]!.id, receivedQty: 8, batchId: uuid(63) }] };
    expect((await postAs(`/purchase-orders/${po.id}/receipts`, body)).status).toBe(200);

    const replay = await postAs(`/purchase-orders/${po.id}/receipts`, body);
    expect(replay.status).toBe(200);
    expect(replay.body.purchaseOrder.lines[0].receivedQty).toBe(8);
    expect(replay.body.overReceipts).toEqual([]);

    const changed = await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ ...body.lines[0]!, receivedQty: 9 }],
    });
    expect(changed.status).toBe(409);
    expect((await getAs(`/purchase-orders/${po.id}`)).body.lines[0].receivedQty).toBe(8);
  });

  it('refuses a line from another purchase order', async () => {
    const po = await confirmedPo();
    const other = await confirmedPo();
    const res = await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ poLineId: other.lines[0]!.id, receivedQty: 1, batchId: uuid(64) }],
    });
    expect(res.status).toBe(422);
  });
});

describe('cancel and close', () => {
  it('cancels a draft with a reason; never twice', async () => {
    const po = await createPo();
    expect((await postAs(`/purchase-orders/${po.id}/cancel`, { reason: 'x' })).status).toBe(400);
    const res = await postAs(`/purchase-orders/${po.id}/cancel`, { reason: 'Ordered by mistake' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'cancelled', cancelledReason: 'Ordered by mistake' });
    expect(res.body.lines[0].status).toBe('cancelled');
    const again = await postAs(`/purchase-orders/${po.id}/cancel`, { reason: 'Again please' });
    expect(again.status).toBe(409);
  });

  it('once goods have arrived it can be closed but not cancelled', async () => {
    const po = await confirmedPo([{ productId: kd, orderedQty: 20, agreedUnitPrice: 120 }]);
    await postAs(`/purchase-orders/${po.id}/receipts`, {
      lines: [{ poLineId: po.lines[0]!.id, receivedQty: 20, batchId: uuid(65) }],
    });
    expect(
      (await postAs(`/purchase-orders/${po.id}/cancel`, { reason: 'Too late now' })).status,
    ).toBe(409);
    const closed = await postAs(`/purchase-orders/${po.id}/close`);
    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe('closed');
    expect((await postAs(`/purchase-orders/${po.id}/close`)).status).toBe(409);
  });

  it('a draft cannot be closed', async () => {
    const po = await createPo();
    expect((await postAs(`/purchase-orders/${po.id}/close`)).status).toBe(409);
  });
});

describe('GET /api/purchase-orders', () => {
  it('lists newest first, filters by status and supplier, and pages', async () => {
    const a = await createPo();
    clock.mockReturnValue(new Date(NOW.getTime() + 60_000));
    const b = await confirmedPo();
    clock.mockReturnValue(new Date(NOW.getTime() + 120_000));
    const c = await createPo([{ productId: al, orderedQty: 5 }], { supplierId: S2 });

    const all = PurchaseOrderListResponseSchema.parse((await getAs('/purchase-orders')).body);
    expect(all.total).toBe(3);
    expect(all.items.map((p) => p.id)).toEqual([c.id, b.id, a.id]);

    const drafts = (await getAs('/purchase-orders?status=draft')).body;
    expect(drafts.items.map((p: PurchaseOrderResponse) => p.id)).toEqual([c.id, a.id]);

    const s2 = (await getAs(`/purchase-orders?supplierId=${S2}`)).body;
    expect(s2.items.map((p: PurchaseOrderResponse) => p.id)).toEqual([c.id]);

    const page2 = (await getAs('/purchase-orders?pageSize=2&page=2')).body;
    expect(page2).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(page2.items.map((p: PurchaseOrderResponse) => p.id)).toEqual([a.id]);

    expect((await getAs('/purchase-orders?status=nope')).status).toBe(400);
  });

  it('flags a confirmed PO past its expected date as overdue', async () => {
    const po = await confirmedPo(); // expected in 5 days
    expect((await getAs(`/purchase-orders/${po.id}`)).body.overdue).toBe(false);
    clock.mockReturnValue(new Date(NOW.getTime() + 6 * DAY));
    expect((await getAs(`/purchase-orders/${po.id}`)).body.overdue).toBe(true);
  });

  it('404 for an unknown PO, 400 for a malformed id', async () => {
    expect((await getAs(`/purchase-orders/${uuid(777)}`)).status).toBe(404);
    expect((await getAs('/purchase-orders/not-a-uuid')).status).toBe(400);
  });
});
