import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { STOCK_LOCATIONS } from '@jogylink/shared';
import { batches } from './batch';
import { products, unitTypeEnum } from './product';
import { returns, supplierClaims } from './return';
import { users } from './user';
import { webOrders } from './web-order';

export const stockLocationEnum = pgEnum('stock_location', STOCK_LOCATIONS);
export const stockMovementKindEnum = pgEnum('stock_movement_kind', [
  'receipt',
  'transfer',
  'web_order',
  'return_quarantine',
]);
export const stockReservationStatusEnum = pgEnum('stock_reservation_status', [
  'active',
  'released',
  'committed',
]);

/**
 * M4 — one sellable or whole-stock balance per batch and location. Sub-pack returns are tracked
 * separately in `stock_quarantine`, because their quantities are pieces or grams, not packs/kg.
 */
export const stockBalances = pgTable(
  'stock_balance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    location: stockLocationEnum('location').notNull(),
    quantity: integer('quantity').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('stock_balance_quantity_non_negative', sql`${t.quantity} >= 0`),
    uniqueIndex('stock_balance_batch_location_unique').on(t.batchId, t.location),
    index('stock_balance_product_location_idx').on(t.productId, t.location),
  ],
);

/** Append-only stock journal. One source key may only change stock once. */
export const stockMovements = pgTable(
  'stock_movement',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    kind: stockMovementKindEnum('kind').notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id').references(() => batches.id, { onDelete: 'restrict' }),
    webOrderId: uuid('web_order_id').references(() => webOrders.id, { onDelete: 'restrict' }),
    returnId: uuid('return_id').references(() => returns.id, { onDelete: 'restrict' }),
    returnUnit: unitTypeEnum('return_unit'),
    fromLocation: stockLocationEnum('from_location'),
    toLocation: stockLocationEnum('to_location'),
    quantity: integer('quantity').notNull(),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('stock_movement_quantity_positive', sql`${t.quantity} > 0`),
    check(
      'stock_movement_direction_valid',
      sql`(${t.kind} = 'receipt' and ${t.batchId} is not null and ${t.webOrderId} is null and ${t.returnId} is null and ${t.returnUnit} is null and ${t.fromLocation} is null and ${t.toLocation} = 'STORE')
          or (${t.kind} = 'transfer' and ${t.batchId} is not null and ${t.webOrderId} is null and ${t.returnId} is null and ${t.returnUnit} is null and ${t.fromLocation} is not null and ${t.toLocation} is not null and ${t.fromLocation} <> ${t.toLocation})
          or (${t.kind} = 'web_order' and ${t.batchId} is not null and ${t.webOrderId} is not null and ${t.returnId} is null and ${t.returnUnit} is null and ${t.fromLocation} = 'STORE' and ${t.toLocation} is null)
          or (${t.kind} = 'return_quarantine' and ${t.batchId} is null and ${t.webOrderId} is null and ${t.returnId} is not null and ${t.returnUnit} is not null and ((${t.fromLocation} is null and ${t.toLocation} = 'LORRY-QUARANTINE') or (${t.fromLocation} = 'LORRY-QUARANTINE' and ${t.toLocation} = 'QUARANTINE') or (${t.fromLocation} = 'QUARANTINE' and ${t.toLocation} = 'DISPOSED')))`,
    ),
    index('stock_movement_batch_created_idx').on(t.batchId, t.createdAt),
    index('stock_movement_product_created_idx').on(t.productId, t.createdAt),
  ],
);

/** Web-order stock held until courier handoff or released before it. */
export const stockReservations = pgTable(
  'stock_reservation',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    webOrderId: uuid('web_order_id')
      .notNull()
      .references(() => webOrders.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    status: stockReservationStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('stock_reservation_quantity_positive', sql`${t.quantity} > 0`),
    uniqueIndex('stock_reservation_order_batch_unique').on(t.webOrderId, t.batchId),
    index('stock_reservation_batch_status_idx').on(t.batchId, t.status),
    index('stock_reservation_order_status_idx').on(t.webOrderId, t.status),
  ],
);

/**
 * M4 — returned goods remain isolated from stock balances. Keeping one row per M7 return lets
 * quarantine retain nullable batches and sub-pack quantities without ever making them sellable.
 */
export const stockQuarantine = pgTable(
  'stock_quarantine',
  {
    returnId: uuid('return_id')
      .primaryKey()
      .references(() => returns.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id').references(() => batches.id, { onDelete: 'restrict' }),
    returnUnit: unitTypeEnum('return_unit').notNull(),
    quantity: integer('quantity').notNull(),
    isPartial: boolean('is_partial').notNull(),
    location: stockLocationEnum('location').notNull().default('LORRY-QUARANTINE'),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    claimId: uuid('claim_id').references(() => supplierClaims.id, { onDelete: 'restrict' }),
    outcome: text('outcome'),
    exitedAt: timestamp('exited_at', { withTimezone: true }),
  },
  (t) => [
    check('stock_quarantine_quantity_positive', sql`${t.quantity} > 0`),
    check(
      'stock_quarantine_exit_fields_consistent',
      sql`(${t.claimId} is null and ${t.outcome} is null and ${t.exitedAt} is null)
          or (${t.claimId} is not null and ${t.outcome} in ('recovered', 'partial', 'rejected') and ${t.exitedAt} is not null and ${t.location} = 'DISPOSED')`,
    ),
    check(
      'stock_quarantine_location_valid',
      sql`${t.location} in ('LORRY-QUARANTINE', 'QUARANTINE', 'DISPOSED')`,
    ),
    index('stock_quarantine_active_idx').on(t.exitedAt, t.receivedAt),
  ],
);
