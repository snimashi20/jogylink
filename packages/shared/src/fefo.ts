import { z } from 'zod';
import {
  classify,
  isWebEligible,
  StockLocationSchema,
  type ExpiryClassification,
  type ExpiryPolicy,
  type StockLocation,
  type WebFreshnessRule,
} from './expiry';
import { ExpiryStageSchema, IsoDateStringSchema } from './sale';

/**
 * M3 — the FEFO picker (First Expired, First Out).
 *
 * Pure and I/O-free: the server runs it for M4 (lorry loading) and M8 (website reservation), and
 * the offline POS runs the very same function on its SQLite cache for M5 (billing). M3 never
 * changes stock — the result is a SUGGESTION. The worker confirms the physical batch label and
 * the caller checks that choice with `validateBatchChoice()` before saving anything.
 */

/** Who is picking. Each channel picks from exactly one location. */
export const FEFO_CHANNELS = ['pos_sale', 'lorry_loading', 'web'] as const;
export const FefoChannelSchema = z.enum(FEFO_CHANNELS);
export type FefoChannel = z.infer<typeof FefoChannelSchema>;

/** POS sells from the lorry; loading and the website both take from the store. */
export const FEFO_CHANNEL_LOCATION: Readonly<Record<FefoChannel, StockLocation>> = {
  pos_sale: 'LORRY',
  lorry_loading: 'STORE',
  web: 'STORE',
};

/**
 * How much of one batch can be taken from one location right now.
 * `available` is supplied by the caller: on-hand minus active website reservations (M4 computes
 * it). It is never negative, and FEFO never allocates more than it.
 */
export const BatchAvailabilitySchema = z.object({
  batchId: z.string().min(1),
  /** The code printed on the label, e.g. B-20260815. Shown to the worker; not used to pick. */
  batchCode: z.string().min(1).optional(),
  productId: z.string().min(1),
  expiryDate: IsoDateStringSchema,
  location: StockLocationSchema,
  available: z.number().int().nonnegative(),
  held: z.boolean().default(false),
});
export type BatchAvailability = z.infer<typeof BatchAvailabilitySchema>;

export const FefoRequestSchema = z.object({
  productId: z.string().min(1),
  qty: z.number().int().positive(),
  channel: FefoChannelSchema,
});
export type FefoRequest = z.infer<typeof FefoRequestSchema>;

export const FefoAllocationSchema = z.object({
  batchId: z.string().min(1),
  batchCode: z.string().min(1).optional(),
  qty: z.number().int().positive(),
  expiryDate: IsoDateStringSchema,
  stage: ExpiryStageSchema,
  daysRemaining: z.number().int(),
});
export type FefoAllocation = z.infer<typeof FefoAllocationSchema>;

export const FefoResultSchema = z.object({
  allocations: z.array(FefoAllocationSchema),
  /** Quantity that could not be covered by eligible stock. 0 means the request is fully met. */
  shortfall: z.number().int().nonnegative(),
});
export type FefoResult = z.infer<typeof FefoResultSchema>;

export interface FefoContext {
  /** `YYYY-MM-DD` in Asia/Colombo — use `expiryToday()`. */
  today: string;
  /** The resolved policy for a product (global settings + per-product override). */
  policyFor: (productId: string) => ExpiryPolicy;
  /** Applied to the `web` channel only. */
  web: WebFreshnessRule;
}

/** Why a batch may not be taken on a channel. `null` means it may. */
export type BatchIneligibility =
  'wrong_location' | 'held' | 'blocked' | 'not_web_eligible' | 'none_available';

interface Assessed {
  batch: BatchAvailability;
  classification: ExpiryClassification;
  ineligibility: BatchIneligibility | null;
}

function assess(batch: BatchAvailability, channel: FefoChannel, ctx: FefoContext): Assessed {
  const location = FEFO_CHANNEL_LOCATION[channel];
  const classification = classify({
    expiryDate: batch.expiryDate,
    today: ctx.today,
    policy: ctx.policyFor(batch.productId),
    held: batch.held,
    location: batch.location,
  });

  let ineligibility: BatchIneligibility | null = null;
  if (batch.location !== location) ineligibility = 'wrong_location';
  else if (batch.held) ineligibility = 'held';
  else if (classification.stage === 'blocked') ineligibility = 'blocked';
  else if (
    channel === 'web' &&
    !isWebEligible({ classification, location: batch.location, rule: ctx.web })
  ) {
    ineligibility = 'not_web_eligible';
  } else if (batch.available <= 0) ineligibility = 'none_available';

  return { batch, classification, ineligibility };
}

/** Earliest expiry first; equal dates fall back to the lower batch id, so the order is stable. */
function fefoOrder(a: BatchAvailability, b: BatchAvailability): number {
  if (a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
  if (a.batchId !== b.batchId) return a.batchId < b.batchId ? -1 : 1;
  return 0;
}

function assertQty(qty: number, label: string, allowZero: boolean): void {
  if (!Number.isInteger(qty) || qty < 0 || (!allowZero && qty === 0)) {
    throw new RangeError(
      `${label} must be a ${allowZero ? 'non-negative' : 'positive'} whole number`,
    );
  }
}

/**
 * The eligible batches for a product on a channel, in FEFO order.
 * Excludes other products, other locations, held, blocked, zero-available and (for `web`)
 * anything that fails the website freshness rule.
 */
export function eligibleBatches(
  batches: readonly BatchAvailability[],
  productId: string,
  channel: FefoChannel,
  ctx: FefoContext,
): Array<{ batch: BatchAvailability; classification: ExpiryClassification }> {
  return batches
    .filter((b) => b.productId === productId)
    .map((b) => assess(b, channel, ctx))
    .filter((a) => a.ineligibility === null)
    .sort((x, y) => fefoOrder(x.batch, y.batch))
    .map(({ batch, classification }) => ({ batch, classification }));
}

/**
 * Suggests which batches to take `req.qty` from: earliest expiry first, splitting across batches
 * when one is not enough. Never allocates more than a batch has available and never a negative
 * quantity; whatever cannot be covered is reported as `shortfall`.
 */
export function pickFefo(
  batches: readonly BatchAvailability[],
  req: FefoRequest,
  ctx: FefoContext,
): FefoResult {
  assertQty(req.qty, 'Requested quantity', false);
  for (const b of batches) assertQty(b.available, `Available quantity of batch ${b.batchId}`, true);

  let remaining = req.qty;
  const allocations: FefoAllocation[] = [];
  for (const { batch, classification } of eligibleBatches(
    batches,
    req.productId,
    req.channel,
    ctx,
  )) {
    if (remaining === 0) break;
    const qty = Math.min(batch.available, remaining);
    allocations.push({
      batchId: batch.batchId,
      ...(batch.batchCode !== undefined ? { batchCode: batch.batchCode } : {}),
      qty,
      expiryDate: batch.expiryDate,
      stage: classification.stage,
      daysRemaining: classification.daysRemaining,
    });
    remaining -= qty;
  }
  return { allocations, shortfall: remaining };
}

// ---------------------------------------------------------------------------------------------
// Validating the worker's choice
// ---------------------------------------------------------------------------------------------

export const BatchChoiceSchema = z.object({
  productId: z.string().min(1),
  batchId: z.string().min(1),
  qty: z.number().int().positive(),
  channel: FefoChannelSchema,
});
export type BatchChoice = z.infer<typeof BatchChoiceSchema>;

export const BATCH_CHOICE_REJECTIONS = [
  'invalid_quantity',
  'batch_not_found',
  'wrong_product',
  'held',
  'blocked',
  'not_web_eligible',
  'insufficient_quantity',
] as const;
export const BatchChoiceRejectionSchema = z.enum(BATCH_CHOICE_REJECTIONS);
export type BatchChoiceRejection = z.infer<typeof BatchChoiceRejectionSchema>;

export const BatchChoiceResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    stage: ExpiryStageSchema,
    daysRemaining: z.number().int(),
    /**
     * False when an eligible batch that expires earlier exists. The choice is still allowed —
     * the label in the worker's hand is the truth — but the screen can point at the earlier one.
     */
    fefoCompliant: z.boolean(),
    earliestBatchId: z.string().min(1),
  }),
  z.object({
    ok: z.literal(false),
    reason: BatchChoiceRejectionSchema,
    message: z.string().min(1),
  }),
]);
export type BatchChoiceResult = z.infer<typeof BatchChoiceResultSchema>;

const reject = (reason: BatchChoiceRejection, message: string): BatchChoiceResult => ({
  ok: false,
  reason,
  message,
});

/**
 * Checks the batch the worker actually confirmed. Rejects a held or blocked batch, a batch that
 * fails the website freshness rule, a batch from another product or location, and a quantity
 * larger than what is available.
 */
export function validateBatchChoice(
  batches: readonly BatchAvailability[],
  choice: BatchChoice,
  ctx: FefoContext,
): BatchChoiceResult {
  if (!Number.isInteger(choice.qty) || choice.qty <= 0) {
    return reject('invalid_quantity', 'Quantity must be a positive whole number.');
  }
  const location = FEFO_CHANNEL_LOCATION[choice.channel];
  const batch = batches.find((b) => b.batchId === choice.batchId && b.location === location);
  if (!batch) {
    return reject('batch_not_found', `Batch ${choice.batchId} has no stock in ${location}.`);
  }
  if (batch.productId !== choice.productId) {
    return reject('wrong_product', `Batch ${choice.batchId} is not this product.`);
  }

  const { classification, ineligibility } = assess(batch, choice.channel, ctx);
  const label = batch.batchCode ?? batch.batchId;
  if (ineligibility === 'held') {
    return reject('held', `Batch ${label} is on hold and cannot be used.`);
  }
  if (ineligibility === 'blocked') {
    const why =
      classification.reason === 'expired'
        ? 'has expired'
        : `has ${classification.daysRemaining} days left`;
    return reject('blocked', `Batch ${label} ${why} and is blocked from sale.`);
  }
  if (ineligibility === 'not_web_eligible') {
    return reject('not_web_eligible', `Batch ${label} is too close to expiry for the website.`);
  }
  if (choice.qty > batch.available) {
    return reject(
      'insufficient_quantity',
      `Only ${batch.available} available in batch ${label}; ${choice.qty} requested.`,
    );
  }

  const earliest = eligibleBatches(batches, choice.productId, choice.channel, ctx)[0];
  const earliestBatchId = earliest?.batch.batchId ?? batch.batchId;
  return {
    ok: true,
    stage: classification.stage,
    daysRemaining: classification.daysRemaining,
    fefoCompliant: earliest === undefined || earliest.batch.expiryDate >= batch.expiryDate,
    earliestBatchId,
  };
}

// ---------------------------------------------------------------------------------------------
// Lorry loading list support (M4)
// ---------------------------------------------------------------------------------------------

export const LoadingPrioritySchema = z.object({
  batchId: z.string().min(1),
  batchCode: z.string().min(1).optional(),
  productId: z.string().min(1),
  expiryDate: IsoDateStringSchema,
  available: z.number().int().nonnegative(),
  stage: ExpiryStageSchema,
  daysRemaining: z.number().int(),
  /** Watch-stage batches are marked "sell first" on the loading list. */
  sellFirst: z.boolean(),
  /** False for held, blocked or empty batches: they must not be loaded. */
  loadable: z.boolean(),
});
export type LoadingPriority = z.infer<typeof LoadingPrioritySchema>;

/**
 * STORE batches for the given products in FEFO order, each marked loadable or not and, for the
 * watch stage, "sell first". M4 builds the lorry loading list from this.
 */
export function loadingPriorities(
  batches: readonly BatchAvailability[],
  productIds: readonly string[],
  ctx: FefoContext,
): LoadingPriority[] {
  const wanted = new Set(productIds);
  return batches
    .filter((b) => wanted.has(b.productId) && b.location === 'STORE')
    .sort(fefoOrder)
    .map((batch) => {
      const { classification, ineligibility } = assess(batch, 'lorry_loading', ctx);
      return {
        batchId: batch.batchId,
        ...(batch.batchCode !== undefined ? { batchCode: batch.batchCode } : {}),
        productId: batch.productId,
        expiryDate: batch.expiryDate,
        available: batch.available,
        stage: classification.stage,
        daysRemaining: classification.daysRemaining,
        sellFirst: ineligibility === null && classification.stage === 'watch',
        loadable: ineligibility === null,
      };
    });
}
