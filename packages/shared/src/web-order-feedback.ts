import { z } from 'zod';
import { TrackingTokenSchema, WebOrderNumberSchema } from './web-order';

/**
 * M8 CRM — customer feedback on a delivered website order.
 *
 * Given from the private tracking link (the token proves it is the customer's own order), once
 * the order is delivered, once per order. No login.
 */
export const FEEDBACK_COMMENT_MAX = 500;

export const FeedbackRatingSchema = z.coerce
  .number({ message: 'Choose 1 to 5 stars' })
  .int('Choose 1 to 5 stars')
  .min(1, 'Choose 1 to 5 stars')
  .max(5, 'Choose 1 to 5 stars');

export const WebOrderFeedbackCreateSchema = z.object({
  token: TrackingTokenSchema,
  rating: FeedbackRatingSchema,
  comment: z
    .string()
    .trim()
    .max(FEEDBACK_COMMENT_MAX, `Keep it to ${FEEDBACK_COMMENT_MAX} characters`)
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export type WebOrderFeedbackCreate = z.infer<typeof WebOrderFeedbackCreateSchema>;

export const WebOrderFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  createdAt: z.coerce.date(),
});
export type WebOrderFeedback = z.infer<typeof WebOrderFeedbackSchema>;

/** What the tracking page needs: whether the customer can rate now, and what they gave. */
export const WebOrderFeedbackStateSchema = z.object({
  canGiveFeedback: z.boolean(),
  feedback: WebOrderFeedbackSchema.nullable(),
});
export type WebOrderFeedbackState = z.infer<typeof WebOrderFeedbackStateSchema>;

/** The owner's view (Customers page). */
export const FeedbackListItemSchema = WebOrderFeedbackSchema.extend({
  orderNumber: WebOrderNumberSchema,
  customerName: z.string(),
  phone: z.string(),
});
export type FeedbackListItem = z.infer<typeof FeedbackListItemSchema>;

export const FeedbackSummaryResponseSchema = z.object({
  /** Average of all ratings, one decimal; 0 when there are none. */
  averageRating: z.number(),
  ratedOrders: z.number().int().nonnegative(),
  /** Delivered orders: the share that was rated is the response rate. */
  deliveredOrders: z.number().int().nonnegative(),
  /** How many ratings of each star, index 0 = 1 star. */
  starCounts: z.array(z.number().int().nonnegative()).length(5),
  /** Newest first, at most 50. */
  recent: z.array(FeedbackListItemSchema),
});
export type FeedbackSummaryResponse = z.infer<typeof FeedbackSummaryResponseSchema>;
