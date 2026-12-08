'use server';

import { headers } from 'next/headers';
import { WebOrderCreatedResponseSchema, WebOrderCreateSchema } from '@jogylink/shared';
import {
  checkoutWait,
  recordCheckout,
  visitorAddress,
  waitInWords,
} from '../../../lib/checkout-limit';
import { publicPost } from '../../../lib/public-api';

export type PlaceOrderResult =
  | { ok: true; trackingToken: string; orderNumber: string }
  | { ok: false; fieldErrors: Record<string, string>; message?: string };

/**
 * W5 — places the order from the web server, so the browser never talks to the API directly.
 * The input is checked with the same shared schema the API uses; the API checks it again and
 * works out every price itself.
 */
export async function placeOrder(input: unknown): Promise<PlaceOrderResult> {
  const parsed = WebOrderCreateSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      fieldErrors[key] ??= issue.message;
    }
    return { ok: false, fieldErrors };
  }

  // Per customer, before the API is called (see lib/checkout-limit.ts).
  const h = await headers();
  const visitor = visitorAddress((name) => h.get(name));
  // Only checks here. The attempt is counted after the API answers, and only when an order was
  // placed or the API said 429 (see recordCheckout).
  const wait = visitor ? checkoutWait(visitor) : null;
  if (wait !== null) {
    return {
      ok: false,
      fieldErrors: {},
      message:
        `Too many checkout attempts in the last few minutes. Please try again in ${waitInWords(wait)}, ` +
        'or call or WhatsApp us.',
    };
  }

  let res;
  try {
    res = await publicPost('/web-orders', parsed.data);
  } catch {
    return {
      ok: false,
      fieldErrors: {},
      message: 'We could not reach our server. Check your connection and try again.',
    };
  }
  if (visitor && (res.ok || res.status === 429)) recordCheckout(visitor);
  if (res.ok) {
    const order = WebOrderCreatedResponseSchema.parse(res.body);
    return { ok: true, trackingToken: order.trackingToken, orderNumber: order.orderNumber };
  }
  if (res.status === 429) {
    const body = (res.body ?? {}) as { retryAfterSeconds?: number; message?: string };
    const seconds = body.retryAfterSeconds ?? 60;
    // A long wait (the shop-wide window or the daily ceiling) is a lost sale unless the customer
    // can still reach us, so it always offers the phone and WhatsApp. Short waits use the API's
    // own wording, which says the real wait.
    const message =
      seconds >= 600
        ? 'We are taking too many orders right now. Please call or WhatsApp us to place your order.'
        : (body.message ??
          'Too many orders at once. Please wait a minute and tap Place order again.');
    return { ok: false, fieldErrors: {}, message };
  }
  if (res.status === 400) {
    return {
      ok: false,
      fieldErrors: {},
      message:
        'We could not place this order. Check your details, and go back to your cart in case an ' +
        'item is no longer available.',
    };
  }
  return { ok: false, fieldErrors: {}, message: 'Your order was not placed. Please try again.' };
}
