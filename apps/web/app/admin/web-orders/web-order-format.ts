import type { WebOrderResponse } from '@jogylink/shared';
import { BUSINESS_TIMEZONE } from '../../../lib/date-range';
import { PAYMENT_LABELS } from '../../../lib/order-tracking';

/**
 * The owner's view of the payment. PAYMENT_LABELS is written for the customer, where collected
 * and remitted both read "Paid in cash"; the owner needs to know whether Jogy has the cash yet.
 */
export function ownerPaymentLabel(o: Pick<WebOrderResponse, 'paymentStatus'>): string {
  switch (o.paymentStatus) {
    case 'awaiting_collection':
      return 'Cash on delivery: not collected yet';
    case 'collected':
      return 'Cash collected by the courier, not yet paid to Jogy';
    case 'remitted':
      return 'Cash on delivery: paid to Jogy';
    default:
      return PAYMENT_LABELS[o.paymentStatus];
  }
}

export const dateTime = (d: Date) =>
  d.toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: BUSINESS_TIMEZONE,
  });
