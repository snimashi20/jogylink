/**
 * M8 — W8 "My orders" without a login: what THIS device remembers, kept in its own localStorage.
 *
 * - Orders: only the tracking token (the link from the SMS), the order number and when it was
 *   placed. Status and total are always read fresh from the tracking route.
 * - Delivery details: only when the customer ticks "Remember my details on this device".
 *
 * Every storage call is wrapped: private browsing, blocked or full storage just means nothing
 * is remembered, never an error.
 */
import { TrackingTokenSchema } from '@jogylink/shared';

export type SavedOrder = { trackingToken: string; orderNumber: string; placedAt: string };

export type SavedDetails = {
  customerName: string;
  phone: string;
  email: string;
  addressLine: string;
  city: string;
};

export const MY_ORDERS_KEY = 'jogylink.myOrders';
export const MY_DETAILS_KEY = 'jogylink.myDetails';
export const MAX_SAVED_ORDERS = 20;

const DETAIL_FIELDS = ['customerName', 'phone', 'email', 'addressLine', 'city'] as const;

function read(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or full storage: it just will not be remembered.
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing could have been saved either.
  }
}

function isSavedOrder(value: unknown): value is SavedOrder {
  const v = value as SavedOrder;
  return (
    TrackingTokenSchema.safeParse(v?.trackingToken).success &&
    typeof v.orderNumber === 'string' &&
    typeof v.placedAt === 'string' &&
    !Number.isNaN(Date.parse(v.placedAt))
  );
}

/** The saved orders, newest first. A broken or hand-edited list gives what is still valid. */
export function listOrders(): SavedOrder[] {
  const stored = read(MY_ORDERS_KEY);
  if (!Array.isArray(stored)) return [];
  const seen = new Set<string>();
  return stored
    .filter(isSavedOrder)
    .filter((o) => !seen.has(o.trackingToken) && seen.add(o.trackingToken))
    .slice(0, MAX_SAVED_ORDERS);
}

/** Puts the order first (once, even if remembered before) and keeps the newest 20. */
export function rememberOrder(
  order: { trackingToken: string; orderNumber: string },
  placedAt: Date = new Date(),
): void {
  const entry: SavedOrder = { ...order, placedAt: placedAt.toISOString() };
  if (!isSavedOrder(entry)) return;
  const rest = listOrders().filter((o) => o.trackingToken !== order.trackingToken);
  write(MY_ORDERS_KEY, [entry, ...rest].slice(0, MAX_SAVED_ORDERS));
}

/** The delivery details saved with the customer's consent, or null. */
export function readDetails(): SavedDetails | null {
  const stored = read(MY_DETAILS_KEY) as Record<string, unknown> | null;
  if (!stored || typeof stored !== 'object') return null;
  const details = {} as SavedDetails;
  for (const field of DETAIL_FIELDS) {
    const value = stored[field];
    details[field] = typeof value === 'string' ? value : '';
  }
  return details;
}

/** Saves ONLY the five delivery fields (never the courier note). Call only when ticked. */
export function saveDetails(details: SavedDetails): void {
  const clean = {} as SavedDetails;
  for (const field of DETAIL_FIELDS) clean[field] = details[field] ?? '';
  write(MY_DETAILS_KEY, clean);
}

export function forgetDetails(): void {
  remove(MY_DETAILS_KEY);
}

/** "Forget this device": the saved orders and the saved details. */
export function forgetAll(): void {
  remove(MY_ORDERS_KEY);
  remove(MY_DETAILS_KEY);
}
