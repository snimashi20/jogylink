import { z } from 'zod';
import { daysBetween } from './credit';
import { MoneySchema } from './money';
import { IsoDateStringSchema } from './sale';

/**
 * M3 — purchase orders (Revised Solution Design V2 §7: detect → check → decide → CALL → receive →
 * close). The phone call to the supplier is mandatory: a PO is only confirmed once the owner has
 * logged the call. Purchase orders are cancelled or closed, never deleted.
 */

// ---------------------------------------------------------------------------------------------
// Statuses and transitions
// ---------------------------------------------------------------------------------------------

/**
 *   draft               created from a reorder alert, call not yet logged
 *   confirmed           call logged as agreed / partly available; awaiting delivery
 *   partially_received  some goods received (M2's A3 screen)
 *   received            every line received in full
 *   closed              finished — posted, or short-closed after a partial delivery
 *   cancelled           the supplier cannot supply, or the owner cancelled with a reason
 */
export const PO_STATUSES = [
  'draft',
  'confirmed',
  'partially_received',
  'received',
  'closed',
  'cancelled',
] as const;
export const PoStatusSchema = z.enum(PO_STATUSES);
export type PoStatus = z.infer<typeof PoStatusSchema>;

/** Where a PO may go next. Once goods have arrived it can no longer be cancelled, only closed. */
export const PO_TRANSITIONS: Readonly<Record<PoStatus, readonly PoStatus[]>> = {
  draft: ['confirmed', 'cancelled'],
  confirmed: ['partially_received', 'received', 'cancelled'],
  partially_received: ['partially_received', 'received', 'closed'],
  received: ['closed'],
  closed: [],
  cancelled: [],
};

export function canMovePo(from: PoStatus, to: PoStatus): boolean {
  return PO_TRANSITIONS[from].includes(to);
}

/** Statuses whose undelivered quantity counts as confirmed inbound stock in the reorder check. */
export const PO_INBOUND_STATUSES: readonly PoStatus[] = ['confirmed', 'partially_received'];

export const PO_LINE_STATUSES = ['open', 'partial', 'received', 'cancelled'] as const;
export const PoLineStatusSchema = z.enum(PO_LINE_STATUSES);
export type PoLineStatus = z.infer<typeof PoLineStatusSchema>;

/** The result of the mandatory phone call. */
export const PO_CALL_OUTCOMES = ['agreed', 'partly_available', 'cannot_supply'] as const;
export const PoCallOutcomeSchema = z.enum(PO_CALL_OUTCOMES);
export type PoCallOutcome = z.infer<typeof PoCallOutcomeSchema>;

/** `cannot_supply` cancels the PO but leaves the reorder alert open, so another supplier is tried. */
export function statusAfterCall(outcome: PoCallOutcome): PoStatus {
  return outcome === 'cannot_supply' ? 'cancelled' : 'confirmed';
}

// ---------------------------------------------------------------------------------------------
// PO number
// ---------------------------------------------------------------------------------------------

export const PurchaseOrderNumberSchema = z
  .string()
  .regex(/^PO-\d{4}-\d{5}$/, 'PO number must look like PO-2026-00042');

/** e.g. formatPoNumber(2026, 42) → "PO-2026-00042". */
export function formatPoNumber(year: number, sequence: number): string {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new RangeError('PO year must be a four-digit year');
  }
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 99_999) {
    throw new RangeError('PO sequence must be between 1 and 99999');
  }
  return `PO-${year}-${String(sequence).padStart(5, '0')}`;
}

// ---------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------

const PoLineInputSchema = z.object({
  productId: z.string().uuid(),
  orderedQty: z.number().int().positive(),
  /** Known before the call only if the owner already has a price; confirmed on the call. */
  agreedUnitPrice: MoneySchema.nullable().optional(),
});

export const CreatePurchaseOrderSchema = z.object({
  supplierId: z.string().uuid(),
  /** The reorder alert this PO answers, when it was created from one. */
  alertId: z.string().uuid().nullable().optional(),
  lines: z
    .array(PoLineInputSchema)
    .min(1, 'A purchase order needs at least one item')
    .refine(
      (lines) => new Set(lines.map((l) => l.productId)).size === lines.length,
      'Each product may appear only once on a purchase order',
    ),
});
export type CreatePurchaseOrder = z.infer<typeof CreatePurchaseOrderSchema>;

/** Logged after the owner has phoned the supplier (step 3 of the reorder screen). */
export const LogPurchaseOrderCallSchema = z
  .object({
    outcome: PoCallOutcomeSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
    agreedTerms: z.string().trim().max(500).nullable().optional(),
    expectedDate: IsoDateStringSchema.nullable().optional(),
    /** What was actually agreed on the call, per line (quantity may be lower when partly available). */
    lines: z
      .array(
        z.object({
          poLineId: z.string().uuid(),
          orderedQty: z.number().int().positive(),
          agreedUnitPrice: MoneySchema,
        }),
      )
      .optional(),
  })
  .refine((v) => v.outcome === 'cannot_supply' || Boolean(v.expectedDate), {
    message: 'Enter the expected delivery date agreed on the call',
    path: ['expectedDate'],
  });
export type LogPurchaseOrderCall = z.infer<typeof LogPurchaseOrderCallSchema>;

/** Sent by M2's A3 Goods Received screen for each delivery. */
export const ReceivePurchaseOrderSchema = z.object({
  lines: z
    .array(
      z.object({
        poLineId: z.string().uuid(),
        receivedQty: z.number().int().positive(),
        /** The batch M2 created for these goods. One batch is received against a line once. */
        batchId: z.string().uuid(),
      }),
    )
    .min(1, 'A receipt needs at least one line')
    .refine(
      (lines) => new Set(lines.map((l) => `${l.poLineId}:${l.batchId}`)).size === lines.length,
      'A batch may be received against a line only once per receipt',
    ),
});
export type ReceivePurchaseOrder = z.infer<typeof ReceivePurchaseOrderSchema>;

export const CancelPurchaseOrderSchema = z.object({
  reason: z.string().trim().min(3, 'Enter why this purchase order is cancelled').max(240),
});
export type CancelPurchaseOrder = z.infer<typeof CancelPurchaseOrderSchema>;

export const PurchaseOrderListQuerySchema = z.object({
  status: PoStatusSchema.optional(),
  supplierId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PurchaseOrderListQuery = z.infer<typeof PurchaseOrderListQuerySchema>;

// ---------------------------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------------------------

export const PurchaseOrderLineResponseSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productName: z.string(),
  orderedQty: z.number().int().positive(),
  receivedQty: z.number().int().nonnegative(),
  /** Received beyond what was ordered — flagged for the owner, never silently accepted. */
  overReceivedQty: z.number().int().nonnegative(),
  agreedUnitPrice: MoneySchema.nullable(),
  status: PoLineStatusSchema,
});
export type PurchaseOrderLineResponse = z.infer<typeof PurchaseOrderLineResponseSchema>;

export const PurchaseOrderResponseSchema = z.object({
  id: z.string().uuid(),
  poNumber: PurchaseOrderNumberSchema,
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  status: PoStatusSchema,
  alertId: z.string().uuid().nullable(),
  callLoggedAt: z.coerce.date().nullable(),
  callOutcome: PoCallOutcomeSchema.nullable(),
  callNotes: z.string().nullable(),
  agreedTerms: z.string().nullable(),
  expectedDate: IsoDateStringSchema.nullable(),
  /** True when confirmed, not fully delivered, and past the expected date (Colombo time). */
  overdue: z.boolean(),
  cancelledReason: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  lines: z.array(PurchaseOrderLineResponseSchema),
});
export type PurchaseOrderResponse = z.infer<typeof PurchaseOrderResponseSchema>;

export const PurchaseOrderListResponseSchema = z.object({
  items: z.array(PurchaseOrderResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type PurchaseOrderListResponse = z.infer<typeof PurchaseOrderListResponseSchema>;

export const ReceiptResultSchema = z.object({
  purchaseOrder: PurchaseOrderResponseSchema,
  /** Lines where more arrived than was ordered, for the owner to review. */
  overReceipts: z.array(
    z.object({ poLineId: z.string().uuid(), overReceivedQty: z.number().int().positive() }),
  ),
  /** Calendar days from the logged call to this receipt — M2 stores it as supplier performance. */
  actualLeadTimeDays: z.number().int().nonnegative().nullable(),
});
export type ReceiptResult = z.infer<typeof ReceiptResultSchema>;

// ---------------------------------------------------------------------------------------------
// Receipt arithmetic (pure)
// ---------------------------------------------------------------------------------------------

export function poLineStatus(orderedQty: number, receivedQty: number): PoLineStatus {
  if (receivedQty <= 0) return 'open';
  return receivedQty >= orderedQty ? 'received' : 'partial';
}

export interface PoLineQuantities {
  id: string;
  orderedQty: number;
  receivedQty: number;
  status: PoLineStatus;
}

export interface ReceiptApplication {
  lines: PoLineQuantities[];
  overReceipts: Array<{ poLineId: string; overReceivedQty: number }>;
  status: PoStatus;
}

/**
 * Applies one delivery to a PO's lines and works out the new line and PO statuses. Pure: the
 * service stores the result. A cancelled line or a closed/cancelled/draft PO cannot receive goods.
 * Over-receipts are accepted into `receivedQty` (the goods physically arrived) but reported so
 * they are never silently swallowed.
 */
export function applyReceipt(
  current: { status: PoStatus; lines: readonly PoLineQuantities[] },
  receipt: ReceivePurchaseOrder,
): ReceiptApplication {
  if (current.status !== 'confirmed' && current.status !== 'partially_received') {
    throw new RangeError(`A purchase order that is ${current.status} cannot receive goods`);
  }

  const lines = current.lines.map((l) => ({ ...l }));
  const previouslyOver = new Map(
    lines.map((l) => [l.id, Math.max(0, l.receivedQty - l.orderedQty)]),
  );
  for (const r of receipt.lines) {
    const line = lines.find((l) => l.id === r.poLineId);
    if (!line) throw new RangeError(`Line ${r.poLineId} is not on this purchase order`);
    if (line.status === 'cancelled') throw new RangeError(`Line ${r.poLineId} was cancelled`);
    if (!Number.isInteger(r.receivedQty) || r.receivedQty <= 0) {
      throw new RangeError('Received quantity must be a positive whole number');
    }
    line.receivedQty += r.receivedQty;
    line.status = poLineStatus(line.orderedQty, line.receivedQty);
  }

  const overReceipts = lines
    .map((l) => ({
      poLineId: l.id,
      overReceivedQty: Math.max(0, l.receivedQty - l.orderedQty) - (previouslyOver.get(l.id) ?? 0),
    }))
    .filter((o) => o.overReceivedQty > 0);

  const live = lines.filter((l) => l.status !== 'cancelled');
  const status: PoStatus = live.every((l) => l.status === 'received')
    ? 'received'
    : 'partially_received';

  return { lines, overReceipts, status };
}

/** Calendar days in Colombo from the logged call to the delivery. */
export function actualLeadTimeDays(callLoggedAt: Date, receivedAt: Date): number {
  return Math.max(0, daysBetween(callLoggedAt, receivedAt));
}

/** Units still to arrive on a line — what the reorder check counts as confirmed inbound. */
export function outstandingQty(
  line: Pick<PoLineQuantities, 'orderedQty' | 'receivedQty' | 'status'>,
): number {
  if (line.status === 'cancelled') return 0;
  return Math.max(0, line.orderedQty - line.receivedQty);
}
