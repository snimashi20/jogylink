import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { payHereNotifications, webOrders } from '@jogylink/db';
import {
  fromCents,
  PAYHERE_CHECKOUT_URLS,
  PAYHERE_OUTCOMES_NEEDING_ATTENTION,
  PAYHERE_PAYABLE_FROM,
  PAYHERE_STATUS,
  PAYHERE_STATUS_MEANINGS,
  payHereAmount,
  payHerePaymentStatus,
  payHereStatusCode,
  paymentStatusRecordsMoney,
  splitCustomerName,
  toCents,
  type PayHereCheckoutForm,
  type PayHereNotification,
  type PayHereNotificationRecord,
  type PayHereOutcome,
  type PayHereReconciliationQuery,
  type PayHereReconciliationResponse,
  type PaymentStatus,
} from '@jogylink/shared';
import { APP_ENV, type Env } from '../config/env';
import { DB, type Db } from '../db/db.module';
import { checkoutHash, verifyNotificationSignature } from './payhere.signature';

type OrderRow = typeof webOrders.$inferSelect;
type NotificationRow = typeof payHereNotifications.$inferSelect;

const money = (cents: number): string => (cents / 100).toFixed(2);
const cents = (value: string): number => toCents(Number(value));

/** The only currency a card order is priced in today. The form field accepts LKR or USD. */
const ORDER_CURRENCY = 'LKR';

/**
 * The payment statuses a gateway notification is allowed to move an order OUT of, which is also
 * the set the checkout form will build a payment from — PAYHERE_PAYABLE_FROM, widened to the
 * column's own union so it can be tested against a row.
 *
 * One constant for both halves on purpose. When these two disagree, the shape of the bug is always
 * the same: a status the form refuses to start a payment from, but a notification is still allowed
 * to act on, or the reverse — a customer who can reach the gateway and whose success we then
 * cannot record.
 */
const PAYABLE_FROM: readonly PaymentStatus[] = PAYHERE_PAYABLE_FROM;

/** What `handleNotification` decided, for the controller and for the record. */
type Decision = {
  outcome: PayHereOutcome;
  detail: string | null;
  nextStatus: PaymentStatus | null;
};

/**
 * M6 — PayHere.
 *
 * Two jobs, and the asymmetry between them is the whole design:
 *
 * - **Building a checkout form** is advisory. If it is wrong, a customer sees an error and tries
 *   again, and nothing is lost.
 * - **Receiving a notification** is the only moment the business learns that money moved. It
 *   arrives once, over a connection we did not open, from a party we cannot ask again. So that
 *   path writes down what it was told before it decides anything, never trusts an unsigned
 *   message, and refuses to guess when the message and our own record disagree.
 *
 * Not yet: in-van card payments through PayHere's mobile SDK (the device already records
 * `method: 'payhere'` on a payment event), and settlement reconciliation against PayHere's payout
 * statements, which needs their Business/Payment Retrieval API and a live merchant account.
 */
@Injectable()
export class PayHereService {
  private readonly log = new Logger(PayHereService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  /** True when all five PAYHERE_* values are present (env.ts validates them as a group). */
  get configured(): boolean {
    return this.env.PAYHERE_MERCHANT_ID !== undefined;
  }

  /**
   * The form the browser POSTs to PayHere for a card order.
   *
   * Identified by the order's tracking token, because the customer who just checked out is not
   * signed in and M8's rule for public order routes is that the token is the secret.
   *
   * Everything in the returned form is public by design — it travels through the customer's
   * browser. What protects it is that `hash` covers `amount`, so editing the price in the posted
   * form makes PayHere reject it. The merchant secret never leaves this process.
   */
  async checkoutForm(token: string): Promise<PayHereCheckoutForm> {
    const config = this.requireConfig();
    const [order] = await this.db
      .select()
      .from(webOrders)
      .where(eq(webOrders.trackingToken, token))
      .limit(1);
    if (!order) throw new NotFoundException('No order matches that link');

    if (order.paymentMethod !== 'card') {
      throw new BadRequestException('This order is Cash on Delivery, so there is nothing to pay');
    }
    /*
     * A cancelled order is not payable. Money taken for something nobody is going to ship has to
     * be refunded by hand, so the better place to stop it is before the customer is sent to the
     * gateway at all.
     */
    if (order.status === 'cancelled') {
      throw new BadRequestException('This order has been cancelled, so it cannot be paid');
    }
    /*
     * `failed` is payable: see PAYHERE_PAYABLE_FROM. A customer who pressed Cancel or had a card
     * declined is the ordinary case for trying again, and refusing them here would mean an order
     * that can never be paid.
     */
    if (!PAYABLE_FROM.includes(order.paymentStatus)) {
      throw new BadRequestException(
        `This order's payment is already ${order.paymentStatus}, so it cannot be paid again`,
      );
    }
    /*
     * PayHere requires an email and sends the card receipt to it, so there is nothing sensible to
     * invent here. M8's checkout currently allows a null email with paymentMethod 'card', which
     * makes an order that cannot be paid; raised with them rather than worked around.
     */
    if (order.email === null || order.email.trim() === '') {
      throw new BadRequestException(
        'PayHere needs an email address to send the card receipt to. Add one to the order, or pay cash on delivery',
      );
    }

    const { firstName, lastName } = splitCustomerName(order.customerName);
    const amount = payHereAmount(cents(order.total));

    return {
      actionUrl: PAYHERE_CHECKOUT_URLS[config.mode],
      fields: {
        merchant_id: config.merchantId,
        return_url: config.returnUrl,
        cancel_url: config.cancelUrl,
        notify_url: config.notifyUrl,
        // Our order number: unique, format-checked by the database, and echoed back in the
        // notification, which is what lets a callback find its order again.
        order_id: order.orderNumber,
        items: `Jogy Foods order ${order.orderNumber}`,
        currency: ORDER_CURRENCY,
        amount,
        first_name: firstName,
        last_name: lastName,
        email: order.email,
        phone: order.phone,
        address: order.addressLine,
        city: order.city,
        country: 'Sri Lanka',
        hash: checkoutHash({
          merchantId: config.merchantId,
          merchantSecret: config.merchantSecret,
          orderId: order.orderNumber,
          // The same string that is posted above. Formatting it twice is how this breaks.
          amount,
          currency: ORDER_CURRENCY,
        }),
      },
    };
  }

  /**
   * A server-to-server callback from PayHere.
   *
   * The order of the checks is the point:
   *
   * 1. **Verify the signature first.** Until `md5sig` checks out this is an anonymous POST to a
   *    public URL, so nothing about it is written down and nothing about it is believed.
   * 2. **Write the notification down before acting on it.** What to do about it is worked out
   *    first, in `decide`, but nothing is changed until the row exists: the decision can be wrong
   *    and the message cannot be asked for again, so the evidence is never the thing that is lost.
   * 3. **Let the insert decide whether this is new.** A unique index on
   *    (order_id, payment_id, status_code) plus ON CONFLICT DO NOTHING means a resend inserts
   *    nothing, and a resend that inserts nothing changes nothing.
   * 4. **Only then move the order**, and only out of `pending`.
   */
  async handleNotification(
    notification: PayHereNotification,
  ): Promise<{ outcome: PayHereOutcome }> {
    const config = this.requireConfig();

    if (notification.merchant_id !== config.merchantId) {
      // Not for us. Says nothing about our own merchant id, which is public anyway.
      this.log.warn(`PayHere notification for another merchant, order ${notification.order_id}`);
      throw new ForbiddenException('This notification is not for this merchant');
    }
    if (!verifyNotificationSignature(notification, config.merchantSecret)) {
      /*
       * Either a forgery or a merchant-secret mismatch after a deployment, and from here the two
       * are indistinguishable. Logged with the order id only: the body is not ours to keep, and
       * recording it would let anyone who can reach this URL write to the reconciliation table.
       */
      this.log.error(`PayHere signature check failed for order ${notification.order_id}`);
      throw new ForbiddenException('Signature verification failed');
    }

    // Rupees, not cents: only used to prove the field is a number at all before it is stored.
    if (!Number.isFinite(Number(notification.payhere_amount))) {
      // Signed, so it really came from PayHere, but not a number we can store or compare.
      this.log.error(
        `PayHere sent a non-numeric payhere_amount "${notification.payhere_amount}" for order ${notification.order_id}`,
      );
      throw new BadRequestException('Unreadable payhere_amount');
    }

    const statusCode = payHereStatusCode(notification.status_code);
    if (statusCode === null) {
      // Signed by PayHere, so real, but a code this build does not know. Worth a loud log.
      this.log.error(
        `PayHere sent unknown status_code ${notification.status_code} for order ${notification.order_id}`,
      );
      throw new BadRequestException('Unrecognised status_code');
    }

    const [order] = await this.db
      .select()
      .from(webOrders)
      .where(eq(webOrders.orderNumber, notification.order_id))
      .limit(1);

    const decision = this.decide(notification, statusCode, order);

    return this.db.transaction(async (tx) => {
      const [written] = await tx
        .insert(payHereNotifications)
        .values({
          webOrderId: order?.id ?? null,
          orderId: notification.order_id,
          paymentId: notification.payment_id,
          statusCode,
          payhereAmount: money(cents(notification.payhere_amount)),
          payhereCurrency: notification.payhere_currency,
          method: notification.method ?? null,
          statusMessage: notification.status_message ?? null,
          cardNo: notification.card_no ?? null,
          outcome: decision.outcome,
          outcomeDetail: decision.detail,
          appliedPaymentStatus: decision.nextStatus,
        })
        .onConflictDoNothing({
          target: [
            payHereNotifications.orderId,
            payHereNotifications.paymentId,
            payHereNotifications.statusCode,
          ],
        })
        .returning();

      // Nothing inserted means we have already seen and acted on this exact event.
      if (!written) return { outcome: 'duplicate' as const };

      if (decision.nextStatus !== null && order) {
        /*
         * The WHERE repeats the check `decide` already made, because the order was read before
         * this transaction opened and another notification may have moved it since. If it moved,
         * this update matches no row — and then the notification we just wrote must not be left
         * claiming it applied something. An evidence table that overstates what it did is worse
         * than no evidence table.
         */
        const moved = await tx
          .update(webOrders)
          .set({ paymentStatus: decision.nextStatus, updatedAt: new Date() })
          .where(and(eq(webOrders.id, order.id), inArray(webOrders.paymentStatus, PAYABLE_FROM)))
          .returning({ id: webOrders.id });

        if (moved.length === 0) {
          /*
           * Another notification moved the order between our read and this update. Re-read it
           * inside the transaction to find out where it landed: if it now records the money, this
           * is a harmless late duplicate, and if it does not, a success has gone unrecorded and
           * has to reach the attention list rather than be filed as `stale`.
           */
          const [current] = await tx
            .select({ paymentStatus: webOrders.paymentStatus })
            .from(webOrders)
            .where(eq(webOrders.id, order.id))
            .limit(1);
          const outcome = this.unapplied(statusCode, current?.paymentStatus ?? order.paymentStatus);
          await tx
            .update(payHereNotifications)
            .set({
              outcome,
              outcomeDetail: `PayHere reported ${PAYHERE_STATUS_MEANINGS[statusCode] ?? statusCode}, but another notification had already moved order ${order.orderNumber} on to "${current?.paymentStatus ?? 'unknown'}"`,
              appliedPaymentStatus: null,
            })
            .where(eq(payHereNotifications.id, written.id));
          return { outcome };
        }
      }

      if (decision.outcome !== 'applied') {
        this.log.warn(
          `PayHere notification ${notification.payment_id} for ${notification.order_id}: ${decision.outcome} — ${decision.detail ?? ''}`,
        );
      }
      return { outcome: decision.outcome };
    });
  }

  /**
   * What this notification means for the order, with no writing and no side effects.
   *
   * Separated from `handleNotification` so every branch can be tested directly, and so the
   * reasons live in one readable place rather than spread through a transaction.
   */
  private decide(
    notification: PayHereNotification,
    statusCode: number,
    order: OrderRow | undefined,
  ): Decision {
    const meaning = PAYHERE_STATUS_MEANINGS[statusCode] ?? String(statusCode);

    if (!order) {
      return {
        outcome: 'unmatched_order',
        detail: `PayHere reported ${meaning} for order_id "${notification.order_id}", which is not an order in this system`,
        nextStatus: null,
      };
    }

    /*
     * The amount is inside md5sig, so a signed notification cannot have been tampered with in
     * flight. This compares it against OUR record instead: it catches a customer charged the
     * wrong amount, and a notification replayed from a different order. Either way the money and
     * the order disagree, and the right move is to record it and leave the status alone for a
     * person — quietly marking it paid is how a shortfall becomes invisible.
     */
    const charged = toCents(Number(notification.payhere_amount));
    const owed = cents(order.total);
    if (charged !== owed) {
      return {
        outcome: 'amount_mismatch',
        detail: `PayHere charged ${notification.payhere_currency} ${notification.payhere_amount} but order ${order.orderNumber} is for ${ORDER_CURRENCY} ${money(owed)}`,
        nextStatus: null,
      };
    }
    if (notification.payhere_currency !== ORDER_CURRENCY) {
      return {
        outcome: 'amount_mismatch',
        detail: `PayHere charged in ${notification.payhere_currency} but order ${order.orderNumber} is priced in ${ORDER_CURRENCY}`,
        nextStatus: null,
      };
    }

    const nextStatus = payHerePaymentStatus(statusCode);
    if (nextStatus === null) {
      return {
        outcome: 'no_payment_status',
        detail:
          statusCode === PAYHERE_STATUS.chargedback
            ? `PayHere reported a CHARGEBACK on order ${order.orderNumber}. There is no payment status for a chargeback yet, so the order still reads "${order.paymentStatus}" — this needs the owner`
            : `PayHere reported ${meaning}, which has no payment status in this system`,
        nextStatus: null,
      };
    }

    /*
     * Money for an order nobody is going to ship.
     *
     * Checked before the status rules below, because the order's PAYMENT status is very likely to
     * be `pending` here and so would otherwise read as a perfectly ordinary success and be marked
     * `applied` — which is exactly the silent case: a payment that has to be refunded, recorded as
     * if nothing were wrong. Only a success is flagged; a cancel or a decline on a cancelled order
     * is two parties agreeing, and needs nobody.
     */
    if (statusCode === PAYHERE_STATUS.success && order.status === 'cancelled') {
      return {
        outcome: 'order_cancelled',
        detail: `PayHere took ${notification.payhere_currency} ${notification.payhere_amount} for order ${order.orderNumber}, which is CANCELLED. The payment status is left at "${order.paymentStatus}" — this money needs refunding`,
        nextStatus: null,
      };
    }

    if (!PAYABLE_FROM.includes(order.paymentStatus)) {
      return {
        outcome: this.unapplied(statusCode, order.paymentStatus),
        detail: `PayHere reported ${meaning}, but order ${order.orderNumber} is already ${order.paymentStatus}, which only the bank or the owner can change`,
        nextStatus: null,
      };
    }
    if (nextStatus === order.paymentStatus) {
      return {
        outcome: 'stale',
        detail: `PayHere reported ${meaning}, which the order already is`,
        nextStatus: null,
      };
    }

    return { outcome: 'applied', detail: null, nextStatus };
  }

  /**
   * The outcome for a notification we could not apply: `stale` normally, but never for money.
   *
   * A success we did not act on is only safe to file away quietly if the order already says the
   * money arrived. If it does not — above all `refunded` and `refund_pending` — then PayHere has
   * told us about a payment that our records do not account for, and calling that `stale` is how
   * it stops being anybody's problem. It is `unapplied_success`, and that is on the attention list.
   */
  private unapplied(statusCode: number, paymentStatus: PaymentStatus): PayHereOutcome {
    if (statusCode !== PAYHERE_STATUS.success) return 'stale';
    return paymentStatusRecordsMoney(paymentStatus) ? 'stale' : 'unapplied_success';
  }

  /** The owner's reconciliation list (A-screen, M6). Defaults to the rows that need a person. */
  async reconciliation(query: PayHereReconciliationQuery): Promise<PayHereReconciliationResponse> {
    const where =
      query.outcome === 'all'
        ? undefined
        : query.outcome === 'attention'
          ? inArray(payHereNotifications.outcome, [...PAYHERE_OUTCOMES_NEEDING_ATTENTION])
          : eq(payHereNotifications.outcome, query.outcome);

    const rows = await this.db
      .select({ notification: payHereNotifications, orderNumber: webOrders.orderNumber })
      .from(payHereNotifications)
      .leftJoin(webOrders, eq(webOrders.id, payHereNotifications.webOrderId))
      .where(where)
      .orderBy(desc(payHereNotifications.receivedAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const [[total], [attention]] = await Promise.all([
      this.db.select({ value: count() }).from(payHereNotifications).where(where),
      this.db
        .select({ value: count() })
        .from(payHereNotifications)
        .where(inArray(payHereNotifications.outcome, [...PAYHERE_OUTCOMES_NEEDING_ATTENTION])),
    ]);

    return {
      items: rows.map((row) => toRecord(row.notification, row.orderNumber)),
      page: query.page,
      pageSize: query.pageSize,
      total: Number(total?.value ?? 0),
      needingAttention: Number(attention?.value ?? 0),
    };
  }

  /**
   * The configuration, or a clear refusal.
   *
   * 503 rather than 500: the gateway is not broken, it is not set up, and that is a deployment
   * fact a reader of the log can act on.
   */
  private requireConfig() {
    const {
      PAYHERE_MERCHANT_ID: merchantId,
      PAYHERE_MERCHANT_SECRET: merchantSecret,
      PAYHERE_NOTIFY_URL: notifyUrl,
      PAYHERE_RETURN_URL: returnUrl,
      PAYHERE_CANCEL_URL: cancelUrl,
      PAYHERE_MODE: mode,
    } = this.env;
    if (!merchantId || !merchantSecret || !notifyUrl || !returnUrl || !cancelUrl) {
      throw new ServiceUnavailableException(
        'Card payment is not configured on this server (PAYHERE_* environment values)',
      );
    }
    return { merchantId, merchantSecret, notifyUrl, returnUrl, cancelUrl, mode };
  }
}

function toRecord(row: NotificationRow, orderNumber: string | null): PayHereNotificationRecord {
  return {
    id: row.id,
    webOrderId: row.webOrderId,
    orderId: row.orderId,
    orderNumber,
    paymentId: row.paymentId,
    statusCode: row.statusCode,
    statusMeaning: PAYHERE_STATUS_MEANINGS[row.statusCode] ?? String(row.statusCode),
    amount: fromCents(cents(row.payhereAmount)),
    currency: row.payhereCurrency,
    method: row.method,
    statusMessage: row.statusMessage,
    cardNo: row.cardNo,
    outcome: row.outcome as PayHereOutcome,
    outcomeDetail: row.outcomeDetail,
    appliedPaymentStatus: row.appliedPaymentStatus as PaymentStatus | null,
    receivedAt: row.receivedAt,
  };
}
