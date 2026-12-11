import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  batches,
  productStockPolicies,
  products,
  purchaseOrderLines,
  purchaseOrderReceipts,
  purchaseOrders,
  stockAlerts,
  suppliers,
  users,
} from '../src';

// A real PostgreSQL engine running in-process, using the real migration files.
const client = new PGlite();
const db = drizzle(client);

let ownerId: string;
let productId: string;
let otherProductId: string;
let poCounter = 0;
let supplierId: string;
let batchIds: string[] = [];

/** A batch no other test has used (orders, receipts and alerts must name a real one). */
function nextBatch(): string {
  const id = batchIds.pop();
  if (!id) throw new Error('Add more test batches');
  return id;
}

/**
 * Expects the statement to fail on the named constraint (or unique index), so a test cannot pass
 * just because some other rule happened to reject the row.
 */
async function expectViolation(query: PromiseLike<unknown>, constraint: string): Promise<void> {
  let error: unknown;
  try {
    await query;
  } catch (err) {
    error = err;
  }
  expect(error, `expected "${constraint}" to reject the statement`).toBeDefined();
  const e = error as { message?: string; cause?: { message?: string; constraint?: string } };
  const text = [e.message, e.cause?.message, e.cause?.constraint].filter(Boolean).join(' ');
  expect(text).toContain(constraint);
}

function nextPoNumber(): string {
  poCounter += 1;
  return `PO-2026-${String(poCounter).padStart(5, '0')}`;
}

function draftPo(overrides: Partial<typeof purchaseOrders.$inferInsert> = {}) {
  return {
    poNumber: nextPoNumber(),
    supplierId,
    createdBy: ownerId,
    ...overrides,
  };
}

/** A PO that has been through the phone call and is awaiting delivery. */
function confirmedPo(overrides: Partial<typeof purchaseOrders.$inferInsert> = {}) {
  return draftPo({
    status: 'confirmed',
    callLoggedAt: new Date('2026-12-01T09:00:00+05:30'),
    callOutcome: 'agreed',
    expectedDate: '2026-12-06',
    ...overrides,
  });
}

async function insertPo(values = confirmedPo()): Promise<string> {
  const [row] = await db.insert(purchaseOrders).values(values).returning({ id: purchaseOrders.id });
  return row!.id;
}

async function insertLine(
  poId: string,
  overrides: Partial<typeof purchaseOrderLines.$inferInsert> = {},
): Promise<string> {
  const [row] = await db
    .insert(purchaseOrderLines)
    .values({ poId, productId, orderedQty: 100, ...overrides })
    .returning({ id: purchaseOrderLines.id });
  return row!.id;
}

function expiryAlert(overrides: Partial<typeof stockAlerts.$inferInsert> = {}) {
  const batchId = overrides.batchId ?? nextBatch();
  const stage = overrides.stage ?? 'watch';
  return {
    type: 'expiry' as const,
    dedupeKey: `EXPIRY:${batchId}:${stage}`,
    productId,
    batchId,
    stage,
    ...overrides,
  };
}

function reorderAlert(overrides: Partial<typeof stockAlerts.$inferInsert> = {}) {
  return {
    type: 'reorder' as const,
    dedupeKey: `REORDER:${randomUUID()}`,
    productId,
    ...overrides,
  };
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../../database/migrations') });
  const [owner] = await db
    .insert(users)
    .values({ name: 'Owner', username: 'owner', passwordHash: 'x', role: 'owner' })
    .returning({ id: users.id });
  ownerId = owner!.id;
  const rows = await db
    .insert(products)
    .values([
      { sku: 'KD-250', name: 'Kalu Dodol 250g', unitType: 'piece', wholesalePrice: '150.00' },
      { sku: 'AL-12', name: 'Aluwa Pack 12', unitType: 'piece', wholesalePrice: '200.00' },
    ])
    .returning({ id: products.id });
  productId = rows[0]!.id;
  otherProductId = rows[1]!.id;
  const [supplier] = await db
    .insert(suppliers)
    .values({ code: 'SUP-TEST', name: 'Lanka Sweets', deliveryMethod: 'doorstep' })
    .returning({ id: suppliers.id });
  supplierId = supplier!.id;
  const made = await db
    .insert(batches)
    .values(
      Array.from({ length: 60 }, (_, i) => ({
        batchCode: `T-${i + 1}`,
        productId,
        supplierId,
        qtyReceived: 100,
        purchasePrice: '100.00',
        productionDate: '2026-11-01',
        expiryDate: '2027-11-01',
      })),
    )
    .returning({ id: batches.id });
  batchIds = made.map((b) => b.id);
});

describe('product_stock_policy', () => {
  it('stores a reorder level, safety stock and a partial expiry override', async () => {
    await db.insert(productStockPolicies).values({
      productId,
      reorderLevel: 70,
      safetyStock: 20,
      greenMinDays: 20,
      yellowMinDays: 10,
    });
    const [row] = await db
      .select()
      .from(productStockPolicies)
      .where(eq(productStockPolicies.productId, productId));
    expect(row).toMatchObject({ reorderLevel: 70, safetyStock: 20, orangeMinDays: null });
  });

  it('allows one row per product only', async () => {
    await expectViolation(
      db.insert(productStockPolicies).values({ productId }),
      'product_stock_policy_pkey',
    );
  });

  it('refuses a policy for a product that does not exist', async () => {
    await expectViolation(
      db.insert(productStockPolicies).values({ productId: randomUUID() }),
      'product_stock_policy_product_id_product_id_fk',
    );
  });

  it('refuses negative quantities', async () => {
    await expectViolation(
      db.insert(productStockPolicies).values({ productId: otherProductId, safetyStock: -1 }),
      'product_stock_policy_safety_stock_non_negative',
    );
    await expectViolation(
      db.insert(productStockPolicies).values({ productId: otherProductId, reorderLevel: -5 }),
      'product_stock_policy_reorder_level_non_negative',
    );
  });

  it('refuses thresholds that are out of order or below one day', async () => {
    await expectViolation(
      db
        .insert(productStockPolicies)
        .values({ productId: otherProductId, greenMinDays: 10, yellowMinDays: 20 }),
      'product_stock_policy_days_in_order',
    );
    await expectViolation(
      db
        .insert(productStockPolicies)
        .values({ productId: otherProductId, greenMinDays: 30, orangeMinDays: 30 }),
      'product_stock_policy_days_in_order',
    );
    await expectViolation(
      db.insert(productStockPolicies).values({ productId: otherProductId, orangeMinDays: 0 }),
      'product_stock_policy_days_positive',
    );
  });
});

describe("links to M2's supplier and batch tables", () => {
  it('refuses a supplier or batch that does not exist', async () => {
    await expectViolation(
      db.insert(purchaseOrders).values(draftPo({ supplierId: randomUUID() })),
      'purchase_order_supplier_id_supplier_id_fk',
    );
    await expectViolation(
      db.insert(stockAlerts).values(reorderAlert({ supplierId: randomUUID() })),
      'stock_alert_supplier_id_supplier_id_fk',
    );
    await expectViolation(
      db.insert(stockAlerts).values(expiryAlert({ batchId: randomUUID() })),
      'stock_alert_batch_id_batch_id_fk',
    );
    const lineId = await insertLine(await insertPo());
    await expectViolation(
      db
        .insert(purchaseOrderReceipts)
        .values({ poLineId: lineId, batchId: randomUUID(), qty: 1, recordedBy: ownerId }),
      'purchase_order_receipt_batch_id_batch_id_fk',
    );
  });
});

describe('purchase_order', () => {
  it('starts as a draft', async () => {
    const id = await insertPo(draftPo());
    const [row] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
    expect(row?.status).toBe('draft');
  });

  it('refuses a malformed or duplicate PO number', async () => {
    await expectViolation(
      db.insert(purchaseOrders).values(draftPo({ poNumber: 'PO-26-1' })),
      'purchase_order_number_format',
    );
    const values = draftPo();
    await db.insert(purchaseOrders).values(values);
    await expectViolation(
      db.insert(purchaseOrders).values({ ...values }),
      'purchase_order_po_number_unique',
    );
  });

  it('cannot be confirmed without a logged phone call', async () => {
    await expectViolation(
      db.insert(purchaseOrders).values(draftPo({ status: 'confirmed' })),
      'purchase_order_confirmed_needs_call',
    );
    await expectViolation(
      db.insert(purchaseOrders).values(draftPo({ status: 'received' })),
      'purchase_order_confirmed_needs_call',
    );
  });

  it('accepts a confirmed PO with an agreed call and an expected date', async () => {
    await expect(insertPo(confirmedPo())).resolves.toBeTypeOf('string');
    await expect(insertPo(confirmedPo({ callOutcome: 'partly_available' }))).resolves.toBeTypeOf(
      'string',
    );
  });

  it('logs the call as a whole: time and outcome together', async () => {
    await expectViolation(
      db
        .insert(purchaseOrders)
        .values(draftPo({ callOutcome: 'agreed', expectedDate: '2026-12-06' })),
      'purchase_order_call_logged_together',
    );
    await expectViolation(
      db.insert(purchaseOrders).values(draftPo({ callLoggedAt: new Date() })),
      'purchase_order_call_logged_together',
    );
  });

  it('needs an expected delivery date when the supplier agreed', async () => {
    await expectViolation(
      db.insert(purchaseOrders).values(confirmedPo({ expectedDate: null })),
      'purchase_order_agreed_needs_expected_date',
    );
  });

  it('a supplier that cannot supply leaves the PO cancelled, with a reason', async () => {
    await expectViolation(
      db
        .insert(purchaseOrders)
        .values(draftPo({ callLoggedAt: new Date(), callOutcome: 'cannot_supply' })),
      'purchase_order_cannot_supply_is_cancelled',
    );
    await expect(
      insertPo(
        draftPo({
          status: 'cancelled',
          callLoggedAt: new Date(),
          callOutcome: 'cannot_supply',
          cancelledReason: 'Supplier cannot supply',
        }),
      ),
    ).resolves.toBeTypeOf('string');
  });

  it('cannot be cancelled without a reason', async () => {
    await expectViolation(
      db.insert(purchaseOrders).values(draftPo({ status: 'cancelled' })),
      'purchase_order_cancel_needs_reason',
    );
  });

  it('cannot be deleted once it has lines', async () => {
    const poId = await insertPo();
    await insertLine(poId);
    await expectViolation(
      db.delete(purchaseOrders).where(eq(purchaseOrders.id, poId)),
      'purchase_order_line_po_id_purchase_order_id_fk',
    );
  });
});

describe('purchase_order_line', () => {
  it('starts open with nothing received', async () => {
    const lineId = await insertLine(await insertPo());
    const [row] = await db
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.id, lineId));
    expect(row).toMatchObject({ receivedQty: 0, status: 'open', agreedUnitPrice: null });
  });

  it('keeps money exact as NUMERIC(12,2)', async () => {
    const lineId = await insertLine(await insertPo(), { agreedUnitPrice: '118.75' });
    const [row] = await db
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.id, lineId));
    expect(row?.agreedUnitPrice).toBe('118.75');
  });

  it('refuses a zero, negative or duplicate product line', async () => {
    const poId = await insertPo();
    await expectViolation(
      db.insert(purchaseOrderLines).values({ poId, productId, orderedQty: 0 }),
      'purchase_order_line_ordered_positive',
    );
    await expectViolation(
      db
        .insert(purchaseOrderLines)
        .values({ poId, productId, orderedQty: 5, agreedUnitPrice: '-1.00' }),
      'purchase_order_line_price_non_negative',
    );
    await insertLine(poId);
    await expectViolation(
      db.insert(purchaseOrderLines).values({ poId, productId, orderedQty: 5 }),
      'purchase_order_line_po_product_unique',
    );
  });

  it('keeps the status in step with the quantities', async () => {
    const poId = await insertPo();
    await expectViolation(
      db.insert(purchaseOrderLines).values({ poId, productId, orderedQty: 10, status: 'partial' }),
      'purchase_order_line_status_matches_qty',
    );
    await expectViolation(
      db
        .insert(purchaseOrderLines)
        .values({ poId, productId, orderedQty: 10, receivedQty: 4, status: 'received' }),
      'purchase_order_line_status_matches_qty',
    );
    await expectViolation(
      db
        .insert(purchaseOrderLines)
        .values({ poId, productId, orderedQty: 10, receivedQty: 4, status: 'open' }),
      'purchase_order_line_status_matches_qty',
    );
    await expect(
      insertLine(poId, { orderedQty: 10, receivedQty: 4, status: 'partial' }),
    ).resolves.toBeTypeOf('string');
    await expect(
      insertLine(poId, {
        productId: otherProductId,
        orderedQty: 10,
        receivedQty: 12,
        status: 'received',
      }),
    ).resolves.toBeTypeOf('string');
  });
});

describe('purchase_order_receipt', () => {
  it('records one batch against one line once — a retried receipt inserts nothing new', async () => {
    const poLineId = await insertLine(await insertPo());
    const batchId = nextBatch();
    await db
      .insert(purchaseOrderReceipts)
      .values({ poLineId, batchId, qty: 40, recordedBy: ownerId });
    await expectViolation(
      db.insert(purchaseOrderReceipts).values({ poLineId, batchId, qty: 40, recordedBy: ownerId }),
      'purchase_order_receipt_line_batch_unique',
    );
    const inserted = await db
      .insert(purchaseOrderReceipts)
      .values({ poLineId, batchId, qty: 40, recordedBy: ownerId })
      .onConflictDoNothing()
      .returning();
    expect(inserted).toEqual([]);
  });

  it('refuses a zero quantity and an over-receipt larger than the delivery', async () => {
    const poLineId = await insertLine(await insertPo());
    await expectViolation(
      db
        .insert(purchaseOrderReceipts)
        .values({ poLineId, batchId: nextBatch(), qty: 0, recordedBy: ownerId }),
      'purchase_order_receipt_qty_positive',
    );
    await expectViolation(
      db.insert(purchaseOrderReceipts).values({
        poLineId,
        batchId: nextBatch(),
        qty: 5,
        overReceivedQty: 6,
        recordedBy: ownerId,
      }),
      'purchase_order_receipt_over_in_range',
    );
  });

  it('stores the over-received part of a delivery', async () => {
    const poLineId = await insertLine(await insertPo());
    const [row] = await db
      .insert(purchaseOrderReceipts)
      .values({
        poLineId,
        batchId: nextBatch(),
        qty: 110,
        overReceivedQty: 10,
        recordedBy: ownerId,
      })
      .returning();
    expect(row?.overReceivedQty).toBe(10);
  });
});

describe('stock_alert', () => {
  it('raises an open alert with an empty snapshot by default', async () => {
    const [row] = await db.insert(stockAlerts).values(expiryAlert()).returning();
    expect(row).toMatchObject({ status: 'open', details: {}, outcome: null });
  });

  it('allows only one open alert per dedupe key', async () => {
    const alert = reorderAlert();
    await db.insert(stockAlerts).values(alert);
    await expectViolation(db.insert(stockAlerts).values(alert), 'stock_alert_active_dedupe_unique');
  });

  it('an actioned alert still blocks a duplicate, so a handled alert is not raised again', async () => {
    const alert = expiryAlert({
      status: 'actioned',
      outcome: 'marked_sell_first',
      actionedAt: new Date(),
      actionedBy: ownerId,
    });
    await db.insert(stockAlerts).values(alert);
    await expectViolation(
      db
        .insert(stockAlerts)
        .values({ ...alert, status: 'open', outcome: null, actionedAt: null, actionedBy: null }),
      'stock_alert_active_dedupe_unique',
    );
  });

  it('a resolved alert frees its key, so the same cause can be raised again later', async () => {
    const alert = reorderAlert();
    await db.insert(stockAlerts).values({
      ...alert,
      status: 'resolved',
      resolution: 'auto_resolved',
      closedAt: new Date(),
    });
    await expect(db.insert(stockAlerts).values(alert)).resolves.toBeDefined();
  });

  it('a superseded alert points at the alert that replaced it', async () => {
    const batchId = nextBatch();
    const [newer] = await db
      .insert(stockAlerts)
      .values(expiryAlert({ batchId, stage: 'act_now' }))
      .returning({ id: stockAlerts.id });
    await expectViolation(
      db
        .insert(stockAlerts)
        .values(
          expiryAlert({ batchId, stage: 'watch', status: 'superseded', closedAt: new Date() }),
        ),
      'stock_alert_status_matches_fields',
    );
    await expect(
      db.insert(stockAlerts).values(
        expiryAlert({
          batchId,
          stage: 'watch',
          status: 'superseded',
          supersededBy: newer!.id,
          closedAt: new Date(),
        }),
      ),
    ).resolves.toBeDefined();
  });

  it('an expiry alert needs a batch and a non-safe stage; a reorder alert has neither', async () => {
    await expectViolation(
      db.insert(stockAlerts).values(expiryAlert({ stage: 'safe' })),
      'stock_alert_shape_matches_type',
    );
    await expectViolation(
      db.insert(stockAlerts).values({ ...expiryAlert(), batchId: null }),
      'stock_alert_shape_matches_type',
    );
    await expectViolation(
      db.insert(stockAlerts).values(reorderAlert({ batchId: nextBatch() })),
      'stock_alert_shape_matches_type',
    );
  });

  it('only accepts the outcomes offered for the stage (C8 buttons)', async () => {
    const actioned = { status: 'actioned' as const, actionedAt: new Date(), actionedBy: ownerId };
    await expectViolation(
      db
        .insert(stockAlerts)
        .values(expiryAlert({ ...actioned, stage: 'watch', outcome: 'write_off' })),
      'stock_alert_outcome_allowed',
    );
    await expectViolation(
      db
        .insert(stockAlerts)
        .values(expiryAlert({ ...actioned, stage: 'blocked', outcome: 'marked_sell_first' })),
      'stock_alert_outcome_allowed',
    );
    await expect(
      db
        .insert(stockAlerts)
        .values(expiryAlert({ ...actioned, stage: 'act_now', outcome: 'claim_started' })),
    ).resolves.toBeDefined();
  });

  it('a reorder alert (no stage) cannot take an expiry outcome, and vice versa', async () => {
    const actioned = { status: 'actioned' as const, actionedAt: new Date(), actionedBy: ownerId };
    await expectViolation(
      db.insert(stockAlerts).values(reorderAlert({ ...actioned, outcome: 'marked_sell_first' })),
      'stock_alert_outcome_allowed',
    );
    await expectViolation(
      db.insert(stockAlerts).values(
        expiryAlert({
          ...actioned,
          stage: 'blocked',
          outcome: 'po_created',
          poId: await insertPo(),
        }),
      ),
      'stock_alert_outcome_allowed',
    );
  });

  it('logs an outcome as a whole: what, when and by whom', async () => {
    await expectViolation(
      db
        .insert(stockAlerts)
        .values(expiryAlert({ status: 'actioned', outcome: 'marked_sell_first' })),
      'stock_alert_outcome_logged_together',
    );
  });

  it('an open alert carries no outcome; there is no silent dismiss', async () => {
    await expectViolation(
      db.insert(stockAlerts).values(
        expiryAlert({
          outcome: 'marked_sell_first',
          actionedAt: new Date(),
          actionedBy: ownerId,
        }),
      ),
      'stock_alert_status_matches_fields',
    );
  });

  it('only resolves automatically', async () => {
    await expectViolation(
      db.insert(stockAlerts).values(reorderAlert({ status: 'resolved', closedAt: new Date() })),
      'stock_alert_status_matches_fields',
    );
    await expectViolation(
      db.insert(stockAlerts).values(reorderAlert({ resolution: 'auto_resolved' })),
      'stock_alert_resolution_only_when_resolved',
    );
  });

  it('po_created must link the purchase order, and the PO can point back at its alert', async () => {
    const actioned = { status: 'actioned' as const, actionedAt: new Date(), actionedBy: ownerId };
    await expectViolation(
      db.insert(stockAlerts).values(reorderAlert({ ...actioned, outcome: 'po_created' })),
      'stock_alert_po_created_links_po',
    );

    const [alert] = await db
      .insert(stockAlerts)
      .values(reorderAlert())
      .returning({ id: stockAlerts.id });
    const poId = await insertPo(draftPo({ alertId: alert!.id }));
    await db
      .update(stockAlerts)
      .set({ ...actioned, outcome: 'po_created', poId })
      .where(eq(stockAlerts.id, alert!.id));
    const [row] = await db.select().from(stockAlerts).where(eq(stockAlerts.id, alert!.id));
    expect(row).toMatchObject({ status: 'actioned', outcome: 'po_created', poId });
  });
});
