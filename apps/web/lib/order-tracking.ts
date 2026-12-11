import type { PaymentStatus, WebOrderStatus } from '@jogylink/shared';
import type { OrderTrackerException, OrderTrackerStep } from '@jogylink/ui';

/** A tracker step whose key must be a real order status, so a typo is a compile error. */
type OrderStep = OrderTrackerStep & { key: WebOrderStatus };

/** The normal path an order takes (V2 section 5), in the customer's words. */
export const ORDER_STEPS: OrderStep[] = [
  { key: 'new', label: 'Order placed' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'packed', label: 'Packed' },
  { key: 'handed_to_courier', label: 'With courier' },
  { key: 'in_transit', label: 'On the way' },
  { key: 'delivered', label: 'Delivered' },
];

/**
 * Maps an order status onto the C19 Order Tracker.
 * The three exception states are not steps: they show as a banner (shape icon + words).
 * A failed or returned parcel was with the courier, so the stepper stops at "On the way".
 * A cancelled order could have been stopped at any step and the tracking response carries no
 * history, so no step is marked current at all (currentKey ''): the banner says what happened.
 */
export function trackerFor(status: WebOrderStatus): {
  currentKey: string;
  exception?: OrderTrackerException;
} {
  switch (status) {
    case 'cancelled':
      return {
        currentKey: '',
        exception: {
          title: 'This order was cancelled',
          message: 'Nothing will be delivered. If you paid by card, we will refund you.',
        },
      };
    case 'delivery_failed':
      return {
        currentKey: 'in_transit',
        exception: {
          tone: 'act',
          title: 'The courier could not deliver',
          message: 'We will contact you to arrange another delivery.',
        },
      };
    case 'returned':
      return {
        currentKey: 'in_transit',
        exception: {
          title: 'This parcel came back to us',
          message: 'Please contact us about a refund or another delivery.',
        },
      };
    default:
      return { currentKey: status };
  }
}

/** Payment shown in plain words, never by colour alone. */
export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  pending: 'Waiting for card payment',
  authorised: 'Paid by card',
  settled: 'Paid by card',
  failed: 'Card payment failed',
  awaiting_collection: 'Cash on delivery: pay the courier when the parcel arrives',
  collected: 'Paid in cash on delivery',
  remitted: 'Paid in cash on delivery',
  refund_pending: 'Refund in progress',
  refunded: 'Refunded',
};
