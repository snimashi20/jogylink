import { sql } from 'drizzle-orm';
import { check, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { products } from './product';
import { users } from './user';

/**
 * M3 — `product_stock_policy`: the per-product numbers the expiry and reorder engines need that
 * M1's `product` table does not hold. One row per product, created only when the owner sets
 * something; a product with no row uses the system settings and has no manual reorder level.
 *
 *   reorder_level    the owner's own reorder level (base units). Null = use the computed one.
 *   safety_stock     buffer added to the reorder point (base units).
 *   *_min_days       per-product expiry thresholds (shorter shelf-life products, after review).
 *                    Null = use the system setting. The full order green > yellow > orange is
 *                    checked in code by `resolveExpiryPolicy`, because a partial override is
 *                    compared against the CURRENT global settings, which can change.
 */
export const productStockPolicies = pgTable(
  'product_stock_policy',
  {
    productId: uuid('product_id')
      .primaryKey()
      .references(() => products.id),
    reorderLevel: integer('reorder_level'),
    safetyStock: integer('safety_stock').notNull().default(0),
    greenMinDays: integer('green_min_days'),
    yellowMinDays: integer('yellow_min_days'),
    orangeMinDays: integer('orange_min_days'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by').references(() => users.id),
  },
  (t) => [
    check(
      'product_stock_policy_reorder_level_non_negative',
      sql`${t.reorderLevel} is null or ${t.reorderLevel} >= 0`,
    ),
    check('product_stock_policy_safety_stock_non_negative', sql`${t.safetyStock} >= 0`),
    check(
      'product_stock_policy_days_positive',
      sql`(${t.greenMinDays} is null or ${t.greenMinDays} >= 1)
          and (${t.yellowMinDays} is null or ${t.yellowMinDays} >= 1)
          and (${t.orangeMinDays} is null or ${t.orangeMinDays} >= 1)`,
    ),
    // Whatever pair is set must already be in order; null fields are filled from settings later.
    check(
      'product_stock_policy_days_in_order',
      sql`(${t.greenMinDays} is null or ${t.yellowMinDays} is null or ${t.greenMinDays} > ${t.yellowMinDays})
          and (${t.yellowMinDays} is null or ${t.orangeMinDays} is null or ${t.yellowMinDays} > ${t.orangeMinDays})
          and (${t.greenMinDays} is null or ${t.orangeMinDays} is null or ${t.greenMinDays} > ${t.orangeMinDays})`,
    ),
  ],
);
