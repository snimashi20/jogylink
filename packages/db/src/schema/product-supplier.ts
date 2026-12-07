import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { products } from './product';
import { suppliers } from './supplier';

/**
 * M2 — `product_supplier`: agreed purchasing terms for one product from one supplier.
 *
 * Supplies M3's `SupplierSource` (`agreed_price`, `lead_time_days`, `moq`, `is_preferred`) so
 * the reorder engine can pick a preferred supplier and quote alternatives. At most one preferred
 * supplier per product is enforced by a partial unique index.
 */
export const productSuppliers = pgTable(
  'product_supplier',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    /** Agreed purchase price per base unit (pack for piece, 1 kg for weight) in rupees. */
    agreedPrice: numeric('agreed_price', { precision: 12, scale: 2 }).notNull(),
    leadTimeDays: integer('lead_time_days').notNull(),
    /** Minimum order quantity; null when the supplier has none. */
    moq: integer('moq'),
    isPreferred: boolean('is_preferred').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('product_supplier_product_supplier_unique').on(t.productId, t.supplierId),
    uniqueIndex('product_supplier_preferred_unique')
      .on(t.productId)
      .where(sql`${t.isPreferred} = true`),
    check('product_supplier_agreed_price_non_negative', sql`${t.agreedPrice} >= 0`),
    check('product_supplier_lead_time_non_negative', sql`${t.leadTimeDays} >= 0`),
    check('product_supplier_moq_positive', sql`${t.moq} is null or ${t.moq} > 0`),
    index('product_supplier_product_idx').on(t.productId),
    index('product_supplier_supplier_idx').on(t.supplierId),
  ],
);
