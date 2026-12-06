import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { products } from './product';
import { suppliers } from './supplier';
import { users } from './user';

/**
 * M2 — `batch`: one goods-received intake of one product from one supplier.
 *
 * Price history for a supplier + product is queried directly from this table (`purchase_price`
 * ordered by `received_at`), so no duplicate price-history table is needed.
 */
export const batches = pgTable(
  'batch',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    batchCode: text('batch_code').notNull().unique(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    qtyReceived: integer('qty_received').notNull(),
    /** Purchase / landed cost per pack (piece) or per 1 kg (weight) in rupees. */
    purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }).notNull(),
    productionDate: date('production_date', { mode: 'string' }).notNull(),
    expiryDate: date('expiry_date', { mode: 'string' }).notNull(),
    /** Hold / recall flag; M3 treats held batches as blocked from sale. */
    held: boolean('held').notNull().default(false),
    notes: text('notes'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    recordedBy: uuid('recorded_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('batch_code_format', sql`${t.batchCode} ~ '^[A-Z0-9-]+$'`),
    check('batch_qty_received_positive', sql`${t.qtyReceived} > 0`),
    check('batch_purchase_price_non_negative', sql`${t.purchasePrice} >= 0`),
    check('batch_expiry_after_production', sql`${t.expiryDate} > ${t.productionDate}`),
    index('batch_product_idx').on(t.productId),
    index('batch_supplier_idx').on(t.supplierId),
    index('batch_expiry_date_idx').on(t.expiryDate),
    index('batch_supplier_product_received_idx').on(t.supplierId, t.productId, t.receivedAt),
  ],
);
