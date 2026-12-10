import { z } from 'zod';
import { MoneySchema } from './money';

/**
 * M8 (A8) — a problem with a DELIVERED website order: the customer's return, the food way.
 *
 * Policies page: report within 48 hours with photos. For food, the item usually does not come
 * back (it cannot be sold again); the owner records what was wrong and settles it with either
 * a refund or a free replacement. The card refund itself is still made in PayHere (M6) or by
 * bank transfer for COD: this records it against the order, it does not move money or change
 * the order's payment status.
 */
export const PROBLEM_REASONS = ['damaged', 'wrong_item', 'missing', 'expired', 'other'] as const;
export const ProblemReasonSchema = z.enum(PROBLEM_REASONS);
export type ProblemReason = z.infer<typeof ProblemReasonSchema>;

export const PROBLEM_REASON_LABELS: Record<ProblemReason, string> = {
  damaged: 'Damaged',
  wrong_item: 'Wrong item',
  missing: 'Missing',
  expired: 'Past its expiry date',
  other: 'Other',
};

export const PROBLEM_RESOLUTIONS = ['refund', 'replacement'] as const;
export const ProblemResolutionSchema = z.enum(PROBLEM_RESOLUTIONS);
export type ProblemResolution = z.infer<typeof ProblemResolutionSchema>;

/** open = recorded, not yet settled; done = refunded, or the replacement was sent. */
export const PROBLEM_STATUSES = ['open', 'done'] as const;
export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];

export const PROBLEM_NOTE_MAX = 500;

/** One affected line of the order, and how many of its units. */
export const ProblemLineInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.coerce.number().int().positive('Enter how many'),
});

export const WebOrderProblemCreateSchema = z
  .object({
    reason: ProblemReasonSchema,
    lines: z.array(ProblemLineInputSchema).min(1, 'Choose at least one item'),
    note: z
      .string()
      .trim()
      .max(PROBLEM_NOTE_MAX, `Keep the note to ${PROBLEM_NOTE_MAX} characters`)
      .optional()
      .transform((v) => (v ? v : undefined)),
    resolution: ProblemResolutionSchema,
    /** Required for a refund, not allowed for a replacement. */
    refundAmount: z.coerce.number().positive('Enter the refund amount').optional(),
  })
  .superRefine((v, ctx) => {
    if (v.resolution === 'refund' && v.refundAmount === undefined) {
      ctx.addIssue({ code: 'custom', path: ['refundAmount'], message: 'Enter the refund amount' });
    }
    if (v.resolution === 'replacement' && v.refundAmount !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['refundAmount'],
        message: 'A replacement has no refund amount',
      });
    }
    if (new Set(v.lines.map((l) => l.productId)).size !== v.lines.length) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Each item only once' });
    }
  });
export type WebOrderProblemCreate = z.infer<typeof WebOrderProblemCreateSchema>;

export const WebOrderProblemDoneSchema = z.object({
  /** Bank transfer or PayHere reference for a refund; optional. */
  reference: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export type WebOrderProblemDone = z.infer<typeof WebOrderProblemDoneSchema>;

export const WebOrderProblemLineSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  quantity: z.number().int().positive(),
});

export const WebOrderProblemSchema = z.object({
  id: z.string().uuid(),
  webOrderId: z.string().uuid(),
  reason: ProblemReasonSchema,
  lines: z.array(WebOrderProblemLineSchema),
  note: z.string().nullable(),
  resolution: ProblemResolutionSchema,
  refundAmount: MoneySchema.nullable(),
  status: z.enum(PROBLEM_STATUSES),
  reference: z.string().nullable(),
  createdAt: z.coerce.date(),
  doneAt: z.coerce.date().nullable(),
});
export type WebOrderProblem = z.infer<typeof WebOrderProblemSchema>;

export const WebOrderProblemListSchema = z.array(WebOrderProblemSchema);

/**
 * What the CUSTOMER sees about their own reported problems on the tracking page (W7), by the
 * private tracking token. Leaves out the owner's note, the refund reference and who recorded it.
 */
export const CustomerProblemSchema = z.object({
  reason: ProblemReasonSchema,
  lines: z.array(WebOrderProblemLineSchema.pick({ productName: true, quantity: true })),
  resolution: ProblemResolutionSchema,
  refundAmount: MoneySchema.nullable(),
  status: z.enum(PROBLEM_STATUSES),
  createdAt: z.coerce.date(),
});
export type CustomerProblem = z.infer<typeof CustomerProblemSchema>;
export const CustomerProblemListSchema = z.array(CustomerProblemSchema);
