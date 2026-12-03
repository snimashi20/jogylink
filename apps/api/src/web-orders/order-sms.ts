import { Inject, Injectable, Logger } from '@nestjs/common';
import type { webOrders } from '@jogylink/db';
import { SMS_CONFIG, type SmsConfig } from '../sms/sms.config';
import { SMS_SENDER, type SmsSender } from '../sms/sms-sender';

type OrderRow = typeof webOrders.$inferSelect;

const rs = (amount: string) =>
  `Rs ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The SMS texts. Short, no promotion, and only what the customer needs (V2 section 5.1). */
export function orderSmsText(order: OrderRow, trackUrl: string): string | null {
  const n = order.orderNumber;
  switch (order.status) {
    case 'new':
      return `Jogy Products: we received order ${n}. Total ${rs(order.total)}${
        order.paymentMethod === 'cod' ? ', pay on delivery' : ''
      }. Track: ${trackUrl}`;
    case 'handed_to_courier':
      return `Jogy Products: order ${n} is on its way with ${order.courierName} (${order.trackingNumber}). Track: ${trackUrl}`;
    case 'delivery_failed':
      return `Jogy Products: ${order.courierName ?? 'the courier'} could not deliver order ${n}. We will contact you to arrange delivery.`;
    case 'cancelled':
      return `Jogy Products: order ${n} was cancelled. Contact us if you did not expect this.`;
    default:
      // Confirmed, packed, in transit, delivered, returned: shown on the tracking page only,
      // to keep SMS costs down.
      return null;
  }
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

  async notify(order: OrderRow): Promise<void> {
    const text = orderSmsText(order, this.trackUrl(order));
    if (!text) return;
    try {
      const result = await this.sender.send(order.phone, text);
      if (!result.ok) this.logger.warn(`SMS for ${order.orderNumber} failed: ${result.error}`);
    } catch (err) {
      this.logger.warn(`SMS for ${order.orderNumber} failed: ${(err as Error).message}`);
    }
  }
}
