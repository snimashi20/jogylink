import { z } from 'zod';
import { businessDay } from './business-day';
import { ExpiryStageSchema, type ExpiryStage } from './sale';
import { SETTING_DEFINITIONS } from './setting';

/**
 * M3 — the expiry classifier.
 *
 * A batch's stage is COMPUTED, never stored as truth: it changes every day, so it is derived from
 * the batch's expiry date, the policy and today's date in Sri Lanka. Everything here is pure and
 * free of I/O so the offline POS runs exactly the same rules as the server.
 *
 * Stages reuse M5's `ExpiryStageSchema` (already shown on the POS and on the C5 product row):
 *
 *   safe     (Green,  "● Safe")     days >= greenMinDays   (46+)   normal selling, website allowed
 *   watch    (Yellow, "△ Watch")    days >= yellowMinDays  (22-45) sell first on the lorry list
 *   act_now  (Orange, "▲ Act now")  days >= orangeMinDays  (8-21)  alert: discount or return
 *   blocked  (Red,    "✖ Blocked")  anything lower (7 or fewer, or expired), a held batch, or
 *                                   stock in a non-sellable location. Cannot be sold, loaded or
 *                                   shown on the website.
 *
 * The thresholds cover every whole day with no gap (day 7 is blocked, day 8 is act_now).
 */

// ---------------------------------------------------------------------------------------------
// Stock locations
// ---------------------------------------------------------------------------------------------

/**
 * The five stock locations (Revised Solution Design V2 names; LORRY replaces the older VAN).
 * TODO(M4): contract needed — M4 owns the stock table and its location enum. When M4 freezes
 * that contract, re-export it from here instead of defining it.
 */
export const STOCK_LOCATIONS = [
  'STORE',
  'LORRY',
  'LORRY-QUARANTINE',
  'QUARANTINE',
  'DISPOSED',
] as const;
export const StockLocationSchema = z.enum(STOCK_LOCATIONS);
export type StockLocation = z.infer<typeof StockLocationSchema>;

/** Only these two hold stock that may be sold. Returned goods never re-enter them. */
export const SELLABLE_LOCATIONS: readonly StockLocation[] = ['STORE', 'LORRY'];

export function isSellableLocation(location: StockLocation): boolean {
  return SELLABLE_LOCATIONS.includes(location);
}

// ---------------------------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------------------------

/** The three thresholds, in whole days remaining. Below `orangeMinDays` a batch is blocked. */
export const ExpiryPolicySchema = z
  .object({
    greenMinDays: z.number().int().min(1),
    yellowMinDays: z.number().int().min(1),
    orangeMinDays: z.number().int().min(1),
  })
  .refine(
    (p) => p.greenMinDays > p.yellowMinDays && p.yellowMinDays > p.orangeMinDays,
    'Expiry stages must go green > yellow > orange',
  );
export type ExpiryPolicy = z.infer<typeof ExpiryPolicySchema>;

/** The system defaults, taken from M1's settings so the two can never disagree. */
export const DEFAULT_EXPIRY_POLICY: ExpiryPolicy = {
  greenMinDays: SETTING_DEFINITIONS.expiry_green_min_days.default,
  yellowMinDays: SETTING_DEFINITIONS.expiry_yellow_min_days.default,
  orangeMinDays: SETTING_DEFINITIONS.expiry_orange_min_days.default,
};

/**
 * A per-product override (shorter shelf-life products get lower thresholds after review).
 * A null or missing field means "use the system setting".
 */
export const ExpiryPolicyOverrideSchema = z.object({
  greenMinDays: z.number().int().min(1).nullable().optional(),
  yellowMinDays: z.number().int().min(1).nullable().optional(),
  orangeMinDays: z.number().int().min(1).nullable().optional(),
});
export type ExpiryPolicyOverride = z.infer<typeof ExpiryPolicyOverrideSchema>;

/**
 * The policy that applies to one product: the global policy with any per-product fields laid
 * over it. Throws a RangeError when the result is out of order, because a broken policy would
 * make a batch two stages at once — that must fail loudly, never classify silently.
 */
export function resolveExpiryPolicy(
  global: ExpiryPolicy,
  override?: ExpiryPolicyOverride | null,
): ExpiryPolicy {
  const resolved: ExpiryPolicy = {
    greenMinDays: override?.greenMinDays ?? global.greenMinDays,
    yellowMinDays: override?.yellowMinDays ?? global.yellowMinDays,
    orangeMinDays: override?.orangeMinDays ?? global.orangeMinDays,
  };
  if (!ExpiryPolicySchema.safeParse(resolved).success) {
    throw new RangeError(
      `Expiry policy must go green > yellow > orange >= 1 (got ${resolved.greenMinDays} > ` +
        `${resolved.yellowMinDays} > ${resolved.orangeMinDays})`,
    );
  }
  return resolved;
}

// ---------------------------------------------------------------------------------------------
// Days remaining
// ---------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function parseDay(value: string, label: string): number {
  const time = ISO_DAY.test(value) ? Date.parse(`${value}T00:00:00.000Z`) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new RangeError(
      `${label} must be a real calendar date in YYYY-MM-DD form (got "${value}")`,
    );
  }
  return time;
}

/**
 * Today's date for expiry purposes: the calendar day in Sri Lanka (Asia/Colombo), not UTC.
 * At 23:30 UTC it is already 05:00 the next morning in Colombo, and that is the day that counts.
 */
export function expiryToday(now: Date = new Date()): string {
  return businessDay(now);
}

/**
 * Whole calendar days from `today` until `expiryDate`, both `YYYY-MM-DD` local dates.
 * 0 means it expires today; a negative number means it has already expired.
 */
export function daysRemaining(expiryDate: string, today: string): number {
  return Math.round((parseDay(expiryDate, 'expiryDate') - parseDay(today, 'today')) / DAY_MS);
}

// ---------------------------------------------------------------------------------------------
// Classifier
// ---------------------------------------------------------------------------------------------

/**
 * Why a batch is blocked. Explicit codes, so near-expiry stock is never mislabelled "expired".
 *   held                  — the batch carries a hold / recall flag
 *   non_sellable_location — the stock sits in quarantine or has been disposed of
 *   expired               — the expiry date has passed
 *   near_expiry           — not yet expired, but inside the blocked window (7 days or fewer)
 */
export const EXPIRY_BLOCK_REASONS = [
  'held',
  'non_sellable_location',
  'expired',
  'near_expiry',
] as const;
export const ExpiryBlockReasonSchema = z.enum(EXPIRY_BLOCK_REASONS);
export type ExpiryBlockReason = z.infer<typeof ExpiryBlockReasonSchema>;

export const ExpiryClassificationSchema = z.object({
  stage: ExpiryStageSchema,
  daysRemaining: z.number().int(),
  /** Set only when the stage is `blocked`. */
  reason: ExpiryBlockReasonSchema.nullable(),
});
export type ExpiryClassification = z.infer<typeof ExpiryClassificationSchema>;

export interface ClassifyInput {
  /** `YYYY-MM-DD`, the date printed on the batch. */
  expiryDate: string;
  /** `YYYY-MM-DD` in Asia/Colombo — use `expiryToday()`. */
  today: string;
  policy: ExpiryPolicy;
  /** Hold / recall flag on the batch (M2). */
  held?: boolean;
  /** Where the stock is. Omit to classify the batch itself, regardless of location. */
  location?: StockLocation;
}

/**
 * Classifies one batch (or one batch in one location). Rules, in order:
 *   held → blocked (held); non-sellable location → blocked (non_sellable_location);
 *   days < 0 → blocked (expired); days < orange → blocked (near_expiry);
 *   days < yellow → act_now; days < green → watch; otherwise safe.
 */
export function classify(input: ClassifyInput): ExpiryClassification {
  const days = daysRemaining(input.expiryDate, input.today);
  const { greenMinDays, yellowMinDays, orangeMinDays } = input.policy;
  const blocked = (reason: ExpiryBlockReason): ExpiryClassification => ({
    stage: 'blocked',
    daysRemaining: days,
    reason,
  });

  if (input.held) return blocked('held');
  if (input.location !== undefined && !isSellableLocation(input.location)) {
    return blocked('non_sellable_location');
  }
  if (days < 0) return blocked('expired');
  if (days < orangeMinDays) return blocked('near_expiry');

  let stage: ExpiryStage = 'safe';
  if (days < yellowMinDays) stage = 'act_now';
  else if (days < greenMinDays) stage = 'watch';
  return { stage, daysRemaining: days, reason: null };
}

/** Most urgent first: blocked → act_now → watch → safe. Lower number = more urgent. */
export const EXPIRY_STAGE_URGENCY: Readonly<Record<ExpiryStage, number>> = {
  blocked: 0,
  act_now: 1,
  watch: 2,
  safe: 3,
};

/** Sort comparator: more urgent stage first. */
export function compareStageUrgency(a: ExpiryStage, b: ExpiryStage): number {
  return EXPIRY_STAGE_URGENCY[a] - EXPIRY_STAGE_URGENCY[b];
}

/** True when `next` is a more urgent stage than `previous` (e.g. watch → act_now). */
export function isWorseStage(previous: ExpiryStage, next: ExpiryStage): boolean {
  return EXPIRY_STAGE_URGENCY[next] < EXPIRY_STAGE_URGENCY[previous];
}

// ---------------------------------------------------------------------------------------------
// Website freshness
// ---------------------------------------------------------------------------------------------

/**
 * A website customer must receive stock they can still use: the batch must be `safe` AND have at
 * least `transitDays + minCustomerUseDays` left. Both numbers are the owner's to set.
 */
export const WebFreshnessRuleSchema = z.object({
  transitDays: z.number().int().min(0),
  minCustomerUseDays: z.number().int().min(0),
});
export type WebFreshnessRule = z.infer<typeof WebFreshnessRuleSchema>;

/**
 * PLACEHOLDER values until the owner decides.
 * TODO(M1): contract needed — add `web_transit_days` and `web_min_customer_use_days` to
 * SETTING_DEFINITIONS so the owner can change them; read them from settings, not from here.
 */
export const PLACEHOLDER_WEB_FRESHNESS_RULE: WebFreshnessRule = {
  transitDays: 3,
  minCustomerUseDays: 30,
};

export interface WebEligibilityInput {
  classification: ExpiryClassification;
  location: StockLocation;
  rule: WebFreshnessRule;
}

/** Website stock comes only from the STORE, only `safe` batches, and only with enough days left. */
export function isWebEligible(input: WebEligibilityInput): boolean {
  return (
    input.location === 'STORE' &&
    input.classification.stage === 'safe' &&
    input.classification.daysRemaining >= input.rule.transitDays + input.rule.minCustomerUseDays
  );
}
