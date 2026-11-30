import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { ReturnDeductionInput } from '@jogylink/shared';
import { products } from './product';
import { shops } from './shop';
import { users } from './user';

export const paymentTypeEnum = pgEnum('payment_type', ['cash', 'part_cash', 'credit']);
export const priceTypeEnum = pgEnum('price_type', ['wholesale', 'retail']);
export const saleStatusEnum = pgEnum('sale_status', ['completed', 'reversed']);

/**
 * M5 — `sale` (POS Receipt / Bill).
 * Every POS visit where business is done creates one append-only sale record.
 * Corrections use controlled reversals (`status = 'reversed'`, `reversal_reason`) rather than deletion
 * per Revised Solution Design v2.0 Section 6 & Section 10.
 */
export const sales = pgTable(
  'sale',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    receiptNo: text('receipt_no').notNull().unique(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    routeLabel: text('route_label'),
    soldAt: timestamp('sold_at', { withTimezone: true }).notNull().defaultNow(),
    status: saleStatusEnum('status').notNull().default('completed'),
    reversalReason: text('reversal_reason'),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    goodsTotal: numeric('goods_total', { precision: 12, scale: 2 }).notNull(),
    returnsDeducted: numeric('returns_deducted', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    netBill: numeric('net_bill', { precision: 12, scale: 2 }).notNull(),
    previousBalance: numeric('previous_balance', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    totalDue: numeric('total_due', { precision: 12, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull(),
    outstandingBalance: numeric('outstanding_balance', { precision: 12, scale: 2 }).notNull(),
    paymentType: paymentTypeEnum('payment_type').notNull(),
    dueDate: timestamp('due_date', { withTimezone: true }),
    signatureReceived: boolean('signature_received').notNull().default(false),
    signerName: text('signer_name'),
    signaturePhotoUrl: text('signature_photo_url'),
    signatureRefusedReason: text('signature_refused_reason'),
    returnsSnapshot: jsonb('returns_snapshot')
      .$type<ReturnDeductionInput[]>()
      .notNull()
      .default([]),
    servedBy: uuid('served_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('sale_goods_total_non_negative', sql`${t.goodsTotal} >= 0`),
    check('sale_returns_deducted_non_negative', sql`${t.returnsDeducted} >= 0`),
    check('sale_net_bill_non_negative', sql`${t.netBill} >= 0`),
    check('sale_paid_amount_non_negative', sql`${t.paidAmount} >= 0`),
    check('sale_outstanding_non_negative', sql`${t.outstandingBalance} >= 0`),
    index('sale_shop_id_idx').on(t.shopId),
    index('sale_sold_at_idx').on(t.soldAt),
  ],
);

/**
 * M5 — `sale_line`.
 * Links every line sold to a specific batch (`batch_code` / `batch_id`) and records `price_type`
 * ('wholesale' vs 'retail'), snapshot `unit_price`, and snapshot `unit_cost` so profit can be
 * reported accurately per product, batch, and channel without historical price drift.
 */
export const saleLines = pgTable(
  'sale_line',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    batchId: uuid('batch_id'),
    batchCode: text('batch_code').notNull(),
    qty: integer('qty').notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 12, scale: 2 }).notNull().default('0.00'),
    priceType: priceTypeEnum('price_type').notNull().default('wholesale'),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [
    check('sale_line_qty_positive', sql`${t.qty} > 0`),
    check('sale_line_unit_price_non_negative', sql`${t.unitPrice} >= 0`),
    check('sale_line_unit_cost_non_negative', sql`${t.unitCost} >= 0`),
    check('sale_line_total_non_negative', sql`${t.lineTotal} >= 0`),
    index('sale_line_sale_id_idx').on(t.saleId),
    index('sale_line_product_id_idx').on(t.productId),
  ],
);
