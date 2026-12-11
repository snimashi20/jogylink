import { z } from 'zod';
import { MoneySchema, type Cents } from './money';
import { UnitTypeSchema, type UnitType } from './product';

/**
 * M7 — Returns, Partial Returns & Supplier Claims (POS return screens, admin A10 & Claims).
 *
 * ## Unit and price conventions
 *  - `piece` products: `wholesalePrice` is the wholesale price of ONE WHOLE PACK.
 *      • Whole return (`isPartial: false`): `quantityReturned` counts whole packs (>= 1).
 *      • Partial return (`isPartial: true`): `quantityReturned` counts loose pieces remaining from
 *        an opened pack (`1 <= quantityReturned < unitsPerPack`, with `unitsPerPack >= 2`).
 *        Note: `unitsPerPack` is supplied per return temporarily until M1 adds it to `product`.
 *  - `weight` products: `wholesalePrice` is the wholesale price per 1 kg (1,000 g).
 *      • `quantityReturned` is always integer grams (>= 1).
 *
 * ## Two money figures — never confuse them
 *  - Shop credit (`creditAmount` / `creditCents`): credited to the shop at WHOLESALE price (or the
 *    linked original sale line's unit price) and posted to M6's `credit_entry` ledger.
 *  - Supplier claim value (`claimCost` / `totalClaimedCost`): claimed from the supplier at BATCH
 *    PURCHASE COST (`unitCostSnapshot`). Until M2's `batch` table supplies purchase costs, claims
 *    fall back to the credit amount and mark `isCostEstimated = true`.
 */

// ---------- Enums & shared field rules ----------

export const RETURN_REASONS = ['expired', 'damaged', 'quality', 'other'] as const;
export const ReturnReasonSchema = z.enum(RETURN_REASONS);
export type ReturnReason = z.infer<typeof ReturnReasonSchema>;

/**
 * Returns not yet grouped onto a supplier claim simply have `claimId = null` (no redundant
 * `pending` status). Once created, a claim starts in `claimed` and resolves to one of three final
 * outcomes (`recovered`, `partial`, `rejected`).
 */
export const CLAIM_STATUSES = ['claimed', 'recovered', 'partial', 'rejected'] as const;
export const ClaimStatusSchema = z.enum(CLAIM_STATUSES);
export type ClaimStatus = z.infer<typeof ClaimStatusSchema>;

export const CLAIM_TRIGGER_REASONS = ['value', 'age', 'manual'] as const;
export const ClaimTriggerReasonSchema = z.enum(CLAIM_TRIGGER_REASONS);
export type ClaimTriggerReason = z.infer<typeof ClaimTriggerReasonSchema>;

export const Sha256HexSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{64}$/, 'Photo digest must be a 64-character lowercase hex SHA-256 hash');

// ---------- Pure integer pro-rata calculator ----------

const GRAMS_PER_KG = 1_000;

function assertPositiveInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive whole number, got ${value}`);
  }
}

function assertNonNegativeInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative whole number, got ${value}`);
  }
}

/**
 * Pure integer half-up division: rounds `numerator / denominator` to the nearest integer, with
 * exact `.5` ties rounded up — matching `pricing.ts` with zero floating-point division.
 */
export function divRoundHalfUp(numerator: number, denominator: number): Cents {
  assertNonNegativeInt(numerator, 'numerator');
  assertPositiveInt(denominator, 'denominator');
  return Math.floor((numerator * 2 + denominator) / (2 * denominator));
}

export interface ReturnCreditCalcInput {
  returnUnit: UnitType;
  /** Whole packs (`piece` + `!isPartial`), loose pieces (`piece` + `isPartial`), or grams (`weight`). */
  quantityReturned: number;
  isPartial: boolean;
  /** Required when `returnUnit === 'piece'` and `isPartial === true`; must be null/omitted otherwise. */
  unitsPerPack?: number | null;
  /** Current product wholesale price in cents (per pack for `piece`, per 1 kg for `weight`). */
  wholesalePriceCents: Cents;
  /** Unit price in cents from the original `sale_line`, when the return is linked to a past bill. */
  saleUnitPriceCents?: Cents | null;
}

/**
 * Computes the pro-rata shop credit in integer cents.
 * Prefers the original sale line unit price when supplied so price changes never over- or
 * under-credit a shop for stock it bought earlier.
 */
export function calculateReturnCreditCents(input: ReturnCreditCalcInput): Cents {
  assertPositiveInt(input.quantityReturned, 'quantityReturned');
  assertPositiveInt(input.wholesalePriceCents, 'wholesalePriceCents');
  if (input.saleUnitPriceCents != null) {
    assertPositiveInt(input.saleUnitPriceCents, 'saleUnitPriceCents');
  }

  const basisPriceCents = input.saleUnitPriceCents ?? input.wholesalePriceCents;

  if (input.returnUnit === 'weight') {
    if (input.unitsPerPack != null) {
      throw new RangeError('unitsPerPack does not apply to weight returns');
    }
    return divRoundHalfUp(input.quantityReturned * basisPriceCents, GRAMS_PER_KG);
  }

  // returnUnit === 'piece'
  if (!input.isPartial) {
    if (input.unitsPerPack != null) {
      throw new RangeError('unitsPerPack must be omitted for whole-pack returns');
    }
    return input.quantityReturned * basisPriceCents;
  }

  if (
    input.unitsPerPack == null ||
    !Number.isInteger(input.unitsPerPack) ||
    input.unitsPerPack < 2
  ) {
    throw new RangeError('Partial pack returns require an integer unitsPerPack of at least 2');
  }
  if (input.quantityReturned >= input.unitsPerPack) {
    throw new RangeError(
      `Partial pack quantity (${input.quantityReturned}) must be less than unitsPerPack (${input.unitsPerPack}); record whole packs separately`,
    );
  }

  return divRoundHalfUp(input.quantityReturned * basisPriceCents, input.unitsPerPack);
}

export interface ClaimCostCalcInput {
  returnUnit: UnitType;
  quantityReturned: number;
  isPartial: boolean;
  unitsPerPack?: number | null;
  /** Batch purchase cost in cents (per pack or per 1 kg), when M2 batch data is available. */
  batchUnitCostCents?: Cents | null;
  /** Shop wholesale credit in cents, used as a labelled fallback estimate when batch cost is null. */
  fallbackCreditCents: Cents;
}

export function calculateClaimLineCost(input: ClaimCostCalcInput): {
  costCents: Cents;
  isCostEstimated: boolean;
} {
  assertPositiveInt(input.fallbackCreditCents, 'fallbackCreditCents');
  if (input.batchUnitCostCents == null) {
    return { costCents: input.fallbackCreditCents, isCostEstimated: true };
  }
  assertPositiveInt(input.batchUnitCostCents, 'batchUnitCostCents');
  const costCents = calculateReturnCreditCents({
    returnUnit: input.returnUnit,
    quantityReturned: input.quantityReturned,
    isPartial: input.isPartial,
    unitsPerPack: input.unitsPerPack,
    wholesalePriceCents: input.batchUnitCostCents,
  });
  return { costCents, isCostEstimated: false };
}

// ---------- Supplier claim trigger evaluation (all money in integer cents) ----------

export interface ClaimTriggerCheckInput {
  /** Sum of claimable cost across ungrouped returns for one supplier, in integer cents. */
  totalClaimCostCents: Cents;
  /** Age in whole days of the oldest ungrouped return for this supplier. */
  oldestReturnDays: number;
  /** `claim_value_trigger` setting converted once from rupees via `toCents(...)`. */
  valueTriggerCents: Cents;
  /** `claim_age_trigger_days` setting in whole days. */
  ageTriggerDays: number;
}

export interface ClaimTriggerEvaluation {
  triggered: boolean;
  reasons: ('value' | 'age')[];
  primaryReason: 'value' | 'age' | null;
}

export function evaluateClaimTrigger(input: ClaimTriggerCheckInput): ClaimTriggerEvaluation {
  assertNonNegativeInt(input.totalClaimCostCents, 'totalClaimCostCents');
  assertNonNegativeInt(input.oldestReturnDays, 'oldestReturnDays');
  assertNonNegativeInt(input.valueTriggerCents, 'valueTriggerCents');
  assertPositiveInt(input.ageTriggerDays, 'ageTriggerDays');

  const reasons: ('value' | 'age')[] = [];
  if (input.totalClaimCostCents >= input.valueTriggerCents) reasons.push('value');
  if (input.oldestReturnDays >= input.ageTriggerDays) reasons.push('age');

  return {
    triggered: reasons.length > 0,
    reasons,
    primaryReason: reasons[0] ?? null,
  };
}

// ---------- POS /sync payload (integer cents on this endpoint, per docs/sync.md) ----------

/**
 * Payload carried inside M6's `POST /api/sync` event (`type: 'return'`, `v: 2`).
 *
 *  - `supplierId` is NEVER sent by the device; the server derives it from the batch/product.
 *  - Original bill lines are referenced by `(saleUuid, saleLineNo)` because server `sale_line.id`
 *    is generated on the server and unknown offline.
 *  - `creditCents` is strictly positive (`> 0`) so M6's `credit_entry` ledger never receives zero.
 */
export const SyncReturnPayloadSchema = z
  .object({
    v: z.literal(2).default(2),
    uuid: z.string().uuid(),
    shopId: z.string().uuid(),
    productId: z.string().uuid(),
    batchId: z.string().uuid().nullable().optional(),
    saleUuid: z.string().uuid().nullable().optional(),
    saleLineNo: z.number().int().positive().nullable().optional(),
    returnUnit: UnitTypeSchema,
    quantityReturned: z.number().int().positive(),
    unitsPerPack: z.number().int().min(2).nullable().optional(),
    isPartial: z.boolean(),
    creditCents: z.number().int().positive(),
    reason: ReturnReasonSchema,
    note: z.string().trim().max(500).nullable().optional(),
    photoSha256: Sha256HexSchema.nullable().optional(),
    signatureReceived: z.boolean(),
    signerName: z.string().trim().min(1).max(160).nullable().optional(),
    signatureRefusedReason: z.string().trim().min(1).max(240).nullable().optional(),
    returnedAt: z.coerce.date(),
  })
  .refine((v) => (v.saleUuid == null) === (v.saleLineNo == null), {
    message: 'saleUuid and saleLineNo must be provided together or omitted together',
  })
  .refine((v) => v.reason !== 'other' || Boolean(v.note && v.note.trim().length > 0), {
    message: 'Provide a note explaining the return when reason is "other"',
  })
  .refine(
    (v) =>
      v.signatureReceived
        ? Boolean(v.signerName && v.signerName.trim()) && v.signatureRefusedReason == null
        : Boolean(v.signatureRefusedReason && v.signatureRefusedReason.trim()) &&
          v.signerName == null,
    {
      message:
        'Provide signerName when signatureReceived is true, or signatureRefusedReason when signatureReceived is false',
    },
  )
  .refine(
    (v) => {
      if (v.returnUnit === 'piece' && v.isPartial) {
        return v.unitsPerPack != null && v.unitsPerPack >= 2 && v.quantityReturned < v.unitsPerPack;
      }
      return v.unitsPerPack == null;
    },
    {
      message:
        'Partial piece returns require unitsPerPack >= 2 with quantityReturned < unitsPerPack; whole and weight returns must omit unitsPerPack',
    },
  );
export type SyncReturnPayload = z.infer<typeof SyncReturnPayloadSchema>;

// ---------- Photo upload & server-side SHA-256 verification ----------

export const PhotoUploadSignatureResponseSchema = z.object({
  cloudName: z.string().min(1),
  apiKey: z.string().min(1),
  timestamp: z.number().int().positive(),
  folder: z.string().min(1),
  publicId: z.string().min(1),
  overwrite: z.literal(false),
  signature: z.string().min(1),
});
export type PhotoUploadSignatureResponse = z.infer<typeof PhotoUploadSignatureResponseSchema>;

/**
 * Sent after the device uploads the compressed image to Cloudinary.
 * The client does NOT send a hash here: the server fetches the uploaded bytes from Cloudinary,
 * computes SHA-256 itself, and verifies it against the `photoSha256` recorded at capture time.
 */
export const AttachReturnPhotoSchema = z.object({
  publicId: z.string().trim().min(1).max(240),
  secureUrl: z.string().trim().url().max(600),
});
export type AttachReturnPhoto = z.infer<typeof AttachReturnPhotoSchema>;

// ---------- Admin returns & supplier claims wire schemas (rupees via MoneySchema) ----------

const PositiveMoneySchema = MoneySchema.refine((v) => v > 0, {
  message: 'Amount must be greater than zero',
});

export const ReturnResponseSchema = z.object({
  id: z.string().uuid(),
  shopId: z.string().uuid(),
  shopName: z.string(),
  productId: z.string().uuid(),
  productName: z.string(),
  batchId: z.string().uuid().nullable(),
  supplierId: z.string().uuid().nullable(),
  supplierName: z.string().nullable(),
  saleUuid: z.string().uuid().nullable(),
  saleLineNo: z.number().int().positive().nullable(),
  returnUnit: UnitTypeSchema,
  qtyReturned: z.number().int().positive(),
  unitsPerPack: z.number().int().min(2).nullable(),
  isPartial: z.boolean(),
  creditAmount: PositiveMoneySchema,
  unitCostSnapshot: MoneySchema.nullable(),
  isCostEstimated: z.boolean(),
  reason: ReturnReasonSchema,
  note: z.string().nullable(),
  photoUrl: z.string().nullable(),
  photoSha256: Sha256HexSchema.nullable(),
  signatureReceived: z.boolean(),
  signerName: z.string().nullable(),
  signatureRefusedReason: z.string().nullable(),
  /** Device clock timestamp when captured at the shop. */
  returnedAt: z.coerce.date(),
  /** Authoritative server timestamp when the event was received. */
  receivedAt: z.coerce.date(),
  claimId: z.string().uuid().nullable(),
  /**
   * `awaiting` until the owner records a result. `claimed` means a claim is open.
   * `recovered`, `partial`, and `rejected` are the owner's decision for this return.
   */
  claimStatus: z.enum(['awaiting', 'claimed', 'recovered', 'partial', 'rejected']),
  quarantineActive: z.boolean(),
});
export type ReturnResponse = z.infer<typeof ReturnResponseSchema>;

/** Parses `"true"` / `"false"` query strings accurately (unlike `z.coerce.boolean()`). */
export const BooleanQueryParamSchema = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return val;
}, z.boolean());

export const ReturnListQuerySchema = z.object({
  shopId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  reason: ReturnReasonSchema.optional(),
  awaitingClaimOnly: BooleanQueryParamSchema.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ReturnListQuery = z.infer<typeof ReturnListQuerySchema>;

export const ReturnListResponseSchema = z.object({
  items: z.array(ReturnResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type ReturnListResponse = z.infer<typeof ReturnListResponseSchema>;

export const SupplierClaimGroupSchema = z.object({
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  returnCount: z.number().int().positive(),
  totalClaimCost: PositiveMoneySchema,
  isCostEstimated: z.boolean(),
  oldestReturnAt: z.coerce.date(),
  oldestReturnDays: z.number().int().nonnegative(),
  triggered: z.boolean(),
  triggerReasons: z.array(z.enum(['value', 'age'])),
  returnIds: z.array(z.string().uuid()).min(1),
});
export type SupplierClaimGroup = z.infer<typeof SupplierClaimGroupSchema>;

export const SupplierClaimGroupsOverviewSchema = z.object({
  groups: z.array(SupplierClaimGroupSchema),
  /** Returns with `claimId = null` that have no `supplierId` yet (waiting for M2 batch/supplier data). */
  unlinkedReturnCount: z.number().int().nonnegative(),
  unlinkedClaimCost: MoneySchema,
});
export type SupplierClaimGroupsOverview = z.infer<typeof SupplierClaimGroupsOverviewSchema>;

export const CreateSupplierClaimSchema = z.object({
  supplierId: z.string().uuid(),
  returnIds: z
    .array(z.string().uuid())
    .min(1, 'Select at least one return to include in the claim')
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Duplicate return IDs are not allowed',
    }),
  triggerReason: ClaimTriggerReasonSchema.default('manual'),
  note: z.string().trim().max(500).nullable().optional(),
});
export type CreateSupplierClaim = z.infer<typeof CreateSupplierClaimSchema>;

export const ResolveSupplierClaimSchema = z
  .object({
    status: z.enum(['recovered', 'partial', 'rejected']),
    /** Required in rupees: 0 for rejected, full amount for recovered, strictly between for partial. */
    recoveredAmount: MoneySchema,
    outcomeNote: z.string().trim().min(1, 'Record a brief note from the supplier call').max(500),
  })
  .refine((v) => v.status !== 'rejected' || v.recoveredAmount === 0, {
    message: 'Rejected claims must have a recoveredAmount of 0',
  })
  .refine((v) => v.status === 'rejected' || v.recoveredAmount > 0, {
    message: 'Recovered and partial claims must have a recoveredAmount greater than 0',
  });
export type ResolveSupplierClaim = z.infer<typeof ResolveSupplierClaimSchema>;

export const SupplierClaimResponseSchema = z.object({
  id: z.string().uuid(),
  supplierId: z.string().uuid(),
  supplierName: z.string().nullable(),
  status: ClaimStatusSchema,
  totalClaimedCost: PositiveMoneySchema,
  isCostEstimated: z.boolean(),
  recoveredAmount: MoneySchema,
  lossAmount: MoneySchema,
  triggerReason: ClaimTriggerReasonSchema.nullable(),
  outcomeNote: z.string().nullable(),
  claimedAt: z.coerce.date(),
  resolvedAt: z.coerce.date().nullable(),
  returnCount: z.number().int().positive(),
});
export type SupplierClaimResponse = z.infer<typeof SupplierClaimResponseSchema>;
