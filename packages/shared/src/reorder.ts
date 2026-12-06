import { z } from 'zod';
import { MoneySchema } from './money';

/**
 * M3 — the reorder calculator (Revised Solution Design V2 §7).
 *
 *   Reorder point (ROP)  = average daily sales × lead time (days) + safety stock
 *   Inventory position   = eligible on hand + confirmed inbound − unfulfilled commitments
 *   Reorder when           inventory position ≤ reorder point
 *
 * Worked example: 10 packs/day × 5 days + 20 safety = 70 packs.
 *
 * Inputs are already-counted quantities in base units (whole packs or pieces), so this stays pure:
 *   - sales count BOTH channels — POS (`sale_line`) and website (`web_order_line`);
 *   - eligible on hand is STORE + LORRY only, excluding blocked, held and quarantined stock;
 *   - confirmed inbound is ordered − received on PO lines that are confirmed or partly received,
 *     which is what stops a second alert for stock that has already been ordered;
 *   - commitments are active website reservations NOT yet deducted from on hand (never count a
 *     unit twice).
 *
 * If the owner has set a manual reorder level it is used, and the computed value is still shown
 * next to it so the owner can adopt it. With too little sales history there is no computed value.
 */

/** One supplier that can deliver this product (M2's ProductSupplier). */
export const ReorderSupplierOptionSchema = z.object({
  supplierId: z.string().min(1),
  name: z.string().min(1),
  /** Agreed purchase price per base unit. */
  price: MoneySchema,
  leadTimeDays: z.number().int().nonnegative(),
  qualityRating: z.number().min(0).max(5).nullable(),
  /** Minimum order quantity; null when the supplier has none. */
  moq: z.number().int().positive().nullable(),
  isPreferred: z.boolean(),
});
export type ReorderSupplierOption = z.infer<typeof ReorderSupplierOptionSchema>;

export const ReorderInputSchema = z.object({
  productId: z.string().min(1),
  productName: z.string().min(1),
  eligibleOnHand: z.number().int().nonnegative(),
  confirmedInbound: z.number().int().nonnegative(),
  commitments: z.number().int().nonnegative(),
  sales: z.object({
    /** Units sold on the POS inside the window (completed sales only). */
    posUnits: z.number().int().nonnegative(),
    /** Units ordered on the website inside the window (orders not cancelled). */
    webUnits: z.number().int().nonnegative(),
    /** The window the units were counted over, e.g. 28 days. */
    windowDays: z.number().int().positive(),
    /**
     * How many days of that window the business actually has records for (less than
     * `windowDays` while the system is new). The average divides by this, not by the full window,
     * so a short history does not understate demand.
     */
    daysOfHistory: z.number().int().nonnegative(),
  }),
  /** Fewer days of history than this → no computed reorder point ("insufficient history"). */
  minHistoryDays: z.number().int().positive(),
  /** The owner's own reorder level, or null when not set. */
  manualReorderLevel: z.number().int().nonnegative().nullable(),
  safetyStock: z.number().int().nonnegative(),
  /** Days of demand an order should cover beyond the lead time; default is the 14-day route cycle. */
  coverDays: z.number().int().nonnegative(),
  suppliers: z.array(ReorderSupplierOptionSchema),
});
export type ReorderInput = z.infer<typeof ReorderInputSchema>;

export const ReorderPointSourceSchema = z.enum(['manual', 'computed']);
export type ReorderPointSource = z.infer<typeof ReorderPointSourceSchema>;

export const ReorderAlternativeSchema = ReorderSupplierOptionSchema.omit({ isPreferred: true });
export type ReorderAlternative = z.infer<typeof ReorderAlternativeSchema>;

export const ReorderLineSchema = z.object({
  productId: z.string().min(1),
  productName: z.string().min(1),
  eligibleOnHand: z.number().int().nonnegative(),
  confirmedInbound: z.number().int().nonnegative(),
  commitments: z.number().int().nonnegative(),
  /** Can be negative when commitments exceed what is held and inbound. */
  inventoryPosition: z.number().int(),
  /** Units per day over both channels; null with insufficient history. Display value, unrounded. */
  avgDailySales: z.number().nonnegative().nullable(),
  historyStatus: z.enum(['sufficient', 'insufficient']),
  leadTimeDays: z.number().int().nonnegative(),
  safetyStock: z.number().int().nonnegative(),
  /** The level actually used for the decision. */
  reorderPoint: z.number().int().nonnegative(),
  reorderPointSource: ReorderPointSourceSchema,
  /** Always shown, even when the manual level wins, so the owner can adopt it. */
  computedReorderPoint: z.number().int().nonnegative().nullable(),
  /** A starting figure only — the owner edits it on the reorder screen before calling. */
  suggestedQty: z.number().int().positive(),
  /** The preferred supplier; null when none is recorded (the owner must pick one). */
  supplierId: z.string().min(1).nullable(),
  supplierName: z.string().min(1).nullable(),
  /** The other suppliers, cheapest first, for the owner to compare. Never switched to automatically. */
  alternatives: z.array(ReorderAlternativeSchema),
});
export type ReorderLine = z.infer<typeof ReorderLineSchema>;

/** ⌈numerator / denominator⌉ for non-negative whole numbers, without floating-point division. */
function ceilDiv(numerator: number, denominator: number): number {
  return Math.floor((numerator + denominator - 1) / denominator);
}

function assertWhole(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative whole number (got ${value})`);
  }
}

/** The preferred supplier, or the only one when exactly one is recorded. */
export function preferredSupplier(
  suppliers: readonly ReorderSupplierOption[],
): ReorderSupplierOption | null {
  const preferred = suppliers.find((s) => s.isPreferred);
  if (preferred) return preferred;
  return suppliers.length === 1 ? (suppliers[0] ?? null) : null;
}

/**
 * The reorder line for one product, or `null` when no reorder is needed — either because the
 * inventory position is above the reorder point, or because there is no basis for one yet (no
 * manual level and too little history to compute it).
 */
export function calculateReorder(input: ReorderInput): ReorderLine | null {
  const { sales } = input;
  for (const [label, value] of [
    ['eligibleOnHand', input.eligibleOnHand],
    ['confirmedInbound', input.confirmedInbound],
    ['commitments', input.commitments],
    ['safetyStock', input.safetyStock],
    ['coverDays', input.coverDays],
    ['sales.posUnits', sales.posUnits],
    ['sales.webUnits', sales.webUnits],
    ['sales.daysOfHistory', sales.daysOfHistory],
  ] as const) {
    assertWhole(value, label);
  }
  if (!Number.isInteger(sales.windowDays) || sales.windowDays <= 0) {
    throw new RangeError('sales.windowDays must be a positive whole number');
  }
  if (input.manualReorderLevel !== null)
    assertWhole(input.manualReorderLevel, 'manualReorderLevel');

  const supplier = preferredSupplier(input.suppliers);
  const leadTimeDays = supplier?.leadTimeDays ?? 0;

  const units = sales.posUnits + sales.webUnits;
  const historyDays = Math.min(sales.windowDays, sales.daysOfHistory);
  const hasHistory = historyDays >= input.minHistoryDays;

  // Demand over N days = units × N / historyDays, rounded UP so stock is never under-planned.
  const demandOver = (days: number): number => ceilDiv(units * days, historyDays);

  const computedReorderPoint =
    hasHistory && supplier ? demandOver(leadTimeDays) + input.safetyStock : null;

  let reorderPoint: number;
  let reorderPointSource: ReorderPointSource;
  if (input.manualReorderLevel !== null) {
    reorderPoint = input.manualReorderLevel;
    reorderPointSource = 'manual';
  } else if (computedReorderPoint !== null) {
    reorderPoint = computedReorderPoint;
    reorderPointSource = 'computed';
  } else {
    return null; // no basis for a decision yet
  }

  const inventoryPosition = input.eligibleOnHand + input.confirmedInbound - input.commitments;
  if (inventoryPosition > reorderPoint) return null;

  // Order enough to cover the lead time plus the cover period, on top of safety stock — and never
  // less than what lifts the position back to the reorder point in use. The demand figure alone
  // can fall below an owner's manual level (a slow seller the owner wants well stocked), and an
  // order that leaves the product under its own reorder level would be raised again at once.
  // Without history there is no demand figure, so the target is the reorder point itself.
  const target = hasHistory
    ? Math.max(demandOver(leadTimeDays + input.coverDays) + input.safetyStock, reorderPoint)
    : reorderPoint;
  const suggestedQty = Math.max(target - inventoryPosition, supplier?.moq ?? 0, 1);

  const alternatives = input.suppliers
    .filter((s) => s.supplierId !== supplier?.supplierId)
    .sort(
      (a, b) =>
        a.price - b.price ||
        a.leadTimeDays - b.leadTimeDays ||
        (a.supplierId < b.supplierId ? -1 : a.supplierId > b.supplierId ? 1 : 0),
    )
    .map(({ isPreferred: _isPreferred, ...rest }) => rest);

  return {
    productId: input.productId,
    productName: input.productName,
    eligibleOnHand: input.eligibleOnHand,
    confirmedInbound: input.confirmedInbound,
    commitments: input.commitments,
    inventoryPosition,
    avgDailySales: hasHistory ? units / historyDays : null,
    historyStatus: hasHistory ? 'sufficient' : 'insufficient',
    leadTimeDays,
    safetyStock: input.safetyStock,
    reorderPoint,
    reorderPointSource,
    computedReorderPoint,
    suggestedQty,
    supplierId: supplier?.supplierId ?? null,
    supplierName: supplier?.name ?? null,
    alternatives,
  };
}

/**
 * PLACEHOLDER reorder defaults until they are settings.
 * TODO(M1): contract needed — add `reorder_sales_window_days`, `reorder_cover_days` and
 * `reorder_min_history_days` to SETTING_DEFINITIONS and read them from settings.
 */
export const PLACEHOLDER_REORDER_DEFAULTS = {
  salesWindowDays: 28,
  /** One route cycle: each shop is visited every 14 days. */
  coverDays: 14,
  minHistoryDays: 14,
} as const;
