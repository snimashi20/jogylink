import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { webOrders } from './web-order';

/**
 * M6 — `payhere_notification`: every verified callback PayHere has sent us.
 *
 * This is the reconciliation record. The gateway is the only party that knows whether money
 * moved, and it tells us exactly once per event over a connection we did not initiate. If that
 * message is only acted on and not kept, then a month later nobody can answer "the customer says
 * they paid and the order says failed — what did PayHere actually tell us?". So the row is written
 * first and acted on second, and it is written whatever we decide to do about it, including when
 * we decide to do nothing.
 *
 * Append-only, like `credit_entry`, and for the same reason: it is evidence.
 *
 * **Only verified notifications are stored.** One with a bad `md5sig` did not come from PayHere,
 * so writing it here would let anyone who can reach the URL put rows in our reconciliation table.
 *
 * Deliberately NOT stored: `card_holder_name` and `card_expiry`. PayHere sends them, and nothing
 * we do needs them. `card_no` is kept because PayHere has already masked it to the last four
 * digits, and that is what a customer quotes when they telephone about a payment.
 */
export const payHereNotifications = pgTable(
  'payhere_notification',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /**
     * The order this belongs to, when we could find it. Null means PayHere named an `order_id`
     * we do not have — which must not throw the message away, because an unmatched payment is
     * the single most important thing on this table to be able to look up.
     */
    webOrderId: uuid('web_order_id').references(() => webOrders.id),
    /** PayHere's `order_id`, exactly as received: our order number, or something unknown. */
    orderId: text('order_id').notNull(),
    /** PayHere's own payment reference. The number to quote to their support. */
    paymentId: text('payment_id').notNull(),
    /** 2 success · 0 pending · -1 canceled · -2 failed · -3 chargedback. */
    statusCode: integer('status_code').notNull(),
    payhereAmount: numeric('payhere_amount', { precision: 12, scale: 2 }).notNull(),
    payhereCurrency: text('payhere_currency').notNull(),
    method: text('method'),
    statusMessage: text('status_message'),
    /** Masked by PayHere before it reaches us, e.g. `************1292`. */
    cardNo: text('card_no'),
    /**
     * What the server did about it — see PAYHERE_OUTCOMES in @jogylink/shared.
     *
     * Recorded because every value other than `applied` is a case where the order's payment
     * status does NOT follow from the gateway's message, and the owner needs to be able to find
     * exactly those rows rather than discover one by accident.
     */
    outcome: text('outcome').notNull(),
    /** A sentence for a person: what did not line up, in plain words. */
    outcomeDetail: text('outcome_detail'),
    /** The payment status this notification moved the order to; null when it moved nothing. */
    appliedPaymentStatus: text('applied_payment_status'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /*
     * The idempotency gate. PayHere may resend a notification, and a van or a browser may make
     * it arrive twice; the same payment at the same status is the same event however often it is
     * delivered. Inserting with ON CONFLICT DO NOTHING and acting only when a row comes back
     * means a replay cannot move a payment status a second time — the same mechanism as
     * `credit_entry.source_uuid`.
     */
    uniqueIndex('payhere_notification_event_unique').on(t.orderId, t.paymentId, t.statusCode),
    check('payhere_notification_status_code_known', sql`${t.statusCode} in (2, 0, -1, -2, -3)`),
    check('payhere_notification_amount_non_negative', sql`${t.payhereAmount} >= 0`),
    index('payhere_notification_order_idx').on(t.webOrderId, t.receivedAt),
    // The reconciliation screens read by outcome: show me everything that did not just work.
    index('payhere_notification_outcome_idx').on(t.outcome, t.receivedAt),
  ],
);
