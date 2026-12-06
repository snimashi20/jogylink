'use server';

import { headers } from 'next/headers';
import { WebOrderCreatedResponseSchema, WebOrderCreateSchema } from '@jogylink/shared';
import { checkoutHit, visitorAddress, waitInWords } from '../../../lib/checkout-limit';
import { publicPost } from '../../../lib/public-api';

export type PlaceOrderResult =
  | { ok: true; trackingToken: string }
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
  // Counts attempts that passed validation (a typo in a field never uses one up). Worded as
  // attempts, because some of them may not have become orders.
  const wait = visitor ? checkoutHit(visitor) : null;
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
  if (res.ok) {
    const order = WebOrderCreatedResponseSchema.parse(res.body);
    return { ok: true, trackingToken: order.trackingToken };
  }
  if (res.status === 429) {
    const body = (res.body ?? {}) as { retryAfterSeconds?: number; message?: string };
    const seconds = body.retryAfterSeconds ?? 60;
    return {
      ok: false,
      fieldErrors: {},
      // The API already words the wait correctly for every case; ours is only the fallback.
      message:
        body.message ??
        (seconds >= 600
          ? 'We are taking too many orders right now. Please call or WhatsApp us to place your order.'
          : 'Too many orders at once. Please wait a minute and tap Place order again.'),
    };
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
