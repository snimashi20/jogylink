import { z } from 'zod';
import { MoneySchema } from './money';

/**
 * M8 CRM — website customers (owner only).
 *
 * There is no customer account table yet (customer accounts are proposed, M8 with M1), so a
 * customer is everyone who ordered with the same mobile number. Name, city and email are taken
 * from that customer's most recent order.
 *
 * Only orders that are a sale count: not cancelled or returned, and a card order only once paid.
 * The delivery charge is left out of "spent", the same as the channel report.
 */
export const WebCustomerSchema = z.object({
  /** Mobile number in local form, 07XXXXXXXX. */
  phone: z.string(),
  name: z.string(),
  city: z.string(),
  email: z.string().nullable(),
  orders: z.number().int().positive(),
  totalSpent: MoneySchema,
  firstOrderAt: z.coerce.date(),
  lastOrderAt: z.coerce.date(),
  /** Ordered more than once: the retention signal the CRM section of the report asks for. */
  repeat: z.boolean(),
});
export type WebCustomer = z.infer<typeof WebCustomerSchema>;

export const WebCustomerListResponseSchema = z.object({
  /** Newest last order first. */
  customers: z.array(WebCustomerSchema),
  totalCustomers: z.number().int().nonnegative(),
  repeatCustomers: z.number().int().nonnegative(),
  /** repeatCustomers / totalCustomers, 0-100, one decimal. */
  repeatRatePercent: z.number(),
  /** Average goods value per customer. */
  averageSpent: MoneySchema,
});
export type WebCustomerListResponse = z.infer<typeof WebCustomerListResponseSchema>;
