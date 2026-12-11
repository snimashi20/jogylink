import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  ExpiryStageSchema,
  PO_CALL_OUTCOMES,
  PO_LINE_STATUSES,
  PO_STATUSES,
  STOCK_ALERT_OUTCOMES,
  STOCK_ALERT_STATUSES,
  STOCK_ALERT_TYPES,
  type ExpiryStage,
} from '@jogylink/shared';
import { batches } from './batch';
import { products } from './product';
import { suppliers } from './supplier';
import { users } from './user';

/*
 * M3 — purchase orders and stock alerts.
 *
 * They live in one file because each points at the other: a PO records the alert it answers, and
 * an alert records the PO raised for it. Keeping them together avoids a circular import.
 *
 * The enum values come from the shared contract, so the database and the API cannot disagree.
 *
 * Nothing here is ever deleted. Purchase orders are cancelled or closed; receipts are appended;
 * alerts end as resolved or superseded. Foreign keys therefore never cascade.
 *
 * `supplier_id` and `batch_id` point at M2's `supplier` and `batch` tables.
 */

export const poStatusEnum = pgEnum('po_status', PO_STATUSES);
export const poLineStatusEnum = pgEnum('po_line_status', PO_LINE_STATUSES);
export const poCallOutcomeEnum = pgEnum('po_call_outcome', PO_CALL_OUTCOMES);
export const stockAlertTypeEnum = pgEnum('stock_alert_type', STOCK_ALERT_TYPES);
export const stockAlertStatusEnum = pgEnum('stock_alert_status', STOCK_ALERT_STATUSES);
export const stockAlertOutcomeEnum = pgEnum('stock_alert_outcome', STOCK_ALERT_OUTCOMES);
export const expiryStageEnum = pgEnum(
  'expiry_stage',
  ExpiryStageSchema.options as [ExpiryStage, ...ExpiryStage[]],
);

/** M3 — `purchase_order`: one order to one supplier, confirmed only after the owner's phone call. */
export const purchaseOrders = pgTable(
  'purchase_order',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** e.g. PO-2026-00042 */
    poNumber: text('po_number').notNull().unique(),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    status: poStatusEnum('status').notNull().default('draft'),
    /** The reorder alert this PO answers, when it was created from one. */
    alertId: uuid('alert_id').references((): AnyPgColumn => stockAlerts.id),
    callLoggedAt: timestamp('call_logged_at', { withTimezone: true }),
    callOutcome: poCallOutcomeEnum('call_outcome'),
    callNotes: text('call_notes'),
    agreedTerms: text('agreed_terms'),
    expectedDate: date('expected_date', { mode: 'string' }),
    cancelledReason: text('cancelled_reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('purchase_order_number_format', sql`${t.poNumber} ~ '^PO-[0-9]{4}-[0-9]{5}$'`),
    // A call is logged as a whole: when it happened and how it went.
    check(
      'purchase_order_call_logged_together',
      sql`(${t.callLoggedAt} is null) = (${t.callOutcome} is null)`,
    ),
    // The phone call is mandatory: no PO goes past draft on an agreement that was never logged.
    // (Wrapped in coalesce: a CHECK that evaluates to NULL passes, and a missing call is NULL.)
    check(
      'purchase_order_confirmed_needs_call',
      sql`coalesce(${t.status} not in ('confirmed', 'partially_received', 'received', 'closed')
          or ${t.callOutcome} in ('agreed', 'partly_available'), false)`,
    ),
    check(
      'purchase_order_agreed_needs_expected_date',
      sql`${t.callOutcome} is null or ${t.callOutcome} = 'cannot_supply' or ${t.expectedDate} is not null`,
    ),
    // A supplier that cannot supply leaves nothing to deliver.
    check(
      'purchase_order_cannot_supply_is_cancelled',
      sql`${t.callOutcome} is distinct from 'cannot_supply' or ${t.status} = 'cancelled'`,
    ),
    check(
      'purchase_order_cancel_needs_reason',
      sql`${t.status} <> 'cancelled' or ${t.cancelledReason} is not null`,
    ),
    index('purchase_order_status_idx').on(t.status),
    index('purchase_order_supplier_idx').on(t.supplierId),
  ],
);

/** M3 — `purchase_order_line`: one product on a PO. */
export const purchaseOrderLines = pgTable(
  'purchase_order_line',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    poId: uuid('po_id')
      .notNull()
      .references(() => purchaseOrders.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    orderedQty: integer('ordered_qty').notNull(),
    /** Running total of the receipts below, kept in the same transaction as each receipt. */
    receivedQty: integer('received_qty').notNull().default(0),
    /** Confirmed on the phone call. Null while the PO is a draft without a known price. */
    agreedUnitPrice: numeric('agreed_unit_price', { precision: 12, scale: 2 }),
    status: poLineStatusEnum('status').notNull().default('open'),
  },
  (t) => [
    check('purchase_order_line_ordered_positive', sql`${t.orderedQty} > 0`),
    check('purchase_order_line_received_non_negative', sql`${t.receivedQty} >= 0`),
    check(
      'purchase_order_line_price_non_negative',
      sql`${t.agreedUnitPrice} is null or ${t.agreedUnitPrice} >= 0`,
    ),
    // The status always matches the quantities (see poLineStatus in @jogylink/shared).
    check(
      'purchase_order_line_status_matches_qty',
      sql`(${t.status} = 'open' and ${t.receivedQty} = 0)
          or (${t.status} = 'partial' and ${t.receivedQty} > 0 and ${t.receivedQty} < ${t.orderedQty})
          or (${t.status} = 'received' and ${t.receivedQty} >= ${t.orderedQty})
          or (${t.status} = 'cancelled' and ${t.receivedQty} = 0)`,
    ),
    uniqueIndex('purchase_order_line_po_product_unique').on(t.poId, t.productId),
    index('purchase_order_line_product_idx').on(t.productId),
  ],
);

/**
 * M3 — `purchase_order_receipt`: one delivery of one batch against one PO line, as reported by
 * M2's A3 Goods Received screen. Append-only — the history of what arrived is never rewritten.
 * Unique per (line, batch), so a retried request from A3 inserts nothing the second time.
 */
export const purchaseOrderReceipts = pgTable(
  'purchase_order_receipt',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    poLineId: uuid('po_line_id')
      .notNull()
      .references(() => purchaseOrderLines.id),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id),
    qty: integer('qty').notNull(),
    /** The part of this delivery beyond the ordered quantity, kept so it is never silently lost. */
    overReceivedQty: integer('over_received_qty').notNull().default(0),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    recordedBy: uuid('recorded_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    check('purchase_order_receipt_qty_positive', sql`${t.qty} > 0`),
    check(
      'purchase_order_receipt_over_in_range',
      sql`${t.overReceivedQty} >= 0 and ${t.overReceivedQty} <= ${t.qty}`,
    ),
    uniqueIndex('purchase_order_receipt_line_batch_unique').on(t.poLineId, t.batchId),
  ],
);

/**
 * M3 — `stock_alert`: a reorder alert (one per product) or an expiry alert (one per batch and
 * stage). It stays until the owner logs an outcome; it ends only as `resolved` (its cause went
 * away) or `superseded` (the batch moved to a worse stage). See stock-alert.ts in @jogylink/shared.
 */
export const stockAlerts = pgTable(
  'stock_alert',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: stockAlertTypeEnum('type').notNull(),
    /** REORDER:{productId} or EXPIRY:{batchId}:{stage}. */
    dedupeKey: text('dedupe_key').notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    batchId: uuid('batch_id').references(() => batches.id),
    supplierId: uuid('supplier_id').references(() => suppliers.id),
    stage: expiryStageEnum('stage'),
    /** Snapshot when raised: quantity, days remaining, reorder point, position… */
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    status: stockAlertStatusEnum('status').notNull().default('open'),
    outcome: stockAlertOutcomeEnum('outcome'),
    outcomeNote: text('outcome_note'),
    /** Only ever 'auto_resolved': an alert resolves when its cause disappears, not by hand. */
    resolution: text('resolution'),
    supersededBy: uuid('superseded_by').references((): AnyPgColumn => stockAlerts.id),
    poId: uuid('po_id').references((): AnyPgColumn => purchaseOrders.id),
    raisedAt: timestamp('raised_at', { withTimezone: true }).notNull().defaultNow(),
    actionedAt: timestamp('actioned_at', { withTimezone: true }),
    actionedBy: uuid('actioned_by').references(() => users.id),
    /** When it was resolved or superseded. */
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    // No duplicates: one ACTIVE alert per key. Actioned stays active so it is not raised again.
    uniqueIndex('stock_alert_active_dedupe_unique')
      .on(t.dedupeKey)
      .where(sql`${t.status} in ('open', 'actioned')`),
    // An expiry alert is about a batch in a non-safe stage; a reorder alert is about a product.
    check(
      'stock_alert_shape_matches_type',
      sql`(${t.type} = 'expiry' and ${t.batchId} is not null and ${t.stage} is not null and ${t.stage} <> 'safe')
          or (${t.type} = 'reorder' and ${t.batchId} is null and ${t.stage} is null)`,
    ),
    // An outcome is logged as a whole: what, when and by whom.
    check(
      'stock_alert_outcome_logged_together',
      sql`(${t.outcome} is null) = (${t.actionedAt} is null)
          and (${t.outcome} is null) = (${t.actionedBy} is null)`,
    ),
    // Checks below that compare nullable columns are wrapped in coalesce(…, false): a CHECK whose
    // expression is NULL PASSES, which would let exactly the missing-value cases through.
    check(
      'stock_alert_status_matches_fields',
      sql`coalesce((${t.status} = 'open' and ${t.outcome} is null and ${t.closedAt} is null)
          or (${t.status} = 'actioned' and ${t.outcome} is not null and ${t.closedAt} is null)
          or (${t.status} = 'resolved' and ${t.resolution} = 'auto_resolved' and ${t.closedAt} is not null)
          or (${t.status} = 'superseded' and ${t.supersededBy} is not null and ${t.closedAt} is not null), false)`,
    ),
    check(
      'stock_alert_resolution_only_when_resolved',
      sql`${t.resolution} is null or ${t.status} = 'resolved'`,
    ),
    // The owner can only pick an outcome offered for the alert's stage (the C8 action buttons).
    check(
      'stock_alert_outcome_allowed',
      sql`coalesce(${t.outcome} is null
          or (${t.type} = 'reorder' and ${t.outcome} = 'po_created')
          or (${t.type} = 'expiry' and ${t.stage} = 'watch' and ${t.outcome} = 'marked_sell_first')
          or (${t.type} = 'expiry' and ${t.stage} = 'act_now' and ${t.outcome} in ('discount_decided', 'claim_started'))
          or (${t.type} = 'expiry' and ${t.stage} = 'blocked' and ${t.outcome} in ('quarantined', 'claim_started', 'write_off')), false)`,
    ),
    check(
      'stock_alert_po_created_links_po',
      sql`${t.outcome} is distinct from 'po_created' or ${t.poId} is not null`,
    ),
    index('stock_alert_status_type_idx').on(t.status, t.type),
    index('stock_alert_product_idx').on(t.productId),
    index('stock_alert_batch_idx').on(t.batchId),
  ],
);
