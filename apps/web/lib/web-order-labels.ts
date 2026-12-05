import type { WebOrderStatus } from '@jogylink/shared';

/** Owner-facing names for each order status (A8). */
export const STATUS_LABELS: Record<WebOrderStatus, string> = {
  new: 'New',
  confirmed: 'Confirmed',
  packed: 'Packed',
  handed_to_courier: 'With courier',
  in_transit: 'In transit',
  delivered: 'Delivered',
  delivery_failed: 'Delivery failed',
  returned: 'Returned',
  cancelled: 'Cancelled',
};

/** The button text for moving an order INTO a status. */
export const ACTION_LABELS: Record<WebOrderStatus, string> = {
  new: 'Back to new',
  confirmed: 'Confirm order',
  packed: 'Mark as packed',
  handed_to_courier: 'Hand to courier',
  in_transit: 'Mark in transit',
  delivered: 'Mark delivered',
  delivery_failed: 'Delivery failed',
  returned: 'Mark returned',
  cancelled: 'Cancel order',
};

/** Moves that need extra details before they can be saved (matches WebOrderStatusUpdateSchema). */
export function needsCourier(status: WebOrderStatus): boolean {
  return status === 'handed_to_courier';
}
export function needsReason(status: WebOrderStatus): boolean {
  return status === 'cancelled' || status === 'delivery_failed';
}
/** Moves that undo work or disappoint a customer: shown as danger, with a confirmation. */
export function isNegative(status: WebOrderStatus): boolean {
  return status === 'cancelled' || status === 'delivery_failed' || status === 'returned';
}
