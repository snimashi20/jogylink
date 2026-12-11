import { z } from 'zod';
import { ReorderLineSchema } from './reorder';
import { IsoDateStringSchema } from './sale';

/**
 * M3 — request and response shapes for the reorder screen (`GET /api/reorder`). The calculator
 * itself lives in reorder.ts; the purchase-order shapes live in purchase-order.ts.
 */

/** Products to reorder from one supplier — one call card on the reorder screen. */
export const ReorderSupplierGroupSchema = z.object({
  /** The preferred supplier; null groups the products with no supplier recorded yet. */
  supplierId: z.string().min(1).nullable(),
  supplierName: z.string().min(1).nullable(),
  /** Most urgent first: the lowest inventory position against its reorder point. */
  lines: z.array(ReorderLineSchema),
});
export type ReorderSupplierGroup = z.infer<typeof ReorderSupplierGroupSchema>;

/** Why a product could not be checked at all — shown so it is not silently forgotten. */
export const REORDER_UNPLANNED_REASONS = ['insufficient_history', 'no_preferred_supplier'] as const;
export const ReorderUnplannedReasonSchema = z.enum(REORDER_UNPLANNED_REASONS);
export type ReorderUnplannedReason = z.infer<typeof ReorderUnplannedReasonSchema>;

export const ReorderUnplannedSchema = z.object({
  productId: z.string().min(1),
  productName: z.string().min(1),
  reason: ReorderUnplannedReasonSchema,
});
export type ReorderUnplanned = z.infer<typeof ReorderUnplannedSchema>;

export const ReorderListResponseSchema = z.object({
  /** The Colombo date the check was made for. */
  today: IsoDateStringSchema,
  /** The sales window the averages were taken over, e.g. 28 days. */
  windowDays: z.number().int().positive(),
  /** Days of that window the business has records for (less while the system is new). */
  daysOfHistory: z.number().int().nonnegative(),
  /** Supplier groups, named suppliers first (by name), then the group with no supplier. */
  groups: z.array(ReorderSupplierGroupSchema),
  /**
   * Active products with no manual reorder level that could not be checked: too little sales
   * history, or no preferred supplier (none recorded, or several with none marked preferred), so
   * there is no lead time to plan with.
   */
  unplanned: z.array(ReorderUnplannedSchema),
});
export type ReorderListResponse = z.infer<typeof ReorderListResponseSchema>;
