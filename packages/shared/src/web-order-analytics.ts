import { z } from 'zod';
import { MoneySchema } from './money';

/**
 * M8 dashboard widget and report query (work-division: "New website orders" and
 * "Profit split by channel"). Both take the same ?from=YYYY-MM-DD&to=YYYY-MM-DD range as M5's.
 *
 * Which website orders count as a sale: every order placed in the range EXCEPT
 *   - cancelled or returned orders (no sale happened), and
 *   - card orders whose payment is still pending or failed (the money never arrived).
 * The delivery charge is left out: it pays the courier, it is not sweets revenue.
 */
export const WEB_ORDER_STATUSES_NOT_SOLD = ['cancelled', 'returned'] as const;
export const CARD_PAYMENT_STATUSES_NOT_PAID = ['pending', 'failed'] as const;

export const WebOrderSummaryResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** Orders placed in the range that count as a sale (rule above). */
  ordersInRange: z.number().int().nonnegative(),
  /** Their goods value (subtotal, no delivery charge). */
  valueInRange: MoneySchema,
  codOrders: z.number().int().nonnegative(),
  cardOrders: z.number().int().nonnegative(),
  /**
   * Orders in status "new", whatever the range: the owner still has to confirm them.
   * Unpaid card orders are left out; there is nothing to confirm until the payment arrives.
   */
  awaitingConfirmation: z.number().int().nonnegative(),
});
export type WebOrderSummaryResponse = z.infer<typeof WebOrderSummaryResponseSchema>;

export const SALES_CHANNELS = ['shops', 'website'] as const;
export const SalesChannelSchema = z.enum(SALES_CHANNELS);
export type SalesChannel = z.infer<typeof SalesChannelSchema>;

export const ChannelProfitRowSchema = z.object({
  channel: SalesChannelSchema,
  /** POS sales (shops) or website orders. */
  transactions: z.number().int().nonnegative(),
  unitsSold: z.number().int().nonnegative(),
  revenue: MoneySchema,
  estimatedCost: MoneySchema,
  /** Can be negative, so it is a plain number and not MoneySchema. */
  grossProfit: z.number(),
  marginPercent: z.number(),
  /** Share of all revenue in the range, 0-100. */
  revenueSharePercent: z.number(),
  /**
   * Website lines whose product has no received batch yet, so no purchase price is known.
   * Their cost is NOT counted, which makes the profit look higher than it is; the report says so.
   */
  linesWithoutCost: z.number().int().nonnegative(),
});
export type ChannelProfitRow = z.infer<typeof ChannelProfitRowSchema>;

export const ChannelProfitReportResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(ChannelProfitRowSchema),
  totalRevenue: MoneySchema,
  totalGrossProfit: z.number(),
});
export type ChannelProfitReportResponse = z.infer<typeof ChannelProfitReportResponseSchema>;
