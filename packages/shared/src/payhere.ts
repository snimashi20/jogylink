import { z } from 'zod';
import { MoneySchema, type Cents } from './money';
import { PaymentStatusSchema, type PaymentStatus } from './web-order';

/**
 * PayHere (M6) — the contract for Sri Lanka's card gateway.
 *
 * Two halves, and they are not symmetrical:
 *
 * 1. **Checkout.** The server builds a set of form fields, including a `hash` that covers the
 *    amount, and the customer's browser POSTs them to PayHere. The hash is what stops a customer
 *    editing the price in the form before it is submitted, so it must be built on the server —
 *    PayHere's own documentation says so, because generating it in the browser would ship the
 *    merchant secret to the browser.
 * 2. **Notification.** PayHere POSTs the result server-to-server to `notify_url`, signed with
 *    `md5sig`. This is the ONLY trustworthy source of payment status: PayHere passes no status
 *    parameters to `return_url`, so the page the customer lands on must read our own database.
 *
 * ## The strings are the contract
 *
 * `md5sig` is an MD5 over the *concatenated text* of the fields as PayHere sent them. So the
 * notification schema below keeps every signed field as the **raw string** it arrived as, and
 * never coerces it to a number. Parsing `"1000.00"` to `1000` and formatting it again would
 * reproduce the same text today and a different one the first time PayHere sends three decimals
 * or a currency with none — and the failure would look like a forged signature. Numbers are
 * derived afterwards, by the helpers at the bottom, once the signature has already been checked.
 *
 * Reference: https://support.payhere.lk/api-&-mobile-sdk/checkout-api (read 2026-12-06).
 */

/** Where the browser POSTs the checkout form. The live host must include `www` (error PH-0022). */
export const PAYHERE_CHECKOUT_URLS = {
  sandbox: 'https://sandbox.payhere.lk/pay/checkout',
  live: 'https://www.payhere.lk/pay/checkout',
} as const;

export const PayHereModeSchema = z.enum(['sandbox', 'live']);
export type PayHereMode = z.infer<typeof PayHereModeSchema>;

/**
 * `status_code` on the notification.
 *
 * Only `2` means the customer's money was taken. The negatives are three different endings and
 * the owner needs to tell them apart: a cancelled payment is a customer who changed their mind,
 * a failed one may be a card problem worth a second attempt, and a chargeback is money taken
 * back after the fact — a dispute, not a refund we chose to give.
 */
export const PAYHERE_STATUS = {
  success: 2,
  pending: 0,
  canceled: -1,
  failed: -2,
  chargedback: -3,
} as const;

export const PAYHERE_STATUS_MEANINGS: Record<number, string> = {
  2: 'success',
  0: 'pending',
  [-1]: 'canceled',
  [-2]: 'failed',
  [-3]: 'chargedback',
};

/** The currencies this integration accepts. PayHere's checkout form takes LKR or USD. */
export const PayHereCurrencySchema = z.enum(['LKR', 'USD']);
export type PayHereCurrency = z.infer<typeof PayHereCurrencySchema>;

/**
 * What PayHere POSTs to `notify_url`, as `application/x-www-form-urlencoded`.
 *
 * Field names are PayHere's, spelled exactly as they arrive, so this schema can be read against
 * their documentation without translating anything. Every signed field stays a string — see the
 * note at the top of this file.
 */
export const PayHereNotificationSchema = z.object({
  merchant_id: z.string().min(1).max(64),
  /** Our `order_number`, echoed back unchanged. */
  order_id: z.string().min(1).max(100),
  /** PayHere's own id for the payment. The reference to quote in a support ticket. */
  payment_id: z.string().min(1).max(64),
  /** What PayHere actually charged, as text. Signed, so never re-formatted before verifying. */
  payhere_amount: z.string().min(1).max(32),
  payhere_currency: z.string().min(1).max(8),
  /** Signed, so kept as text: `"2"`, `"-3"`. Read it with `payHereStatusCode()`. */
  status_code: z.string().min(1).max(8),
  md5sig: z.string().min(1).max(64),
  /** Card, bank, wallet — PayHere's description of how it was paid. */
  method: z.string().max(64).optional(),
  status_message: z.string().max(500).optional(),
  custom_1: z.string().max(500).optional(),
  custom_2: z.string().max(500).optional(),
  /** Sent only for VISA and MasterCard. Already masked by PayHere, e.g. `************1292`. */
  card_no: z.string().max(32).optional(),
  card_holder_name: z.string().max(120).optional(),
  card_expiry: z.string().max(16).optional(),
});
export type PayHereNotification = z.infer<typeof PayHereNotificationSchema>;

/** The fields `md5sig` is computed over, in PayHere's order. */
export const PAYHERE_SIGNED_FIELDS = [
  'merchant_id',
  'order_id',
  'payhere_amount',
  'payhere_currency',
  'status_code',
] as const satisfies readonly (keyof PayHereNotification)[];

/**
 * The complete form the browser must POST to PayHere.
 *
 * Returned to the web app rather than rendered here: the admin and shop front-ends are Next.js
 * and M8 owns the checkout page. This keeps the merchant secret on the server while leaving the
 * markup to whoever owns the screen.
 */
export const PayHereCheckoutFormSchema = z.object({
  /** PAYHERE_CHECKOUT_URLS for the configured mode. */
  actionUrl: z.string().url(),
  /** POST every one of these, unchanged. `hash` is only valid for exactly these values. */
  fields: z.object({
    merchant_id: z.string().min(1),
    return_url: z.string().url(),
    cancel_url: z.string().url(),
    notify_url: z.string().url(),
    order_id: z.string().min(1),
    items: z.string().min(1),
    currency: PayHereCurrencySchema,
    /** Always two decimals, because the hash was built over this exact text. */
    amount: z.string().regex(/^\d+\.\d{2}$/),
    first_name: z.string().min(1),
    last_name: z.string().min(1),
    email: z.string().email(),
    phone: z.string().min(1),
    address: z.string().min(1),
    city: z.string().min(1),
    country: z.string().min(1),
    hash: z.string().length(32),
  }),
});
export type PayHereCheckoutForm = z.infer<typeof PayHereCheckoutFormSchema>;

/**
 * Starting a card payment: identified by the order's tracking token, not its id.
 *
 * The customer has just checked out and is not signed in, so this endpoint is public. M8's rule
 * for every public route on an order is that the random tracking token is the secret and the
 * order number alone is never enough; a payment form is no place to make an exception.
 */
export const PayHereCheckoutRequestSchema = z.object({
  token: z.string().min(20).max(100),
});
export type PayHereCheckoutRequest = z.infer<typeof PayHereCheckoutRequestSchema>;

// ---------- Derived values, for use AFTER the signature has been verified ----------

/** `1050` -> `"10.50"`. The text that goes in the form and into the hash, with no separators. */
export function payHereAmount(cents: Cents): string {
  return (cents / 100).toFixed(2);
}

/** `"2"` -> `2`. Returns null for anything that is not one of PayHere's codes. */
export function payHereStatusCode(raw: string): number | null {
  const text = raw.trim();
  // Number('') is 0, and 0 is a real PayHere code: an empty field must not read as 'pending'.
  if (text === '') return null;
  const code = Number(text);
  if (!Number.isInteger(code)) return null;
  return (Object.values(PAYHERE_STATUS) as number[]).includes(code) ? code : null;
}

/**
 * What a PayHere status code means for our own payment status.
 *
 * `2` becomes **authorised**, not settled. The gateway taking the money and the money reaching
 * Jogy's bank are days apart, and `web_order.payment_status` already separates them (see the note
 * on PAYMENT_STATUSES). Calling it settled here would report money in the bank that is not.
 *
 * `-3` (chargedback) returns null: there is no payment status for it yet. A chargeback is not a
 * refund we granted, and recording it as one would misstate what happened. It is kept in the
 * notification log and reported, and adding the status is an open question for M8, who own the
 * column. Returning null is the honest answer rather than the convenient one.
 */
export function payHerePaymentStatus(statusCode: number): PaymentStatus | null {
  switch (statusCode) {
    case PAYHERE_STATUS.success:
      return 'authorised';
    case PAYHERE_STATUS.pending:
      return 'pending';
    case PAYHERE_STATUS.canceled:
    case PAYHERE_STATUS.failed:
      return 'failed';
    default:
      return null;
  }
}

/**
 * The payment statuses a card order may still be paid from.
 *
 * `pending` is a fresh order. **`failed` is here because a failed attempt is not a closed one:**
 * `-1` (the customer pressed Cancel) and `-2` (the card was declined) both land on `failed`, and
 * both are things a customer routinely does once and then gets right on the second try. If this
 * were `pending` alone, that customer could never pay at all — the checkout form would refuse to
 * build, and a success that arrived anyway could not be applied.
 *
 * Everything after is somebody else's: `authorised` is already paid, `settled` is the bank's, and
 * `refunded` / `refund_pending` are the owner's. A gateway message can never walk an order out of
 * one of those.
 *
 * Shared so the two halves cannot drift: the checkout form offers payment from exactly the
 * statuses a notification is allowed to move an order out of.
 */
export const PAYHERE_PAYABLE_FROM = [
  'pending',
  'failed',
] as const satisfies readonly PaymentStatus[];

/**
 * The payment statuses that already say the customer's money reached us.
 *
 * Used to tell a harmless late message from a real problem. A success notification that cannot be
 * applied is **only** harmless if the order already records the money: if it says `authorised` or
 * `settled`, PayHere is repeating itself and nothing is lost. If it says anything else — most of
 * all `refunded` or `refund_pending` — then money has arrived that our records do not account for,
 * and that has to reach a person rather than settle quietly into the log as "stale".
 */
export const PAYMENT_STATUSES_MONEY_RECEIVED = [
  'authorised',
  'settled',
  'collected',
  'remitted',
] as const satisfies readonly PaymentStatus[];

export function paymentStatusRecordsMoney(status: PaymentStatus): boolean {
  return (PAYMENT_STATUSES_MONEY_RECEIVED as readonly PaymentStatus[]).includes(status);
}

/**
 * PayHere requires both names and we store one.
 *
 * The last word is taken as the surname, which is right for "Nimal Perera" and for the
 * "A. B. Perera" form that is common here. A single-word name keeps the word and sends `-`,
 * because the field cannot be empty.
 */
export function splitCustomerName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '-', lastName: '-' };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: '-' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts.at(-1)! };
}

// ---------- Reconciliation ----------

/**
 * What the server did with a verified notification.
 *
 * Every value except `applied` records a notification the server refused to act on. They are
 * named rather than collapsed into "ignored" because they call for different things from a
 * person: `unmatched_order` is a payment with no order and needs chasing today;
 * `amount_mismatch` means the customer was charged something other than the order total;
 * `no_payment_status` is a chargeback, which we currently cannot represent; `stale` is a late
 * message about a payment that has already moved on, which is normal and needs nothing; and
 * `duplicate` is PayHere repeating itself, which is also normal.
 *
 * Two of them record money we were told about and did not take up, which is the worst thing this
 * table can hold: `unapplied_success` is a success we could not apply to the order, and
 * `order_cancelled` is a payment for an order nobody is going to ship. Both need a person.
 */
export const PAYHERE_OUTCOMES = [
  'applied',
  'duplicate',
  'stale',
  'unmatched_order',
  'amount_mismatch',
  'no_payment_status',
  'unapplied_success',
  'order_cancelled',
] as const;
export const PayHereOutcomeSchema = z.enum(PAYHERE_OUTCOMES);
export type PayHereOutcome = z.infer<typeof PayHereOutcomeSchema>;

/**
 * The outcomes a person needs to look at. The reconciliation screen defaults to these.
 *
 * `stale` is deliberately NOT here — a late message about a payment that has already moved on is
 * routine. But a *success* that could not be applied is not routine, and it used to be recorded as
 * `stale` and so never shown to anybody: money taken, order untouched, nothing on the list. That
 * case is `unapplied_success` now, and it is on this list.
 */
export const PAYHERE_OUTCOMES_NEEDING_ATTENTION = [
  'unmatched_order',
  'amount_mismatch',
  'no_payment_status',
  'unapplied_success',
  'order_cancelled',
] as const satisfies readonly PayHereOutcome[];

/** One verified notification, as the owner's reconciliation view shows it. */
export const PayHereNotificationRecordSchema = z.object({
  id: z.string().uuid(),
  webOrderId: z.string().uuid().nullable(),
  orderId: z.string(),
  orderNumber: z.string().nullable(),
  paymentId: z.string(),
  statusCode: z.number().int(),
  /** `success`, `failed`, ... — PAYHERE_STATUS_MEANINGS for the code above. */
  statusMeaning: z.string(),
  amount: MoneySchema,
  currency: z.string(),
  method: z.string().nullable(),
  statusMessage: z.string().nullable(),
  cardNo: z.string().nullable(),
  outcome: PayHereOutcomeSchema,
  outcomeDetail: z.string().nullable(),
  appliedPaymentStatus: PaymentStatusSchema.nullable(),
  receivedAt: z.coerce.date(),
});
export type PayHereNotificationRecord = z.infer<typeof PayHereNotificationRecordSchema>;

export const PayHereReconciliationQuerySchema = z.object({
  /** Default: only the outcomes that need a person. Pass `all` for the whole log. */
  outcome: z
    .union([PayHereOutcomeSchema, z.literal('all'), z.literal('attention')])
    .default('attention'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PayHereReconciliationQuery = z.infer<typeof PayHereReconciliationQuerySchema>;

export const PayHereReconciliationResponseSchema = z.object({
  items: z.array(PayHereNotificationRecordSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  /** How many rows in the whole log need a person, regardless of the current filter. */
  needingAttention: z.number().int().nonnegative(),
});
export type PayHereReconciliationResponse = z.infer<typeof PayHereReconciliationResponseSchema>;
