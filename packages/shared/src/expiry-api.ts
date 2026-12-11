import { z } from 'zod';
import { ExpiryBlockReasonSchema, StockLocationSchema } from './expiry';
import { MoneySchema } from './money';
import { ExpiryStageSchema, IsoDateStringSchema } from './sale';

/**
 * M3 — request and response shapes for the expiry, FEFO and website-eligibility endpoints.
 * The pure rules themselves live in expiry.ts and fefo.ts.
 */

/** `?productIds=a,b,c` (or repeated `?productIds=a&productIds=b`) → a list of uuids. */
export const ProductIdListQuerySchema = z.object({
  productIds: z.preprocess((value) => {
    const parts = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    return parts
      .flatMap((p) => String(p).split(','))
      .map((p) => p.trim())
      .filter(Boolean);
  }, z.array(z.string().uuid()).min(1, 'Give at least one productId').max(200)),
});
export type ProductIdListQuery = z.infer<typeof ProductIdListQuerySchema>;

// ---------------------------------------------------------------------------------------------
// GET /api/expiry/batches — A4 Inventory and the expiry alert screen
// ---------------------------------------------------------------------------------------------

export const ExpiryBatchListQuerySchema = z.object({
  stage: ExpiryStageSchema.optional(),
  location: StockLocationSchema.optional(),
  productId: z.string().uuid().optional(),
  /** Searches product name, SKU and batch code. */
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ExpiryBatchListQuery = z.infer<typeof ExpiryBatchListQuerySchema>;

/** One batch in one location — the same product appears once per batch, not once in total. */
export const ExpiryBatchRowSchema = z.object({
  batchId: z.string().uuid(),
  batchCode: z.string(),
  productId: z.string().uuid(),
  productName: z.string(),
  sku: z.string(),
  supplierId: z.string().uuid().nullable(),
  location: StockLocationSchema,
  expiryDate: IsoDateStringSchema,
  daysRemaining: z.number().int(),
  stage: ExpiryStageSchema,
  /** Why it is blocked (held, quarantined, expired, near expiry); null when not blocked. */
  reason: ExpiryBlockReasonSchema.nullable(),
  qtyOnHand: z.number().int().nonnegative(),
  /** On hand minus active website reservations. */
  available: z.number().int().nonnegative(),
  held: z.boolean(),
  /** Purchase / landed cost per unit; null until M2 records it. */
  unitCost: MoneySchema.nullable(),
  /** qtyOnHand × unitCost — reported at cost, never at selling price. */
  valueAtCost: MoneySchema.nullable(),
});
export type ExpiryBatchRow = z.infer<typeof ExpiryBatchRowSchema>;

export const ExpiryBatchListResponseSchema = z.object({
  /** The Colombo date the stages were computed for. */
  today: IsoDateStringSchema,
  items: z.array(ExpiryBatchRowSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type ExpiryBatchListResponse = z.infer<typeof ExpiryBatchListResponseSchema>;

// ---------------------------------------------------------------------------------------------
// GET /api/expiry/summary — the A1 "Items expiring soon" widget
// ---------------------------------------------------------------------------------------------

export const ExpiryStageSummarySchema = z.object({
  stage: ExpiryStageSchema,
  batches: z.number().int().nonnegative(),
  units: z.number().int().nonnegative(),
  /** Value at cost of the batches whose cost is known. */
  valueAtCost: MoneySchema,
  /** Batches in this stage with no recorded cost (left out of `valueAtCost`). */
  batchesWithoutCost: z.number().int().nonnegative(),
});
export type ExpiryStageSummary = z.infer<typeof ExpiryStageSummarySchema>;

export const ExpirySummaryResponseSchema = z.object({
  today: IsoDateStringSchema,
  /**
   * Sellable stock only (STORE and LORRY). Quarantined and disposed stock is reported by M7's
   * "value in quarantine" widget and the wastage report, so it is not counted twice here.
   * Always all four stages, most urgent first.
   */
  stages: z.array(ExpiryStageSummarySchema),
});
export type ExpirySummaryResponse = z.infer<typeof ExpirySummaryResponseSchema>;

// ---------------------------------------------------------------------------------------------
// GET /api/web-eligibility — what the website (M8) may sell
// ---------------------------------------------------------------------------------------------

export const WebEligibilityRowSchema = z.object({
  productId: z.string().uuid(),
  /** Units in STORE batches that are safe and pass the website freshness rule, not reserved. */
  eligibleQty: z.number().int().nonnegative(),
  /** Expiry date of the batch the website would ship first; null when nothing qualifies. */
  nextExpiryDate: IsoDateStringSchema.nullable(),
});
export type WebEligibilityRow = z.infer<typeof WebEligibilityRowSchema>;

export const WebEligibilityResponseSchema = z.array(WebEligibilityRowSchema);
export type WebEligibilityResponse = z.infer<typeof WebEligibilityResponseSchema>;
