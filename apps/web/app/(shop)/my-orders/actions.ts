'use server';

import {
  TrackingTokenSchema,
  WebOrderTrackResponseSchema,
  type WebOrderStatus,
} from '@jogylink/shared';
import { MAX_SAVED_ORDERS } from '../../../lib/my-orders';
import { publicGet } from '../../../lib/public-api';

export type OrderLookup =
  | { token: string; kind: 'ok'; status: WebOrderStatus; total: number; orderNumber: string }
  | { token: string; kind: 'not-found' }
  | { token: string; kind: 'unavailable' };

/**
 * W8 — the current status of the orders this device remembers, through the public tracking
 * route (the browser never calls the API itself). Each token is checked first, at most 20 are
 * looked up, and one failing order does not hide the others.
 *
 * Answers are reused for 60 s: going back and forth to this page should not spend the tracking
 * route's rate limit, and a status a minute old is fine here (the Track link is always live).
 */
export async function lookUpOrders(tokens: unknown): Promise<OrderLookup[]> {
  if (!Array.isArray(tokens)) return [];
  const valid = tokens
    .slice(0, MAX_SAVED_ORDERS)
    .filter((t): t is string => TrackingTokenSchema.safeParse(t).success);

  return Promise.all(
    valid.map(async (token): Promise<OrderLookup> => {
      try {
        const result = await publicGet(
          `/web-orders/track?token=${encodeURIComponent(token)}`,
          WebOrderTrackResponseSchema.parse,
          { revalidateSeconds: 60 },
        );
        if (result.kind === 'not-found') return { token, kind: 'not-found' };
        const { status, total, orderNumber } = result.data;
        return { token, kind: 'ok', status, total, orderNumber };
      } catch {
        return { token, kind: 'unavailable' };
      }
    }),
  );
}
