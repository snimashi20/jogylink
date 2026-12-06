import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { CLAIM_STATUSES, CLAIM_TRIGGER_REASONS, RETURN_REASONS } from '@jogylink/shared';
import { products, unitTypeEnum } from './product';
import { shops } from './shop';
import { users } from './user';

// Enum values come directly from @jogylink/shared so the DB and API contract can never drift.
export const returnReasonEnum = pgEnum('return_reason', RETURN_REASONS);
export const claimStatusEnum = pgEnum('claim_status', CLAIM_STATUSES);
export const claimTriggerReasonEnum = pgEnum('claim_trigger_reason', CLAIM_TRIGGER_REASONS);

/**
 * M7 — `supplier_claim`: a grouped claim raised with a producer/supplier for quarantined returns.
 *
 *  - Claim amounts are at BATCH PURCHASE COST (`total_claimed_cost`), never retail or wholesale,
 *    except as a flagged estimate (`is_cost_estimated = true`) while M2's `batch` table is absent.
 *  - `supplier_id` has no foreign key until M2 merges the `supplier` table.
 *  - Returns not yet on a claim simply have `return.claim_id IS NULL`, so there is no redundant
 *    `pending` status here.
 */
export const supplierClaims = pgTable(
  'supplier_claim',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierId: uuid('supplier_id').notNull(),
    status: claimStatusEnum('status').notNull().default('claimed'),
    totalClaimedCost: numeric('total_claimed_cost', { precision: 12, scale: 2 }).notNull(),
    /** True when batch purchase cost was unavailable and wholesale credit was used as an estimate. */
    isCostEstimated: boolean('is_cost_estimated').notNull().default(false),
    recoveredAmount: numeric('recovered_amount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    lossAmount: numeric('loss_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    triggerReason: claimTriggerReasonEnum('trigger_reason'),
    outcomeNote: text('outcome_note'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id),
  },
  (t) => [
    check('supplier_claim_total_positive', sql`${t.totalClaimedCost} > 0`),
    check(
      'supplier_claim_loss_adds_up',
      sql`${t.status} = 'claimed' or ${t.lossAmount} = ${t.totalClaimedCost} - ${t.recoveredAmount}`,
    ),
    check(
      'supplier_claim_status_invariants',
      sql`(${t.status} = 'claimed' and ${t.recoveredAmount} = 0 and ${t.lossAmount} = 0 and ${t.resolvedAt} is null)
          or (${t.status} = 'recovered' and ${t.recoveredAmount} = ${t.totalClaimedCost} and ${t.lossAmount} = 0 and ${t.resolvedAt} is not null)
          or (${t.status} = 'rejected' and ${t.recoveredAmount} = 0 and ${t.lossAmount} = ${t.totalClaimedCost} and ${t.resolvedAt} is not null)
          or (${t.status} = 'partial' and ${t.recoveredAmount} > 0 and ${t.recoveredAmount} < ${t.totalClaimedCost} and ${t.resolvedAt} is not null)`,
    ),
    check(
      'supplier_claim_note_when_resolved',
      sql`${t.status} = 'claimed' or (${t.outcomeNote} is not null and length(btrim(${t.outcomeNote})) > 0)`,
    ),
    index('supplier_claim_supplier_idx').on(t.supplierId),
    index('supplier_claim_status_idx').on(t.status),
    index('supplier_claim_claimed_at_idx').on(t.claimedAt),
  ],
);

/**
 * M7 — `return`: one whole-pack, partial-pack, or loose-weight return captured from a retail shop.
 *
 *  - `id` is generated on the POS device BEFORE local storage so `ON CONFLICT (id) DO NOTHING`
 *    guarantees exact-once ingestion across offline sync retries.
 *  - `credit_amount` is the shop's WHOLESALE credit in rupees (`> 0`), matching the negative
 *    `return` entry written to M6's `credit_entry` ledger in the same transaction.
 *  - `returned_at` is the van device timestamp; `received_at` is the server's authoritative clock.
 *  - `quarantine_exited_at` tracks quarantine clearance temporarily until M4's `stock` table lands.
 */
export const returns = pgTable(
  'return',
  {
    id: uuid('id').primaryKey(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    /** Nullable and without FK until M2's `batch` table lands. */
    batchId: uuid('batch_id'),
    /** Derived by the server from batch/product; without FK until M2's `supplier` table lands. */
    supplierId: uuid('supplier_id'),
    /** Optional link to the original POS receipt (`sale_uuid` + `sale_line_no`). */
    saleUuid: uuid('sale_uuid'),
    saleLineNo: integer('sale_line_no'),

    returnUnit: unitTypeEnum('return_unit').notNull(),
    /** Whole packs (`piece` + `!isPartial`), loose pieces (`piece` + `isPartial`), or grams (`weight`). */
    qtyReturned: integer('qty_returned').notNull(),
    /** Total pieces in a whole pack when `return_unit = 'piece'` and `is_partial = true`. */
    unitsPerPack: integer('units_per_pack'),
    isPartial: boolean('is_partial').notNull().default(false),

    /** Shop wholesale credit in rupees (strictly positive). */
    creditAmount: numeric('credit_amount', { precision: 12, scale: 2 }).notNull(),
    /** Batch purchase cost snapshot in rupees for this return line, when known. */
    unitCostSnapshot: numeric('unit_cost_snapshot', { precision: 12, scale: 2 }),

    reason: returnReasonEnum('reason').notNull(),
    note: text('note'),

    /** Nullable until the device finishes its signed Cloudinary upload after `/sync` confirms. */
    photoUrl: text('photo_url'),
    /** 64-char lowercase hex SHA-256 of the compressed photo bytes, captured on the device. */
    photoSha256: text('photo_sha256'),

    /** Pen-signature confirmation on the shop's printed return slip (or recorded refusal reason). */
    signatureReceived: boolean('signature_received').notNull(),
    signerName: text('signer_name'),
    signatureRefusedReason: text('signature_refused_reason'),

    returnedAt: timestamp('returned_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    recordedBy: uuid('recorded_by').references(() => users.id),

    claimId: uuid('claim_id').references(() => supplierClaims.id),
    /** Temporary quarantine-exit marker until M4's `stock` location ledger merges. */
    quarantineExitedAt: timestamp('quarantine_exited_at', { withTimezone: true }),
  },
  (t) => [
    check('return_qty_positive', sql`${t.qtyReturned} > 0`),
    check('return_credit_positive', sql`${t.creditAmount} > 0`),
    check(
      'return_cost_positive_when_set',
      sql`${t.unitCostSnapshot} is null or ${t.unitCostSnapshot} > 0`,
    ),
    check(
      'return_sale_line_pair',
      sql`(${t.saleUuid} is null) = (${t.saleLineNo} is null)
          and (${t.saleLineNo} is null or ${t.saleLineNo} > 0)`,
    ),
    check(
      'return_partial_pack_rules',
      sql`(${t.returnUnit} = 'piece' and ${t.isPartial} = true and ${t.unitsPerPack} is not null and ${t.unitsPerPack} >= 2 and ${t.qtyReturned} < ${t.unitsPerPack})
          or (${t.isPartial} = false and ${t.unitsPerPack} is null)
          or (${t.returnUnit} = 'weight' and ${t.unitsPerPack} is null)`,
    ),
    check(
      'return_note_when_other',
      sql`${t.reason} <> 'other' or (${t.note} is not null and length(btrim(${t.note})) > 0)`,
    ),
    check(
      'return_sha256_format',
      sql`${t.photoSha256} is null or ${t.photoSha256} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'return_signature_invariants',
      sql`(${t.signatureReceived} = true and ${t.signerName} is not null and length(btrim(${t.signerName})) > 0 and ${t.signatureRefusedReason} is null)
          or (${t.signatureReceived} = false and ${t.signatureRefusedReason} is not null and length(btrim(${t.signatureRefusedReason})) > 0 and ${t.signerName} is null)`,
    ),
    index('return_shop_idx').on(t.shopId, t.returnedAt),
    index('return_supplier_idx').on(t.supplierId),
    index('return_claim_idx').on(t.claimId),
    index('return_returned_at_idx').on(t.returnedAt),
  ],
);
