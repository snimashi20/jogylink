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
  uuid,
} from 'drizzle-orm/pg-core';
import { SUPPLIER_DELIVERY_METHODS } from '@jogylink/shared';

export const supplierDeliveryMethodEnum = pgEnum(
  'supplier_delivery_method',
  SUPPLIER_DELIVERY_METHODS,
);

/**
 * M2 — `supplier`: a sweets producer / supplier.
 *
 * Suppliers are never hard-deleted once batches reference them (`batch.supplier_id` uses
 * `onDelete: 'restrict'`); older suppliers can be deactivated with `is_active = false`.
 */
export const suppliers = pgTable(
  'supplier',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    contactPerson: text('contact_person'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    deliveryMethod: supplierDeliveryMethodEnum('delivery_method').notNull(),
    returnTerms: text('return_terms'),
    leadTimeDays: integer('lead_time_days').notNull().default(3),
    qualityRating: integer('quality_rating'),
    qualityNotes: text('quality_notes'),
    ratingUpdatedAt: timestamp('rating_updated_at', { withTimezone: true }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('supplier_code_format', sql`${t.code} ~ '^[A-Z0-9-]+$'`),
    check('supplier_lead_time_non_negative', sql`${t.leadTimeDays} >= 0`),
    check(
      'supplier_quality_rating_range',
      sql`${t.qualityRating} is null or (${t.qualityRating} >= 1 and ${t.qualityRating} <= 5)`,
    ),
    index('supplier_name_idx').on(t.name),
    index('supplier_delivery_method_idx').on(t.deliveryMethod),
    index('supplier_active_idx').on(t.isActive),
  ],
);
