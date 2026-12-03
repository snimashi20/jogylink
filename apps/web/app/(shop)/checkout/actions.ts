'use server';

import { WebOrderCreatedResponseSchema, WebOrderCreateSchema } from '@jogylink/shared';
import { headers } from 'next/headers';
import { clientIp, takeCheckoutSlot } from '../../../lib/checkout-limit';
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

  const slot = takeCheckoutSlot(clientIp(await headers()));
  if (!slot.ok) {
    const minutes = Math.max(1, Math.ceil(slot.retryAfterSeconds / 60));
    return {
      ok: false,
      fieldErrors: {},
      message: `You have placed several orders in a short time. Please wait ${minutes} ${
        minutes === 1 ? 'minute' : 'minutes'
      } and try again, or call us.`,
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
    return {
      ok: false,
      fieldErrors: {},
      message: 'We are receiving a lot of orders right now. Please try again in a few minutes.',
    };
  }
  if (res.status === 400) {
    return {
      ok: false,
      fieldErrors: {},
      message: 'Some items in your cart are no longer available. Go back to your cart to check it.',
    };
  }
  return { ok: false, fieldErrors: {}, message: 'Your order was not placed. Please try again.' };
}
