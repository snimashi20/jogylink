import { Inject, Injectable, Logger } from '@nestjs/common';
import type { webOrders } from '@jogylink/db';
import { SMS_CONFIG, type SmsConfig } from '../sms/sms.config';
import { SMS_SENDER, type SmsSender } from '../sms/sms-sender';

type OrderRow = typeof webOrders.$inferSelect;

const rs = (amount: string) =>
  `Rs ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** One SMS segment (GSM-7). Every order text is kept within it: a second segment doubles the cost. */
export const SMS_MAX_LENGTH = 160;

/** The first candidate that fits in one SMS; the last one is always short enough. */
function firstThatFits(...candidates: string[]): string {
  return candidates.find((t) => t.length <= SMS_MAX_LENGTH) ?? candidates.at(-1)!;
}

/**
 * The SMS texts. Short, no promotion, and only what the customer needs (V2 section 5.1). The
 * total and other details are one tap away on the tracking page, so they are left out to keep
 * the placed-order text, sent to every customer, in a single SMS.
 */
export function orderSmsText(order: OrderRow, trackUrl: string): string | null {
  const n = order.orderNumber;
  const pay = order.paymentMethod === 'cod' ? ', pay on delivery' : '';
  switch (order.status) {
    case 'new':
      return firstThatFits(
        `Jogy Products: order ${n} received${pay}. Track: ${trackUrl}`,
        `Jogy Products: order ${n} received. Track: ${trackUrl}`,
      );
    case 'handed_to_courier':
      return courierText(order, trackUrl, 'is on its way with', 'sent, tracking');
    case 'delivery_failed':
      // The courier name is typed by the owner (up to 80 characters), so it is dropped when long.
      return firstThatFits(
        `Jogy Products: ${order.courierName ?? 'the courier'} could not deliver order ${n}. We will contact you to arrange delivery.`,
        `Jogy Products: order ${n} could not be delivered. We will contact you to arrange delivery.`,
      );
    case 'cancelled':
      return `Jogy Products: order ${n} was cancelled. Contact us if you did not expect this.`;
    case 'delivered':
      // About this order only (no offer), so it needs no promotional consent. The same private
      // link opens the rating form on the tracking page.
      return firstThatFits(
        `Jogy Products: order ${n} delivered. Thank you! Tell us how it was: ${trackUrl}`,
        `Jogy Products: order ${n} delivered. Rate it: ${trackUrl}`,
      );
    default:
      // Confirmed, packed, in transit, returned: shown on the tracking page only,
      // to keep SMS costs down.
      return null;
  }
}

/**
 * Sent when the owner corrects the courier details after handover (a mistyped tracking number,
 * or the parcel moved to another courier). The first SMS had the old details, and that is the
 * one the customer would use, so the correction is worth a second message.
 */
export function courierChangedSmsText(order: OrderRow, trackUrl: string): string {
  return courierText(order, trackUrl, 'courier details changed:', 'new tracking');
}

/** Courier name and number when they fit in one SMS; otherwise the number, then just the link. */
function courierText(order: OrderRow, trackUrl: string, verb: string, short: string): string {
  const n = order.orderNumber;
  return firstThatFits(
    `Jogy Products: order ${n} ${verb} ${order.courierName} (${order.trackingNumber}). Track: ${trackUrl}`,
    `Jogy Products: order ${n} ${short} ${order.trackingNumber}. Track: ${trackUrl}`,
    `Jogy Products: order ${n} is with the courier. Track: ${trackUrl}`,
  );
}

/** Sent when the owner marks a customer's problem as settled (A8, "Record a problem"). */
export function problemDoneSmsText(
  orderNumber: string,
  problem: { resolution: 'refund' | 'replacement'; refundAmount: number | null },
): string {
  if (problem.resolution === 'refund') {
    const amount = (problem.refundAmount ?? 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `Jogy Products: we have refunded Rs ${amount} for order ${orderNumber}. Sorry for the trouble, and thank you for telling us.`;
  }
  return `Jogy Products: a replacement for order ${orderNumber} is on its way to you, free of charge. Sorry for the trouble.`;
}

/**
 * Sends the order SMS AFTER the change is saved, and never makes the order fail:
 * a gateway problem is logged, not thrown.
 */
@Injectable()
export class OrderSms {
  private readonly logger = new Logger(OrderSms.name);

  constructor(
    @Inject(SMS_SENDER) private readonly sender: SmsSender,
    @Inject(SMS_CONFIG) private readonly config: SmsConfig,
  ) {}

  trackUrl(order: OrderRow): string {
    return `${this.config.WEB_PUBLIC_URL.replace(/\/$/, '')}/track/${order.trackingToken}`;
  }

  /** The SMS for the order's current status, if that status has one. */
  async notify(order: OrderRow): Promise<void> {
    await this.send(order, () => orderSmsText(order, this.trackUrl(order)));
  }

  /** The SMS for a courier correction (see courierChangedSmsText). */
  async notifyCourierChanged(order: OrderRow): Promise<void> {
    await this.send(order, () => courierChangedSmsText(order, this.trackUrl(order)));
  }

  /** The customer's problem with a delivered order is settled (refund sent or replacement sent). */
  async notifyProblemDone(
    order: OrderRow,
    problem: { resolution: 'refund' | 'replacement'; refundAmount: number | null },
  ): Promise<void> {
    await this.send(order, () => problemDoneSmsText(order.orderNumber, problem));
  }

  /**
   * Building the text is inside the try too: callers do not await this, so anything thrown here
   * would be an unhandled rejection, which ends the Node process.
   */
  private async send(order: OrderRow, build: () => string | null): Promise<void> {
    try {
      const text = build();
      if (!text) return;
      const result = await this.sender.send(order.phone, text);
      if (!result.ok) this.logger.warn(`SMS for ${order.orderNumber} failed: ${result.error}`);
    } catch (err) {
      this.logger.warn(`SMS for ${order.orderNumber} failed: ${(err as Error).message}`);
    }
  }
}
